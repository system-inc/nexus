/*
 * Consistency — No Screaming Snake Case
 * Bans `SCREAMING_SNAKE_CASE` constant names in our own code. Use:
 *   - `camelCase` for file-local constants (no `export`)
 *   - `PascalCase` for exported constants
 *
 * Why this exists: `const` already tells the reader and TypeScript that the value is
 * immutable, so shouting with `SCREAMING_SNAKE_CASE` adds no information.
 * It also clashes with how we name string-literal union types
 * (`'Default' | 'Destructive'`) — the casing convention should be the same
 * on the value and on the type. Casing also signals scope the way Go does:
 * if you see `OrderColumns` at a call site, it came from somewhere else;
 * `orderColumns` lives in this file.
 *
 * SCREAMING_SNAKE_CASE is reserved for values that mirror an external
 * system's grammar (env vars, HTTP status codes, third-party constants we
 * can't rename) — there the casing stops being decorative and starts doing
 * real work, telling the reader "this value crosses a boundary I don't
 * control, and matching the upstream spelling keeps it greppable across
 * that boundary." The rule allows those by default in two situations:
 *
 *   1. The initializer reads `process.env.X` directly (the value is the
 *      external env var by definition).
 *   2. The name appears in the rule option `allow` (an opt-in list of
 *      external-grammar constants the project legitimately mirrors, e.g.
 *      `HTTP_STATUS_OK`, `STRIPE_WEBHOOK_SECRET`).
 *
 * No autofix — the new name is a judgment call (camelCase vs PascalCase
 * depends on `export`, and the new name might collide with an existing
 * binding in scope), so we report and let the author choose.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'noScreamingSnakeCaseExported' | 'noScreamingSnakeCaseLocal';

interface RuleOptionsInterface {
    // Names that are allowed to remain SCREAMING_SNAKE_CASE because they
    // mirror an external system's grammar. Exact-match only.
    allow?: string[];
}

/*
 * Detect the SCREAMING_SNAKE_CASE shape:
 *   - Starts with an uppercase ASCII letter
 *   - Contains only uppercase letters, digits, and underscores
 *   - Contains at least one underscore (a single all-caps word like `RED` is
 *     a different naming choice — handled by other rules if at all)
 */
function isScreamingSnakeCase(name: string): boolean {
    if(!/^[A-Z][A-Z0-9_]*[A-Z0-9]$/.test(name)) return false;
    if(!name.includes('_')) return false;
    return true;
}

// True if the initializer is `process.env.X` (or a member access starting
// at `process.env`). Those values mirror the env-var grammar verbatim and
// keeping the SCREAMING_SNAKE form preserves greppability across the
// process boundary.
function isProcessEnvironmentAccess(initializer: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!initializer) return false;
    let current: TypeScriptEsTree.Node = initializer;
    // Unwrap one level of nullish coalescing or logical-or fallback:
    //   `process.env.FOO ?? 'default'`
    //   `process.env.FOO || 'default'`
    if(current.type === AST_NODE_TYPES.LogicalExpression && (current.operator === '??' || current.operator === '||')) {
        current = current.left;
    }
    if(current.type !== AST_NODE_TYPES.MemberExpression) return false;
    // Walk leftward to find the root identifier.
    let rootObject: TypeScriptEsTree.Node = current.object;
    while(rootObject.type === AST_NODE_TYPES.MemberExpression) {
        rootObject = rootObject.object;
    }
    if(rootObject.type !== AST_NODE_TYPES.Identifier) return false;
    if(rootObject.name !== 'process') return false;
    // Also confirm `.env` appears in the chain.
    let cursor: TypeScriptEsTree.Node = current.object;
    while(cursor.type === AST_NODE_TYPES.MemberExpression) {
        if(cursor.property.type === AST_NODE_TYPES.Identifier && cursor.property.name === 'env') return true;
        cursor = cursor.object;
    }
    if(current.property.type === AST_NODE_TYPES.Identifier && current.property.name === 'env') return true;
    return false;
}

// Convert SCREAMING_SNAKE_CASE → camelCase. `MAX_RETRY_COUNT` → `maximumRetryCount`
// is a stretch; this conversion only handles the casing, not the abbreviations.
function toCamelCase(name: string): string {
    const parts = name.split('_').filter(function(part) {
        return part.length > 0;
    });
    // Pull the first word off the rest so the empty-name check and the slice happen in one step
    const [firstPart, ...remainingParts] = parts;
    if(firstPart === undefined) return name;
    return (
        firstPart.toLowerCase() +
        remainingParts
            .map(function(part) {
                return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
            })
            .join('')
    );
}

// Convert SCREAMING_SNAKE_CASE → PascalCase. `MAX_RETRY_COUNT` → `MaxRetryCount`.
function toPascalCase(name: string): string {
    const parts = name.split('_').filter(function(part) {
        return part.length > 0;
    });
    return parts
        .map(function(part) {
            return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
        })
        .join('');
}

export default createLintRule<[RuleOptionsInterface], MessageIdsType>({
    name: 'consistency-no-screaming-snake-case',
    meta: {
        type: 'suggestion',
        docs: {
            description:
                "Disallow SCREAMING_SNAKE_CASE constant names in our own code. Use camelCase for file-local constants and PascalCase for exported constants. SCREAMING_SNAKE is reserved for values that mirror an external system's grammar (env vars, etc.) — those can be allowlisted via the `allow` option, and `process.env.*` reads are exempted automatically.",
        },
        messages: {
            noScreamingSnakeCaseExported:
                'Constant "{{name}}" is exported and should be PascalCase ("{{suggestion}}"), not SCREAMING_SNAKE_CASE. `const` already signals immutability, so the casing should signal scope: PascalCase for cross-file values, camelCase for file-local. Reserve SCREAMING_SNAKE for values that mirror an external system\'s grammar (e.g. process.env reads, allowlisted upstream constants).',
            noScreamingSnakeCaseLocal:
                'Constant "{{name}}" is file-local and should be camelCase ("{{suggestion}}"), not SCREAMING_SNAKE_CASE. `const` already signals immutability, so the casing should signal scope: camelCase for file-local values, PascalCase for exported. Reserve SCREAMING_SNAKE for values that mirror an external system\'s grammar (e.g. process.env reads, allowlisted upstream constants).',
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                properties: {
                    allow: {
                        type: 'array',
                        items: { type: 'string' },
                        description:
                            "Constant names that may remain SCREAMING_SNAKE_CASE because they mirror an external system's grammar (e.g. HTTP_STATUS_OK, STRIPE_WEBHOOK_SECRET).",
                    },
                },
            },
        ],
    },
    defaultOptions: [{ allow: [] }],
    create(context, [options]) {
        const allowSet = new Set(options.allow ?? []);

        return {
            VariableDeclarator(node: TypeScriptEsTree.VariableDeclarator) {
                if(node.id.type !== AST_NODE_TYPES.Identifier) return;
                if(!isScreamingSnakeCase(node.id.name)) return;
                if(allowSet.has(node.id.name)) return;
                if(isProcessEnvironmentAccess(node.init)) return;

                // Only flag `const` declarations. `let`/`var` SCREAMING_SNAKE is
                // exotic enough to ignore — and the immutability premise of the
                // rationale doesn't apply.
                if(node.parent.type !== AST_NODE_TYPES.VariableDeclaration) return;
                if(node.parent.kind !== 'const') return;

                // Determine if exported by checking for an enclosing
                // ExportNamedDeclaration.
                const isExported = node.parent.parent?.type === AST_NODE_TYPES.ExportNamedDeclaration;

                context.report({
                    node: node.id,
                    messageId: isExported ? 'noScreamingSnakeCaseExported' : 'noScreamingSnakeCaseLocal',
                    data: {
                        name: node.id.name,
                        suggestion: isExported ? toPascalCase(node.id.name) : toCamelCase(node.id.name),
                    },
                });
            },
        };
    },
});
