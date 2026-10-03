// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';
import {
    isImportSpecifierIdentifier,
    isReExportedSourceIdentifier,
    isMemberExpressionPropertyIdentifier,
    isQualifiedNameMemberIdentifier,
    resolvesToImportedBinding,
    isObjectLiteralKeyIdentifier,
    isReactMemberExpressionIdentifier,
    isReactQualifiedNameIdentifier,
    isReactReferencePropertyContext,
    isTypePropertySignatureKeyIdentifier,
    getEnclosingFunctionName,
    getEnclosingTypeDeclarationName,
} from '@nexus/code-quality/lint/utilities/IdentifierContextUtilities';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

/*
 * Options — which files may keep a framework's mandated spellings.
 *
 * The rule itself knows nothing about any framework. A consumer names the paths where a framework
 * owns an identifier, because only the consumer knows which framework it is running. Structure
 * passes Next.js's page, layout, route, and middleware paths; a codebase with no framework passes
 * nothing and every identifier is judged on its merits.
 */
interface RuleOptionsInterface {
    frameworkParameterFilePatterns?: string[];
    frameworkConstantFilePatterns?: string[];
    frameworkParameterScopeNames?: string[];
    frameworkParameterScopeSuffixes?: string[];
}

/*
 * True when the identifier sits inside a declaration the framework owns.
 *
 * A path pattern alone is not enough. Next.js reads `generateMetadata` and `generateStaticParams`
 * by name wherever they are declared, and a project may route through a component named
 * `*PageRoute` that lives outside the app directory entirely. In both cases the enclosing
 * declaration, not the filename, is what makes the spelling mandatory — so the caller names the
 * scopes exactly and this checks the enclosing function and the enclosing interface or type alias.
 *
 * A type name is matched after stripping the role suffixes our conventions append, so that
 * `PublicProfilePageRouteProperties` matches a `PageRoute` suffix the same way the function does.
 */
function isInsideFrameworkScope(
    node: TypeScriptEsTree.Identifier,
    scopeNames: string[] | undefined,
    scopeSuffixes: string[] | undefined,
): boolean {
    const hasScopeNames = scopeNames !== undefined && scopeNames.length > 0;
    const hasScopeSuffixes = scopeSuffixes !== undefined && scopeSuffixes.length > 0;
    if(!hasScopeNames && !hasScopeSuffixes) return false;

    function matches(name: string): boolean {
        if(hasScopeNames && scopeNames.includes(name)) return true;
        if(hasScopeSuffixes) {
            const baseName = name
                .replace(/Properties$/, '')
                .replace(/Interface$/, '')
                .replace(/Options$/, '')
                .replace(/Type$/, '');
            return scopeSuffixes.some(function(suffix) {
                return name.endsWith(suffix) || baseName.endsWith(suffix);
            });
        }
        return false;
    }

    const enclosingFunctionName = getEnclosingFunctionName(node);
    if(enclosingFunctionName !== null && matches(enclosingFunctionName)) return true;

    const enclosingTypeName = getEnclosingTypeDeclarationName(node);
    if(enclosingTypeName !== null && matches(enclosingTypeName)) return true;

    return false;
}

/*
 * Every spelling any branch below could possibly match, in one test.
 *
 * This exists purely to decide whether a name is worth spending scope resolution on, and it is the
 * reason the guards are ordered the way they are. `resolvesToImportedBinding` walks the whole child
 * scope tree from the identifier's scope, so running it per identifier costs the tree roughly two
 * and a half seconds — more than every other house rule combined — and the overwhelming majority of
 * that work is spent proving that names like `renderNodeOrComponent` are not imports, which no
 * branch would have asked about anyway.
 *
 * So the cheap question is asked first: could this name match anything at all? A name that fails
 * here cannot reach a report under any branch, so skipping the scope walk for it changes nothing
 * about what the rule finds. Measured against every distinct identifier in the tree, this rejects
 * 99.7% of them before any scope work happens.
 *
 * The alternation is deliberately a superset of the branches, never a subset. It over-matches
 * slightly (a name that passes here may still fall through every branch and report nothing), which
 * is the safe direction: a false positive here costs one scope walk, while a false negative would
 * silently stop the rule firing, and a rule that stops firing looks exactly like a clean run.
 *
 * If a branch below gains a new abbreviation, it must be added here too, or the rule will go quiet
 * for it. The four groups map one-to-one onto the branch families: whole-word names, `abbrev[A-Z]`
 * prefixes, `Abbrev` suffixes and the `Ms` special case, and mid-name word segments.
 */
const abbreviationCandidatePattern =
    /^(prop|props|param|params|ref|config|idx|arg|args|acc|char|fn|str|val|arr|obj|num|res|err|req|msg|min|max|prev|cur|pct|opts|ctx|db|tx|queryFn|mutationFn)$|^(ctx|db|tx|opts|cur|pct|prev|idx|config|prop|props|param|params|ref|arg|args|char|fn|str|val|arr|obj|num|res|err|req|msg|min|max)[A-Z]|(Prop|Props|Param|Params|Ref|Config|Idx|Arg|Args|Char|Fn|Str|Val|Arr|Obj|Num|Res|Err|Req|Msg|Min|Max)$|[a-z]Ms(?=$|[A-Z])|(Cwd|Dir|Env|Cli|Len|Seq|Db|Tx|Vars|Var)($|[A-Z0-9])/;

// True when the linted file matches any of the caller-supplied path substrings.
function matchesAnyFilePattern(filename: string, patterns: string[] | undefined): boolean {
    if(!patterns || patterns.length === 0) return false;
    const normalizedPath = filename.replace(/\\/g, '/');
    return patterns.some(function(pattern) {
        return normalizedPath.includes(pattern);
    });
}

// True when `node` is the name a rest element binds: `...args` in a parameter list or a destructuring
// pattern. The second shape is an annotated parameter, whose name nests one level deeper.
function isRestBindingName(node: TypeScriptEsTree.Node): boolean {
    return (
        node.parent?.type === AST_NODE_TYPES.RestElement ||
        (node.parent?.type === AST_NODE_TYPES.Identifier && node.parent.parent?.type === AST_NODE_TYPES.RestElement)
    );
}

// Rule
type MessageIdsType =
    | 'noProp'
    | 'noProps'
    | 'noParam'
    | 'noParams'
    | 'noRef'
    | 'noConfig'
    | 'noIdx'
    | 'noArg'
    | 'noArgs'
    | 'noAcc'
    | 'noChar'
    | 'noFn'
    | 'noStr'
    | 'noVal'
    | 'noArr'
    | 'noObj'
    | 'noNum'
    | 'noRes'
    | 'noErr'
    | 'noReq'
    | 'noMsg'
    | 'noMin'
    | 'noMax'
    | 'noPrev'
    | 'noCur'
    | 'noPct'
    | 'noOpts'
    | 'noCtx'
    | 'noDb'
    | 'noTx'
    | 'noPropSuffix'
    | 'noPropsSuffix'
    | 'noParamSuffix'
    | 'noParamsSuffix'
    | 'noRefSuffix'
    | 'noConfigSuffix'
    | 'noMsSuffix'
    | 'noWordSegment'
    | 'noIdxSuffix'
    | 'noArgSuffix'
    | 'noArgsSuffix'
    | 'noCharSuffix'
    | 'noFnSuffix'
    | 'noStrSuffix'
    | 'noValSuffix'
    | 'noArrSuffix'
    | 'noObjSuffix'
    | 'noNumSuffix'
    | 'noResSuffix'
    | 'noErrSuffix'
    | 'noReqSuffix'
    | 'noMsgSuffix'
    | 'noMinSuffix'
    | 'noMaxSuffix';

export default createLintRule<[RuleOptionsInterface], MessageIdsType>({
    name: 'consistency-no-abbreviated-identifier',
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Disallow abbreviated identifier names — use full words',
        },
        fixable: 'code',
        messages: {
            noProp: 'Identifier "prop" should not be abbreviated. Use "property" or a more descriptive name.',
            noProps: 'Identifier "props" should not be abbreviated. Use "properties" or a more descriptive name.',
            noParam: 'Identifier "param" should not be abbreviated. Use "parameter" or a more descriptive name.',
            noParams: 'Identifier "params" should not be abbreviated. Use "parameters" or a more descriptive name.',
            noRef: 'Identifier "ref" should not be abbreviated. Use "reference" or a more descriptive name.',
            noConfig: 'Identifier "config" should not be abbreviated. Use "configuration" or a more descriptive name.',
            noIdx: 'Identifier "idx" should not be abbreviated. Use "index" or a more descriptive name.',
            noArg: 'Identifier "arg" should not be abbreviated. Use "argument", "commandArgument", or a more descriptive name.',
            noArgs: 'Identifier "args" should not be abbreviated. Use "arguments", "commandArguments", "commandLineArguments", or a more descriptive name.',
            noAcc: 'Identifier "acc" should not be abbreviated. Pick a name that describes what is being accumulated — "total", "sum", "groupedItems", or whatever fits the reduce.',
            noChar: 'Identifier "char" should not be abbreviated. Use "character" or a more descriptive name.',
            noFn: 'Identifier "fn" should not be abbreviated. Use "callback", "handler", "factory", or a more descriptive name.',
            noStr: 'Identifier "str" should not be abbreviated. Use "string" or a more descriptive name.',
            noVal: 'Identifier "val" should not be abbreviated. Use "value" or a more descriptive name.',
            noArr: 'Identifier "arr" should not be abbreviated. Use "array" or a more descriptive name.',
            noObj: 'Identifier "obj" should not be abbreviated. Use "object" or a more descriptive name.',
            noNum: 'Identifier "num" should not be abbreviated. Use "number" or a more descriptive name.',
            noRes: 'Identifier "res" should not be abbreviated. Use "response", "result", or a more descriptive name.',
            noErr: 'Identifier "err" should not be abbreviated. Use "error" or a more descriptive name.',
            noReq: 'Identifier "req" should not be abbreviated. Use "request" or a more descriptive name.',
            noMsg: 'Identifier "msg" should not be abbreviated. Use "message" or a more descriptive name.',
            noMin: 'Identifier "min" should not be abbreviated. Use "minimum" or a more descriptive name.',
            noMax: 'Identifier "max" should not be abbreviated. Use "maximum" or a more descriptive name.',
            noPrev: 'Identifier "{{name}}" should not be abbreviated. Use "{{suggestedName}}".',
            noCur: 'Identifier "{{name}}" should not be abbreviated. Use "{{suggestedName}}".',
            noPct: 'Identifier "{{name}}" should not be abbreviated. Use "{{suggestedName}}".',
            noOpts: 'Identifier "{{name}}" should not be abbreviated. Use "{{suggestedName}}".',
            noCtx: 'Identifier "{{name}}" should not be abbreviated. Use "{{suggestedName}}".',
            noDb: 'Identifier "{{name}}" should not be abbreviated. Use "{{suggestedName}}".',
            noTx: 'Identifier "{{name}}" should not be abbreviated. Use "{{suggestedName}}".',
            noPropSuffix: 'Identifier "{{name}}" should not end with "Prop". Use "{{suggestedName}}".',
            noPropsSuffix: 'Identifier "{{name}}" should not end with "Props". Use "{{suggestedName}}".',
            noParamSuffix: 'Identifier "{{name}}" should not end with "Param". Use "{{suggestedName}}".',
            noParamsSuffix: 'Identifier "{{name}}" should not end with "Params". Use "{{suggestedName}}".',
            noRefSuffix: 'Identifier "{{name}}" should not end with "Ref". Use "{{suggestedName}}".',
            noConfigSuffix: 'Identifier "{{name}}" should not end with "Config". Use "{{suggestedName}}".',
            noMsSuffix:
                'Identifier "{{name}}" should not abbreviate milliseconds as "Ms". Use "{{suggestedName}}", which is how the rest of the tree spells a millisecond value.',
            noWordSegment: 'Identifier "{{name}}" abbreviates "{{word}}". Use "{{suggestedName}}".',
            noIdxSuffix: 'Identifier "{{name}}" should not end with "Idx". Use "{{suggestedName}}".',
            noArgSuffix: 'Identifier "{{name}}" should not end with "Arg". Use "{{suggestedName}}".',
            noArgsSuffix: 'Identifier "{{name}}" should not end with "Args". Use "{{suggestedName}}".',
            noCharSuffix: 'Identifier "{{name}}" should not end with "Char". Use "{{suggestedName}}".',
            noFnSuffix:
                'Identifier "{{name}}" should not end with "Fn". Use a more descriptive name — drop the "Fn" suffix or rename to a role like "Handler", "Callback", "Factory".',
            noStrSuffix: 'Identifier "{{name}}" should not end with "Str". Use "{{suggestedName}}".',
            noValSuffix: 'Identifier "{{name}}" should not end with "Val". Use "{{suggestedName}}".',
            noArrSuffix: 'Identifier "{{name}}" should not end with "Arr". Use "{{suggestedName}}".',
            noObjSuffix: 'Identifier "{{name}}" should not end with "Obj". Use "{{suggestedName}}".',
            noNumSuffix: 'Identifier "{{name}}" should not end with "Num". Use "{{suggestedName}}".',
            noResSuffix: 'Identifier "{{name}}" should not end with "Res". Use "{{suggestedName}}".',
            noErrSuffix: 'Identifier "{{name}}" should not end with "Err". Use "{{suggestedName}}".',
            noReqSuffix: 'Identifier "{{name}}" should not end with "Req". Use "{{suggestedName}}".',
            noMsgSuffix: 'Identifier "{{name}}" should not end with "Msg". Use "{{suggestedName}}".',
            noMinSuffix: 'Identifier "{{name}}" should not end with "Min". Use "{{suggestedName}}".',
            noMaxSuffix: 'Identifier "{{name}}" should not end with "Max". Use "{{suggestedName}}".',
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                properties: {
                    frameworkParameterFilePatterns: {
                        type: 'array',
                        items: { type: 'string' },
                        description:
                            'Path substrings whose files may use framework-mandated parameter names verbatim (`params`, `searchParams`). Next.js demands these spellings in page, layout, and route files, and a rename there breaks the framework contract rather than improving the name.',
                    },
                    frameworkConstantFilePatterns: {
                        type: 'array',
                        items: { type: 'string' },
                        description:
                            'Path substrings whose files may declare a framework-mandated `config` constant. Next.js middleware requires `export const config` by that exact name.',
                    },
                    frameworkParameterScopeNames: {
                        type: 'array',
                        items: { type: 'string' },
                        description:
                            'Exact names of functions, interfaces, or type aliases inside which framework-mandated parameter names are allowed, wherever the file lives. Next.js reads `generateMetadata` and `generateStaticParams` by name.',
                    },
                    frameworkParameterScopeSuffixes: {
                        type: 'array',
                        items: { type: 'string' },
                        description:
                            'Name suffixes with the same effect as frameworkParameterScopeNames, matched against the declaration name and against that name with role suffixes stripped, so `PageRoute` also covers `SomethingPageRouteProperties`.',
                    },
                },
            },
        ],
    },
    defaultOptions: [
        {
            frameworkParameterFilePatterns: [],
            frameworkConstantFilePatterns: [],
            frameworkParameterScopeNames: [],
            frameworkParameterScopeSuffixes: [],
        },
    ],
    create(context, [options]) {
        const isFrameworkParameterFile = matchesAnyFilePattern(
            context.filename,
            options.frameworkParameterFilePatterns,
        );
        const isFrameworkConstantFile = matchesAnyFilePattern(context.filename, options.frameworkConstantFilePatterns);

        // Whitelist of allowed names that would otherwise be flagged
        const allowedNames = new Set<string>([
            'URLSearchParams', // Web API
        ]);

        /*
         * Words that merely contain an abbreviation's letters.
         *
         * `InnoDb` is MySQL's storage engine and a proper noun, so the `Db` inside
         * it is not standing in for anything: renaming it to `InnoDatabase` names
         * a thing that does not exist. Matched as a segment rather than as a whole
         * identifier, because it appears inside longer names like
         * `InnoDbMaximumIndexKeyBytes`.
         */
        const allowedSegments = ['InnoDb'];

        /*
         * Whether every binding of `args` in this file is a rest, `...args` or `[first, ...args]`.
         *
         * The rest declaration is exempt below, and its uses have to agree with it: the name was
         * chosen once, at an exempt site, so reporting `target(...args)` lands the finding away
         * from where anyone could act on it. Answered for the file rather than per reference, the
         * same test cohere uses (it has no scope analysis), so the two engines agree finding for
         * finding: a file that also binds a plain `args` parameter or catch binding keeps reporting
         * every `args`, erring toward a finding. Computed on the first `args`, so no other file pays.
         */
        let argumentsNameRestOnly: boolean | undefined;
        function isArgumentsNameRestOnly(): boolean {
            if(argumentsNameRestOnly === undefined) {
                const definitions =
                    context.sourceCode.scopeManager?.scopes.flatMap(function(scope) {
                        return scope.variables
                            .filter(function(variable) {
                                return variable.name === 'args';
                            })
                            .flatMap(function(variable) {
                                return variable.defs;
                            });
                    }) ?? [];
                argumentsNameRestOnly =
                    definitions.length > 0 &&
                    definitions.every(function(definition) {
                        return isRestBindingName(definition.name);
                    });
            }
            return argumentsNameRestOnly;
        }
        function containsAllowedSegment(name: string): boolean {
            return allowedSegments.some(function(segment) {
                return name.includes(segment);
            });
        }

        /*
         * Fixer helper — replace only the identifier's name, not its full AST range.
         * TypeScriptEsTree `Identifier` nodes carry their `typeAnnotation` as a child, and the
         * node's `range` spans through it. `fixer.replaceText(node, 'x')` would wipe
         * the annotation, which collides badly with other fixes in the same pass
         * (rename the referenced type, lose the annotation, typecheck breaks).
         */
        type FixerType = Parameters<NonNullable<Parameters<typeof context.report>[0]['fix']>>[0];
        function renameIdentifier(fixer: FixerType, node: TypeScriptEsTree.Identifier, replacement: string) {
            return fixer.replaceTextRange([node.range[0], node.range[0] + node.name.length], replacement);
        }

        /*
         * Guardrail — TS interface/type property signature keys often shape external
         * surfaces (HTML props, cookie spec, Google API wire fields). A blind autofix
         * there renames only the declaration side and breaks every caller that hits
         * the object-literal-key skip. Report the issue so it shows up for triage,
         * but strip the autofix — the author picks: rename the whole chain manually,
         * or add `eslint-disable-next-line` if it's an external contract.
         */
        function reportWithTypeKeyGuard(
            isTypePropertyKey: boolean,
            descriptor: Parameters<typeof context.report>[0],
        ): void {
            if(isTypePropertyKey && 'fix' in descriptor) {
                const rest = { ...descriptor };
                delete (rest as { fix?: unknown }).fix;
                context.report(rest);
                return;
            }
            context.report(descriptor);
        }

        return {
            Identifier(node: TypeScriptEsTree.Identifier) {
                /*
                 * Cheapest question first: could this name match any branch at all?
                 *
                 * Everything below this line is a skip, so a name no branch could match reports
                 * nothing whichever order the guards run in. Leaving early here is therefore
                 * invisible to the rule's output and removes the scope walk for 99.7% of
                 * identifiers. See `abbreviationCandidatePattern` for why this must stay a superset
                 * of the branches.
                 */
                if(!abbreviationCandidatePattern.test(node.name)) return;

                // Skip React.* member expressions and TypeScript type references
                if(isReactMemberExpressionIdentifier(node)) return;
                if(isReactQualifiedNameIdentifier(node)) return;

                // Skip imported identifiers (we can't control external library names)
                if(isImportSpecifierIdentifier(node)) return;
                if(isReExportedSourceIdentifier(node)) return;

                /*
                 * And skip every reference to one. The specifier check above only recognises the
                 * import line, so a use of the imported name was still rewritten, and the import
                 * organiser then dropped the specifier nothing appeared to reference any more.
                 * `loadConfig` from `tsconfig-paths` lost its import that way.
                 *
                 * This stays strictly ahead of every report and every fix below, because that is
                 * the whole point of it: it is not an optimisation, it is what stops `--fix` from
                 * renaming a name this file does not own. The name test above it is allowed to run
                 * first only because that test never reports, it only declines to look further.
                 * Nothing that reports or builds a fixer may be hoisted above this line.
                 */
                if(resolvesToImportedBinding(node, context.sourceCode.getScope(node))) return;

                /*
                 * A property read off another object, and a key in an object literal, are both
                 * somebody else's spelling: the first belongs to whatever declared the object, the
                 * second to the type the literal satisfies. Renaming either changes what the code
                 * reaches for rather than what it calls something.
                 *
                 * Both checks sit here rather than inside each branch. They were per-branch before
                 * and the branches drifted: fourteen of them had no member guard, twenty-two had no
                 * object-key guard, and a `--fix` pass rewrote `tsconfigPaths.loadConfig`,
                 * `prettier.resolveConfig`, a GraphQL schema's `toConfig`, and every `idx:` key in a
                 * literal whose type still said `idx`. One guard cannot drift from itself.
                 */
                if(isMemberExpressionPropertyIdentifier(node)) return;
                if(isObjectLiteralKeyIdentifier(node)) return;

                /*
                 * Skip a member of a qualified type name for the same reason: `Config` in
                 * `TSESLint.FlatConfig.Config` is typescript-eslint's spelling, reachable here only
                 * because we import the namespace, and renaming it is not on offer.
                 */
                if(isQualifiedNameMemberIdentifier(node)) return;

                const isTypePropertyKey = isTypePropertySignatureKeyIdentifier(node);
                const report = function(descriptor: Parameters<typeof context.report>[0]) {
                    reportWithTypeKeyGuard(isTypePropertyKey, descriptor);
                };

                // Skip type references — `validators: FormValidateOrFn<T>` refers to an external
                // type we can't rename. The import itself is already skipped above; this covers
                // the usage sites.
                if(node.parent?.type === AST_NODE_TYPES.TSTypeReference && node.parent.typeName === node) return;

                // Skip allowed names
                if(allowedNames.has(node.name)) return;

                // TanStack Query API — `queryFn` / `mutationFn` are property names the library
                // contract requires. Allow them only as object literal property keys, where the
                // intent is clearly "I'm passing this to a TanStack hook". A bare variable named
                // `queryFn` still fires.
                if((node.name === 'queryFn' || node.name === 'mutationFn') && isObjectLiteralKeyIdentifier(node))
                    return;

                if(node.name === 'prop') {
                    report({
                        node,
                        messageId: 'noProp',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, 'property');
                        },
                    });
                    return;
                }

                if(node.name === 'props') {
                    // Allow accessing .props on React elements (e.g., element.props.id)
                    report({
                        node,
                        messageId: 'noProps',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, 'properties');
                        },
                    });
                    return;
                }

                if(node.name === 'param') {
                    // Allow .param member expression access (AST node property)
                    report({
                        node,
                        messageId: 'noParam',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, 'parameter');
                        },
                    });
                    return;
                }

                if(node.name === 'params') {
                    // Allow .params member expression access (AST node property)
                    // Next.js framework API — `params` is required by Next.js in
                    // page.tsx / layout.tsx route handlers and prop types.
                    if(isFrameworkParameterFile) return;
                    if(
                        isInsideFrameworkScope(
                            node,
                            options.frameworkParameterScopeNames,
                            options.frameworkParameterScopeSuffixes,
                        )
                    ) {
                        return;
                    }

                    report({
                        node,
                        messageId: 'noParams',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, 'parameters');
                        },
                    });
                    return;
                }

                if(node.name === 'ref') {
                    // Skip if accessing .ref property on an object (like element.ref)
                    /*
                     * React 19 made `ref` a regular property on function components.
                     * The canonical name is now load-bearing — interface keys,
                     * destructured shorthand properties, and forward-into-child
                     * JSX attribute values all need to read as `ref` for consumers
                     * to wire refs up correctly. Skip every legitimate React 19
                     * ref-as-property position via the dedicated helper.
                     */
                    if(isReactReferencePropertyContext(node)) return;

                    report({
                        node,
                        messageId: 'noRef',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, 'reference');
                        },
                    });
                    return;
                }

                if(node.name === 'config') {
                    // Skip if this is a property key in an object literal
                    // Skip if accessing .config property on an object
                    // Next.js middleware requires `export const config` as a convention
                    if(isFrameworkConstantFile) return;

                    report({
                        node,
                        messageId: 'noConfig',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, 'configuration');
                        },
                    });
                    return;
                }

                if(node.name === 'idx') {
                    report({
                        node,
                        messageId: 'noIdx',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, 'index');
                        },
                    });
                    return;
                }

                if(node.name === 'arg') {
                    report({ node, messageId: 'noArg' });
                    return;
                }

                if(node.name === 'args') {
                    // Skip rest parameters in variadic/framework functions — `...args`, and every
                    // use of a name the file binds only that way
                    if(isRestBindingName(node) || isArgumentsNameRestOnly()) return;

                    report({ node, messageId: 'noArgs' });
                    return;
                }

                if(node.name === 'acc') {
                    report({ node, messageId: 'noAcc' });
                    return;
                }

                if(node.name === 'char') {
                    // Skip object literal keys like `char:` (e.g. Prism syntax theme token names)

                    report({
                        node,
                        messageId: 'noChar',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, 'character');
                        },
                    });
                    return;
                }

                if(node.name === 'fn') {
                    report({ node, messageId: 'noFn' });
                    return;
                }

                if(node.name === 'str') {
                    report({
                        node,
                        messageId: 'noStr',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, 'string');
                        },
                    });
                    return;
                }

                // `ctx` / `ctxX` — autofix to `context` / `contextX`.
                if(node.name === 'ctx' || (/^ctx[A-Z]/.test(node.name) && !node.name.startsWith('context'))) {
                    const suggestedName = node.name === 'ctx' ? 'context' : node.name.replace(/^ctx/, 'context');
                    report({
                        node,
                        messageId: 'noCtx',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                /*
                 * `db` / `dbX` — autofix to `database` / `databaseX`.
                 *
                 * The guard is `startsWith('database')` rather than a check for the
                 * two letters, because `dbCode` and `database` both begin `d`,`b`
                 * and only the second is already spelled out.
                 */
                if(
                    !containsAllowedSegment(node.name) &&
                    (node.name === 'db' || (/^db[A-Z]/.test(node.name) && !node.name.startsWith('database')))
                ) {
                    const suggestedName = node.name === 'db' ? 'database' : node.name.replace(/^db/, 'database');
                    report({
                        node,
                        messageId: 'noDb',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                /*
                 * `tx` / `txX` — autofix to `transaction` / `transactionX`.
                 *
                 * Two letters that carry a whole concept: a transaction is the thing
                 * that makes a group of writes atomic, and a reader meeting `tx` has
                 * to already know that to read the line.
                 */
                if(node.name === 'tx' || (/^tx[A-Z]/.test(node.name) && !node.name.startsWith('transaction'))) {
                    const suggestedName = node.name === 'tx' ? 'transaction' : node.name.replace(/^tx/, 'transaction');
                    report({
                        node,
                        messageId: 'noTx',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                // `opts` / `optsX` — autofix to `options` / `optionsX`.
                if(node.name === 'opts' || (/^opts[A-Z]/.test(node.name) && !node.name.startsWith('options'))) {
                    const suggestedName = node.name === 'opts' ? 'options' : node.name.replace(/^opts/, 'options');
                    report({
                        node,
                        messageId: 'noOpts',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                // `cur` — exact and `curX` camelCase prefix. Autofix to `current` / `currentX`.
                // Guard: `current` already starts with `cur`, so the `!startsWith('current')` check
                // prevents re-firing on already-fixed names.
                if(node.name === 'cur' || (/^cur[A-Z]/.test(node.name) && !node.name.startsWith('current'))) {
                    const suggestedName = node.name === 'cur' ? 'current' : node.name.replace(/^cur/, 'current');
                    report({
                        node,
                        messageId: 'noCur',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                // `pct` — exact and `pctX` camelCase prefix. Autofix to `percent` / `percentX`.
                if(node.name === 'pct' || (/^pct[A-Z]/.test(node.name) && !node.name.startsWith('percent'))) {
                    const suggestedName = node.name === 'pct' ? 'percent' : node.name.replace(/^pct/, 'percent');
                    report({
                        node,
                        messageId: 'noPct',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                // `prev` — exact and `prevX` camelCase prefix. Autofix to `previous` / `previousX`.
                if(node.name === 'prev' || (/^prev[A-Z]/.test(node.name) && !node.name.startsWith('previous'))) {
                    const suggestedName = node.name === 'prev' ? 'previous' : node.name.replace(/^prev/, 'previous');
                    report({
                        node,
                        messageId: 'noPrev',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                // The rest of the abbreviation family — `val`, `arr`, `obj`, `num`,
                // `res`, `err`, `req`, `msg`. All deterministic autofixes to full words.
                // Use a Map to avoid prototype chain lookups (e.g. name="toString").
                const exactAbbreviations = new Map<string, { full: string; messageId: MessageIdsType }>([
                    ['val', { full: 'value', messageId: 'noVal' }],
                    ['arr', { full: 'array', messageId: 'noArr' }],
                    ['obj', { full: 'object', messageId: 'noObj' }],
                    ['num', { full: 'number', messageId: 'noNum' }],
                    ['res', { full: 'response', messageId: 'noRes' }],
                    ['err', { full: 'error', messageId: 'noErr' }],
                    ['req', { full: 'request', messageId: 'noReq' }],
                    ['msg', { full: 'message', messageId: 'noMsg' }],
                    ['min', { full: 'minimum', messageId: 'noMin' }],
                    ['max', { full: 'maximum', messageId: 'noMax' }],
                ]);
                const exactAbbreviation = exactAbbreviations.get(node.name);
                if(exactAbbreviation !== undefined) {
                    const { full, messageId: exactMessageId } = exactAbbreviation;
                    report({
                        node,
                        messageId: exactMessageId,
                        fix(fixer) {
                            return renameIdentifier(fixer, node, full);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Prop') && !node.name.endsWith('Properties')) {
                    const suggestedName = node.name.replace(/Prop$/, 'Property');
                    report({
                        node,
                        messageId: 'noPropSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Props') && !node.name.endsWith('Properties')) {
                    const suggestedName = node.name.replace(/Props$/, 'Properties');
                    report({
                        node,
                        messageId: 'noPropsSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Param')) {
                    const suggestedName = node.name.replace(/Param$/, 'Parameter');
                    report({
                        node,
                        messageId: 'noParamSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Params')) {
                    // Allow dot-notation access e.g. parsedUrl.searchParams
                    // Next.js framework API — `searchParams` is required verbatim
                    // in page.tsx / layout.tsx files. Skip the suffix rewrite.
                    if(isFrameworkParameterFile) return;
                    if(
                        isInsideFrameworkScope(
                            node,
                            options.frameworkParameterScopeNames,
                            options.frameworkParameterScopeSuffixes,
                        )
                    ) {
                        return;
                    }

                    const suggestedName = node.name.replace(/Params$/, 'Parameters');
                    report({
                        node,
                        messageId: 'noParamsSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                /*
                 * A millisecond suffix, which the tree already spells out far more often than it
                 * abbreviates: `durationInMilliseconds` outnumbers `durationMs` more than two to
                 * one for the identical value, and `expiresInSeconds` shows the `In<Unit>` shape
                 * generalizes past this one unit. So the rename follows what the majority of the
                 * codebase already decided rather than introducing a third spelling.
                 *
                 * The check is deliberately narrow, and reads `Ms` as a camelCase word rather than
                 * as two letters. It requires a lowercase letter before it, and either the end of
                 * the name or the start of the next word after it, so the unit is matched wherever
                 * it sits: `maximumAgeMs` and `maximumAgeMsHalf` both count, while `SMS`, `LLMs`,
                 * and `CountryCodeMS` are words that merely contain the letters, and `msgText` and
                 * `someMsgHandler` fail the lookahead because `Msg` continues in lowercase.
                 *
                 * Anchoring only to the end would have missed the middle, which is how
                 * `maximumAgeMsHalf` sat unreported while every one of its siblings was caught.
                 *
                 * Foreign names like Node's `mtimeMs` on `Stats` still match, and a consumer cannot
                 * rename those, so they take a stated disable at their single site the way every
                 * other foreign spelling in the tree does.
                 */
                if(/[a-z]Ms(?=$|[A-Z])/.test(node.name)) {
                    const suggestedName = node.name.replace(/([a-z])Ms(?=$|[A-Z])/, '$1InMilliseconds');
                    report({
                        node,
                        messageId: 'noMsSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Ref')) {
                    const suggestedName = node.name.replace(/Ref$/, 'Reference');
                    report({
                        node,
                        messageId: 'noRefSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Config')) {
                    const suggestedName = node.name.replace(/Config$/, 'Configuration');
                    report({
                        node,
                        messageId: 'noConfigSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Idx')) {
                    const suggestedName = node.name.replace(/Idx$/, 'Index');
                    report({
                        node,
                        messageId: 'noIdxSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Arg') && !node.name.endsWith('argument') && !node.name.endsWith('Argument')) {
                    const suggestedName = node.name.replace(/Arg$/, 'Argument');
                    report({
                        node,
                        messageId: 'noArgSuffix',
                        data: { name: node.name, suggestedName },
                    });
                    return;
                }

                if(node.name.endsWith('Args') && !node.name.endsWith('arguments') && !node.name.endsWith('Arguments')) {
                    const suggestedName = node.name.replace(/Args$/, 'Arguments');
                    report({
                        node,
                        messageId: 'noArgsSuffix',
                        data: { name: node.name, suggestedName },
                        /*
                         * Safe to write, unlike the bare `args` above it. `arguments` is a reserved
                         * binding, which is why a lone `args` only reports and leaves the new name
                         * to a human, but `esBuildArgs` already carries the word that says what the
                         * arguments are for and only needs the abbreviation spelled out. Its
                         * neighbour `Char` has had a fixer all along for the same reason.
                         */
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Char') && !node.name.endsWith('character') && !node.name.endsWith('Character')) {
                    const suggestedName = node.name.replace(/Char$/, 'Character');
                    report({
                        node,
                        messageId: 'noCharSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(node.name.endsWith('Fn') && !node.name.endsWith('function') && !node.name.endsWith('Function')) {
                    const suggestedName = node.name.replace(/Fn$/, '');
                    report({
                        node,
                        messageId: 'noFnSuffix',
                        data: { name: node.name, suggestedName: suggestedName || 'a descriptive name' },
                    });
                    return;
                }

                if(node.name.endsWith('Str') && !node.name.endsWith('string') && !node.name.endsWith('String')) {
                    const suggestedName = node.name.replace(/Str$/, 'String');
                    report({
                        node,
                        messageId: 'noStrSuffix',
                        data: { name: node.name, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                // Suffix checks for the rest of the family — same shape as `Str`.
                const suffixAbbreviations: {
                    suffix: string;
                    replacement: string;
                    lowerWord: string;
                    upperWord: string;
                    messageId: MessageIdsType;
                }[] = [
                    {
                        suffix: 'Val',
                        replacement: 'Value',
                        lowerWord: 'value',
                        upperWord: 'Value',
                        messageId: 'noValSuffix',
                    },
                    {
                        suffix: 'Arr',
                        replacement: 'Array',
                        lowerWord: 'array',
                        upperWord: 'Array',
                        messageId: 'noArrSuffix',
                    },
                    {
                        suffix: 'Obj',
                        replacement: 'Object',
                        lowerWord: 'object',
                        upperWord: 'Object',
                        messageId: 'noObjSuffix',
                    },
                    {
                        suffix: 'Num',
                        replacement: 'Number',
                        lowerWord: 'number',
                        upperWord: 'Number',
                        messageId: 'noNumSuffix',
                    },
                    {
                        suffix: 'Res',
                        replacement: 'Response',
                        lowerWord: 'response',
                        upperWord: 'Response',
                        messageId: 'noResSuffix',
                    },
                    {
                        suffix: 'Err',
                        replacement: 'Error',
                        lowerWord: 'error',
                        upperWord: 'Error',
                        messageId: 'noErrSuffix',
                    },
                    {
                        suffix: 'Req',
                        replacement: 'Request',
                        lowerWord: 'request',
                        upperWord: 'Request',
                        messageId: 'noReqSuffix',
                    },
                    {
                        suffix: 'Msg',
                        replacement: 'Message',
                        lowerWord: 'message',
                        upperWord: 'Message',
                        messageId: 'noMsgSuffix',
                    },
                    {
                        suffix: 'Min',
                        replacement: 'Minimum',
                        lowerWord: 'minimum',
                        upperWord: 'Minimum',
                        messageId: 'noMinSuffix',
                    },
                    {
                        suffix: 'Max',
                        replacement: 'Maximum',
                        lowerWord: 'maximum',
                        upperWord: 'Maximum',
                        messageId: 'noMaxSuffix',
                    },
                ];
                for(const entry of suffixAbbreviations) {
                    if(
                        node.name.endsWith(entry.suffix) &&
                        !node.name.endsWith(entry.lowerWord) &&
                        !node.name.endsWith(entry.upperWord)
                    ) {
                        const suggestedName = node.name.replace(new RegExp(`${entry.suffix}$`), entry.replacement);
                        report({
                            node,
                            messageId: entry.messageId,
                            data: { name: node.name, suggestedName },
                            fix(fixer) {
                                return renameIdentifier(fixer, node, suggestedName);
                            },
                        });
                        return;
                    }
                }

                // Prefix checks — camelCase continuation e.g. paramsText, configValue, idxStart
                // Guard: must start with abbrev + uppercase, but not already the full word
                if(/^idx[A-Z]/.test(node.name)) {
                    const suggestedName = node.name.replace(/^idx/, 'index');
                    report({
                        node,
                        messageId: 'noIdx',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(/^config[A-Z]/.test(node.name) && !node.name.startsWith('configuration')) {
                    const suggestedName = node.name.replace(/^config/, 'configuration');
                    report({
                        node,
                        messageId: 'noConfig',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(/^prop[A-Z]/.test(node.name) && !node.name.startsWith('propert')) {
                    const suggestedName = node.name.replace(/^prop/, 'property');
                    report({
                        node,
                        messageId: 'noProp',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(/^props[A-Z]/.test(node.name) && !node.name.startsWith('propert')) {
                    const suggestedName = node.name.replace(/^props/, 'properties');
                    report({
                        node,
                        messageId: 'noProps',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(/^param[A-Z]/.test(node.name) && !node.name.startsWith('parameter')) {
                    const suggestedName = node.name.replace(/^param/, 'parameter');
                    report({
                        node,
                        messageId: 'noParam',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(/^params[A-Z]/.test(node.name) && !node.name.startsWith('parameter')) {
                    const suggestedName = node.name.replace(/^params/, 'parameters');
                    report({
                        node,
                        messageId: 'noParams',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(/^ref[A-Z]/.test(node.name) && !node.name.startsWith('reference')) {
                    const suggestedName = node.name.replace(/^ref/, 'reference');
                    report({
                        node,
                        messageId: 'noRef',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(/^arg[A-Z]/.test(node.name) && !node.name.startsWith('argument')) {
                    report({ node, messageId: 'noArg' });
                    return;
                }

                if(/^args[A-Z]/.test(node.name) && !node.name.startsWith('arguments')) {
                    report({ node, messageId: 'noArgs' });
                    return;
                }

                if(/^char[A-Z]/.test(node.name) && !node.name.startsWith('character')) {
                    // Skip String methods like .charCodeAt, .charAt — these are built-ins we can't rename
                    const suggestedName = node.name.replace(/^char/, 'character');
                    report({
                        node,
                        messageId: 'noChar',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                if(/^fn[A-Z]/.test(node.name) && !node.name.startsWith('function')) {
                    report({ node, messageId: 'noFn' });
                    return;
                }

                if(/^str[A-Z]/.test(node.name) && !node.name.startsWith('string')) {
                    const suggestedName = node.name.replace(/^str/, 'string');
                    report({
                        node,
                        messageId: 'noStr',
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }

                // Prefix checks for the rest of the family.
                const prefixAbbreviations: {
                    prefix: string;
                    replacement: string;
                    fullWord: string;
                    messageId: MessageIdsType;
                }[] = [
                    { prefix: 'val', replacement: 'value', fullWord: 'value', messageId: 'noVal' },
                    { prefix: 'arr', replacement: 'array', fullWord: 'array', messageId: 'noArr' },
                    { prefix: 'obj', replacement: 'object', fullWord: 'object', messageId: 'noObj' },
                    { prefix: 'num', replacement: 'number', fullWord: 'number', messageId: 'noNum' },
                    { prefix: 'res', replacement: 'response', fullWord: 'response', messageId: 'noRes' },
                    { prefix: 'err', replacement: 'error', fullWord: 'error', messageId: 'noErr' },
                    { prefix: 'req', replacement: 'request', fullWord: 'request', messageId: 'noReq' },
                    { prefix: 'msg', replacement: 'message', fullWord: 'message', messageId: 'noMsg' },
                    { prefix: 'min', replacement: 'minimum', fullWord: 'minimum', messageId: 'noMin' },
                    { prefix: 'max', replacement: 'maximum', fullWord: 'maximum', messageId: 'noMax' },
                ];
                for(const entry of prefixAbbreviations) {
                    const prefixRegex = new RegExp(`^${entry.prefix}[A-Z]`);
                    if(prefixRegex.test(node.name) && !node.name.startsWith(entry.fullWord)) {
                        const suggestedName = node.name.replace(new RegExp(`^${entry.prefix}`), entry.replacement);
                        report({
                            node,
                            messageId: entry.messageId,
                            fix(fixer) {
                                return renameIdentifier(fixer, node, suggestedName);
                            },
                        });
                        return;
                    }
                }

                /*
                 * Abbreviations that are a camelCase word wherever they sit, rather than only at
                 * the start or the end.
                 *
                 * The branches above anchor: `^max[A-Z]` catches `maximumAge` and misses
                 * `DatabaseMaxPageSize`, and a suffix check catches `userWorkingDirectory` and misses
                 * `originalInitCwd`. Both spellings are the same abbreviation and a reader meets
                 * them the same way, so the position it happens to occupy should not decide
                 * whether the rule speaks.
                 *
                 * A segment is matched when the characters before it are not lowercase letters
                 * continuing a longer word, and what follows is either the end of the name or the
                 * start of the next word. That is what keeps `Direction` from reading as `Dir`,
                 * `Environment` from reading as `Env`, and `SMS` from reading as anything.
                 */
                const wordSegmentAbbreviations: { word: string; replacement: string }[] = [
                    { word: 'Cwd', replacement: 'WorkingDirectory' },
                    { word: 'Dir', replacement: 'Directory' },
                    { word: 'Env', replacement: 'Environment' },
                    { word: 'Cli', replacement: 'CommandLineInterface' },
                    { word: 'Len', replacement: 'Length' },
                    { word: 'Seq', replacement: 'Sequence' },
                    { word: 'Db', replacement: 'Database' },
                    { word: 'Tx', replacement: 'Transaction' },
                    { word: 'Vars', replacement: 'Variables' },
                    { word: 'Var', replacement: 'Variable' },
                ];
                if(containsAllowedSegment(node.name)) return;

                for(const entry of wordSegmentAbbreviations) {
                    // Not preceded by a lowercase letter that would make this the tail of a
                    // longer word, and followed by the end of the name or a new word.
                    const segmentRegex = new RegExp(`(^|[^a-zA-Z])${entry.word}($|[A-Z0-9])`);
                    const camelSegmentRegex = new RegExp(`[a-z0-9]${entry.word}($|[A-Z0-9])`);
                    if(!segmentRegex.test(node.name) && !camelSegmentRegex.test(node.name)) continue;

                    const suggestedName = node.name.replace(
                        new RegExp(`${entry.word}($|[A-Z0-9])`),
                        `${entry.replacement}$1`,
                    );
                    if(suggestedName === node.name) continue;

                    report({
                        node,
                        messageId: 'noWordSegment',
                        data: { name: node.name, word: entry.word, suggestedName },
                        fix(fixer) {
                            return renameIdentifier(fixer, node, suggestedName);
                        },
                    });
                    return;
                }
            },
        };
    },
});
