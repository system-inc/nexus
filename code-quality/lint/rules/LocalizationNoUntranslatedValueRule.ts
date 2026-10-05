/*
 * Localization — No Untranslated Value
 * Enforces that locale translation files contain actual translations:
 * 1. No empty string values when English has content
 * 2. No untranslated values (identical to English)
 *
 * Supports arbitrarily nested translation objects (2-level, 3-level, etc.)
 *
 * Only applies to files inside _translations/ or translations/ directories
 * whose name is a locale code other than en (ar.ts, zh-TW.ts, zh_Hant.ts).
 * Reads the sibling en.ts file via the TypeScript AST parser to compare values.
 * A file with no English sibling, neither en.ts nor en.a, gets one finding at
 * its start naming both, rather than reading as clean (#techtr1).
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Third-party
import { parse as parseTypeScript } from '@typescript-eslint/parser';
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Types
interface TranslationFileInterface {
    localeCode: string;
    translationsDirectory: string;
}
type LocalizationNoUntranslatedValueMessageIdType =
    'missingEnglishSibling' | 'missingTranslation' | 'identicalToSource';

// Cache for parsed English translation values (keyed by directory path)
// Each entry maps dot-separated key paths to their English string values
const englishValuesCache = new Map<string, Map<string, string> | null>();

// Minimum string length to flag as untranslated (short strings like "on", "is" are often the same)
const minimumLengthToFlag = 4;

// A translation file's name without its extension: a two- or three-letter language code, then any region or
// script subtags. Recognizing locale data by its own name keeps a helper in a translations directory, such as
// a TranslationTemplate.ts type brand, out of the rule; the same pattern as cohere's localeCodeStem (#xt9hkse)
const localeCodeStemPattern = /^[a-z]{2,3}(?:[-_][A-Za-z0-9]+)*$/u;

// Extract the key name from an AST property key node
function getKeyName(keyNode: TypeScriptEsTree.Node): string | null {
    if(keyNode.type === AST_NODE_TYPES.Identifier) return keyNode.name;
    if(keyNode.type === AST_NODE_TYPES.Literal) return String(keyNode.value);
    return null;
}

// Recursively extract all string literal values from an ObjectExpression AST node.
// Returns entries as [dotSeparatedKeyPath, stringValue] pairs.
function extractStringValues(objectExpression: TypeScriptEsTree.ObjectExpression, prefix: string): [string, string][] {
    const values: [string, string][] = [];

    for(const property of objectExpression.properties) {
        if(property.type !== AST_NODE_TYPES.Property) continue;

        const keyName = getKeyName(property.key);
        if(!keyName) continue;

        const fullKey = prefix ? `${prefix}.${keyName}` : keyName;

        if(property.value.type === AST_NODE_TYPES.Literal && typeof property.value.value === 'string') {
            values.push([fullKey, property.value.value]);
        }
        else if(property.value.type === AST_NODE_TYPES.ObjectExpression) {
            values.push(...extractStringValues(property.value, fullKey));
        }
    }

    return values;
}

/*
 * Resolve an `export default ...` expression to its underlying
 * ObjectExpression, supporting four shapes:
 *   1. `export default { ... }`
 *   2. `export default { ... } satisfies Type`
 *   3. `export default { ... } as Type`
 *   4. `export default Identifier` / `export default Identifier as Type`
 *      where `Identifier` is a `const` declared earlier in the same
 *      file. Used by some translation files when the locale data needs
 *      its literal-string types preserved through an intermediate
 *      `as const` binding (so a slot-validator helper can compare
 *      placeholders against the contract) before the final widening
 *      assertion at export.
 *
 * Returns the resolved ObjectExpression, or null if the export shape
 * isn't one we recognize. The `programBody` argument is the AST's
 * top-level statement list, used to follow identifier references.
 */
function resolveExportedObjectExpression(
    declaration: TypeScriptEsTree.Node,
    programBody: TypeScriptEsTree.ProgramStatement[],
): TypeScriptEsTree.ObjectExpression | null {
    let current: TypeScriptEsTree.Node = declaration;

    // Unwrap `... satisfies Type` and `... as Type` — both are
    // type-only assertions that wrap an expression.
    if(current.type === AST_NODE_TYPES.TSSatisfiesExpression || current.type === AST_NODE_TYPES.TSAsExpression) {
        current = current.expression;
    }

    if(current.type === AST_NODE_TYPES.ObjectExpression) {
        return current;
    }

    // Identifier reference — look up the matching `const Name = { ... }`
    // (with optional `as const` / `satisfies` / `as Type` wrapping) in
    // the same file's top-level statements.
    if(current.type === AST_NODE_TYPES.Identifier) {
        const identifierName = current.name;
        for(const statement of programBody) {
            if(statement.type !== AST_NODE_TYPES.VariableDeclaration) continue;
            for(const declarator of statement.declarations) {
                if(
                    declarator.type !== AST_NODE_TYPES.VariableDeclarator ||
                    declarator.id.type !== AST_NODE_TYPES.Identifier ||
                    declarator.id.name !== identifierName ||
                    !declarator.init
                ) {
                    continue;
                }
                let initializer: TypeScriptEsTree.Node = declarator.init;
                if(
                    initializer.type === AST_NODE_TYPES.TSSatisfiesExpression ||
                    initializer.type === AST_NODE_TYPES.TSAsExpression
                ) {
                    initializer = initializer.expression;
                }
                if(initializer.type === AST_NODE_TYPES.ObjectExpression) {
                    return initializer;
                }
            }
        }
    }

    return null;
}

// Parse a translation .ts file using the TypeScript AST parser and extract all string values
// as a flat map of dot-separated paths (e.g., "Namespace.SubKey.field" -> "value")
function parseTranslationFile(filePath: string): Map<string, string> | null {
    try {
        const content = NodeFileSystem.readFileSync(filePath, 'utf8');
        const ast = parseTypeScript(content, { jsx: true });

        // Find the ExportDefaultDeclaration
        const exportDefault = ast.body.find(function(node) {
            return node.type === AST_NODE_TYPES.ExportDefaultDeclaration;
        }) as TypeScriptEsTree.ExportDefaultDeclaration | undefined;
        if(!exportDefault) return null;

        const objectExpression = resolveExportedObjectExpression(exportDefault.declaration, ast.body);
        if(!objectExpression) return null;

        const entries = extractStringValues(objectExpression, '');
        return new Map(entries);
    }
    catch {
        return null;
    }
}

// Get English translation values for a given translations directory (cached)
function getEnglishValues(translationsDirectory: string): Map<string, string> | null {
    if(englishValuesCache.has(translationsDirectory)) {
        return englishValuesCache.get(translationsDirectory) ?? null;
    }

    const enFilePath = NodePath.join(translationsDirectory, 'en.ts');
    const values = parseTranslationFile(enFilePath);
    englishValuesCache.set(translationsDirectory, values);
    return values;
}

// Check if a file is a locale translation file that should be validated
function getTranslationFileInfo(filePath: string): TranslationFileInterface | null {
    const normalizedPath = filePath.replace(/\\/g, '/');
    const fileName = NodePath.basename(filePath);

    // Must be a .ts file
    if(!fileName.endsWith('.ts')) return null;

    // Must be named for a locale other than English, the basis of the comparison
    const localeCode = fileName.slice(0, -'.ts'.length);
    if(localeCode === 'en' || !localeCodeStemPattern.test(localeCode)) return null;

    // Must be inside a _translations/ or translations/ directory (at any depth)
    const directory = NodePath.dirname(normalizedPath);
    const pathParts = directory.split('/');
    const isInTranslationsDirectory = pathParts.some(function(part) {
        return part === '_translations' || part === 'translations';
    });
    if(!isInTranslationsDirectory) return null;

    return {
        localeCode,
        translationsDirectory: NodePath.dirname(filePath),
    };
}

// The English table's base names in the order cohere looks them up (#kwt1htp): ESLint lints `.ts`, so en.ts
// first, then an Adamic set's en.a
const englishSiblingBaseNames = ['en.ts', 'en.a'] as const;

// Whether either English table sits in the translations directory
function hasEnglishSibling(translationsDirectory: string): boolean {
    return englishSiblingBaseNames.some(function(baseName) {
        return NodeFileSystem.existsSync(NodePath.join(translationsDirectory, baseName));
    });
}

// Recursively visit all string literal properties in an ObjectExpression,
// building dot-separated key paths and reporting violations.
function visitProperties(
    objectExpression: TypeScriptEsTree.ObjectExpression,
    prefix: string,
    context: TypeScriptEsLint.RuleContext<LocalizationNoUntranslatedValueMessageIdType, []>,
    englishValues: Map<string, string>,
    localeCode: string,
): void {
    for(const property of objectExpression.properties) {
        if(property.type !== AST_NODE_TYPES.Property) continue;

        const keyName = getKeyName(property.key);
        if(!keyName) continue;

        const fullKey = prefix ? `${prefix}.${keyName}` : keyName;

        if(property.value.type === AST_NODE_TYPES.Literal && typeof property.value.value === 'string') {
            const localeValue = property.value.value;
            const englishValue = englishValues.get(fullKey);

            // Skip if no English value to compare against
            if(englishValue === undefined) continue;

            // Check for empty values
            if(localeValue.trim().length === 0 && englishValue.trim().length > 0) {
                context.report({
                    node: property.value,
                    messageId: 'missingTranslation',
                    data: {
                        key: fullKey,
                        locale: localeCode,
                    },
                });
                continue;
            }

            // Check for untranslated values (identical to English)
            if(localeValue === englishValue && englishValue.length >= minimumLengthToFlag) {
                context.report({
                    node: property.value,
                    messageId: 'identicalToSource',
                    data: {
                        key: fullKey,
                        locale: localeCode,
                        value: englishValue.length > 40 ? `${englishValue.substring(0, 40)}...` : englishValue,
                    },
                });
            }
        }
        else if(property.value.type === AST_NODE_TYPES.ObjectExpression) {
            visitProperties(property.value, fullKey, context, englishValues, localeCode);
        }
    }
}

// Rule
const localizationNoUntranslatedValueRule: TypeScriptEsLint.RuleModule<LocalizationNoUntranslatedValueMessageIdType> = {
    meta: {
        type: 'problem',
        docs: {
            description:
                'Enforce that locale translation files contain actual translations, not empty or copy-pasted English strings.',
        },
        messages: {
            missingEnglishSibling:
                "This translation file has no English table beside it: neither {{expected}} nor {{alternative}} is in its directory, so none of its values are checked, and an untranslated set reads as clean. Add the set's {{expected}}, or move this file into the set it translates.",
            missingTranslation: "Translation for '{{key}}' is empty. Provide a '{{locale}}' translation.",
            identicalToSource:
                "Translation for '{{key}}' is identical to English (\"{{value}}\"). Translate it for the '{{locale}}' locale.",
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        const filePath = context.filename;
        const fileInfo = getTranslationFileInfo(filePath);

        // Only apply to locale translation files
        if(!fileInfo) return {};

        // A file with no English table reads as clean unless it is reported, so it gets one finding at its
        // start rather than a finding per key (#techtr1)
        if(!hasEnglishSibling(fileInfo.translationsDirectory)) {
            context.report({
                loc: { line: 1, column: 0 },
                messageId: 'missingEnglishSibling',
                data: {
                    expected: englishSiblingBaseNames[0],
                    alternative: englishSiblingBaseNames[1],
                },
            });
            return {};
        }

        // Load English values for comparison
        const englishValues = getEnglishValues(fileInfo.translationsDirectory);
        if(!englishValues) return {};

        return {
            ExportDefaultDeclaration(node) {
                // Resolve the export shape — supports inline objects,
                // `satisfies` / `as` assertions, and identifier
                // references back to a local `const Foo = { ... }`.
                const program = (node.parent ?? node) as TypeScriptEsTree.Program;
                const programBody = program.type === AST_NODE_TYPES.Program ? program.body : [];
                const objectExpression = resolveExportedObjectExpression(node.declaration, programBody);
                if(!objectExpression) return;

                visitProperties(objectExpression, '', context, englishValues, fileInfo.localeCode);
            },
        };
    },
};

// Export - Default
export default localizationNoUntranslatedValueRule;
