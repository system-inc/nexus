// Dependencies - Third-party
import EsLintPluginEsLintComments from '@eslint-community/eslint-plugin-eslint-comments';

// Dependencies - Nexus
import type { LintEngineDifferenceReasonType } from '@nexus/code-quality/lint/LintEngineParity';
import boundaryNoInternalImportRule from '@nexus/code-quality/lint/rules/BoundaryNoInternalImportRule';
import boundaryNoNexusOutsideImportRule from '@nexus/code-quality/lint/rules/BoundaryNoNexusOutsideImportRule';
import boundaryNoProjectImportRule from '@nexus/code-quality/lint/rules/BoundaryNoProjectImportRule';
import ConsistencyNoAbbreviatedIdentifierRule from '@nexus/code-quality/lint/rules/ConsistencyNoAbbreviatedIdentifierRule';
import ConsistencyNoAmbiguousIdentifierRule from '@nexus/code-quality/lint/rules/ConsistencyNoAmbiguousIdentifierRule';
import ConsistencyNoBooleanOutcomeRule from '@nexus/code-quality/lint/rules/ConsistencyNoBooleanOutcomeRule';
import ConsistencyNoEnumRule from '@nexus/code-quality/lint/rules/ConsistencyNoEnumRule';
import ConsistencyNoLongLineCommentRule from '@nexus/code-quality/lint/rules/ConsistencyNoLongLineCommentRule';
import ConsistencyNoMultilineArrowFunctionRule from '@nexus/code-quality/lint/rules/ConsistencyNoMultilineArrowFunctionRule';
import ConsistencyNoPropertyAliasRule from '@nexus/code-quality/lint/rules/ConsistencyNoPropertyAliasRule';
import ConsistencyNoScreamingSnakeCaseRule from '@nexus/code-quality/lint/rules/ConsistencyNoScreamingSnakeCaseRule';
import ConsistencyNoShoutingRule from '@nexus/code-quality/lint/rules/ConsistencyNoShoutingRule';
import ConsistencyNoSingleLineJsDocRule from '@nexus/code-quality/lint/rules/ConsistencyNoSingleLineJsDocRule';
import ConsistencyNoStutteringNameRule from '@nexus/code-quality/lint/rules/ConsistencyNoStutteringNameRule';
import ConsistencyNoUtilsFolderRule from '@nexus/code-quality/lint/rules/ConsistencyNoUtilsFolderRule';
import ConsistencyRequireConstantCasingRule from '@nexus/code-quality/lint/rules/ConsistencyRequireConstantCasingRule';
import ConsistencyRequireTypeSuffixRule from '@nexus/code-quality/lint/rules/ConsistencyRequireTypeSuffixRule';
import CorrectnessNoLoadTimeImportMetaPathRule from '@nexus/code-quality/lint/rules/CorrectnessNoLoadTimeImportMetaPathRule';
import ImportNoForbiddenSourceRule from '@nexus/code-quality/lint/rules/ImportNoForbiddenSourceRule';
import ImportRequireModuleAliasRule from '@nexus/code-quality/lint/rules/ImportRequireModuleAliasRule';
import ImportRequireNodeNamespaceRule from '@nexus/code-quality/lint/rules/ImportRequireNodeNamespaceRule';
import importRequirePathAliasRule from '@nexus/code-quality/lint/rules/ImportRequirePathAliasRule';
import localizationNoUntranslatedValueRule from '@nexus/code-quality/lint/rules/LocalizationNoUntranslatedValueRule';
import { LogicalAssignmentOperatorsRule } from '@nexus/code-quality/lint/rules/LogicalAssignmentOperatorsRule';
import { MaxClassesPerFileRule } from '@nexus/code-quality/lint/rules/MaxClassesPerFileRule';
import { NoImplicitCoercionRule } from '@nexus/code-quality/lint/rules/NoImplicitCoercionRule';
import { NoUseBeforeDefineRule } from '@nexus/code-quality/lint/rules/NoUseBeforeDefineRule';
import { RequireAwaitRule } from '@nexus/code-quality/lint/rules/RequireAwaitRule';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint } from '@typescript-eslint/utils';
import type { Rule } from 'eslint';

// Nexus plugin rules map. A rule that wraps one of ESLint's core rules is typed as ESLint types the core rule
const nexusPluginRules: Record<string, TypeScriptEsLint.RuleModule<string, readonly unknown[]> | Rule.RuleModule> = {
    // Boundary
    'boundary-no-internal-import': boundaryNoInternalImportRule,
    'import-require-path-alias': importRequirePathAliasRule,
    'boundary-no-nexus-outside-import': boundaryNoNexusOutsideImportRule,
    'boundary-no-project-import': boundaryNoProjectImportRule,

    // Consistency
    'consistency-no-abbreviated-identifier': ConsistencyNoAbbreviatedIdentifierRule,
    'consistency-no-ambiguous-identifier': ConsistencyNoAmbiguousIdentifierRule,
    'consistency-no-boolean-outcome': ConsistencyNoBooleanOutcomeRule,
    'consistency-no-enum': ConsistencyNoEnumRule,
    'consistency-no-long-line-comment': ConsistencyNoLongLineCommentRule,
    'consistency-no-multiline-arrow-function': ConsistencyNoMultilineArrowFunctionRule,
    // Registered here and enabled by the tier that holds it, Structure's today, as cohere:system-inc/structure does.
    'consistency-no-property-alias': ConsistencyNoPropertyAliasRule,
    'consistency-no-screaming-snake-case': ConsistencyNoScreamingSnakeCaseRule,
    'consistency-no-shouting': ConsistencyNoShoutingRule,
    'consistency-no-single-line-jsdoc': ConsistencyNoSingleLineJsDocRule,
    'consistency-no-stuttering-name': ConsistencyNoStutteringNameRule,
    'consistency-no-utils-folder': ConsistencyNoUtilsFolderRule,
    'consistency-require-constant-casing': ConsistencyRequireConstantCasingRule,
    'consistency-require-type-suffix': ConsistencyRequireTypeSuffixRule,

    // Correctness. Registered here and enabled by Structure's Next section, as cohere:next does.
    'correctness-no-load-time-import-meta-path': CorrectnessNoLoadTimeImportMetaPathRule,

    // Import
    'import-no-forbidden-source': ImportNoForbiddenSourceRule,
    'import-require-module-alias': ImportRequireModuleAliasRule,
    'import-require-node-namespace': ImportRequireNodeNamespaceRule,

    // Localization
    'localization-no-untranslated-value': localizationNoUntranslatedValueRule,

    // Core rules taught a ruling cohere makes, each paired with cohere's core rule by the engine parity check
    'require-await': RequireAwaitRule,
    'max-classes-per-file': MaxClassesPerFileRule,
    'logical-assignment-operators': LogicalAssignmentOperatorsRule,
    'no-use-before-define': NoUseBeforeDefineRule,
    'no-implicit-coercion': NoImplicitCoercionRule,
};

// ESLint JavaScript and TypeScript plugins
export const NexusJavaScriptAndTypeScriptPlugins = {
    nexus: {
        rules: nexusPluginRules,
    },
    '@eslint-community/eslint-comments': EsLintPluginEsLintComments,
};

/*
 * ESLint rules — the standard every Nexus consumer inherits
 *
 * One object, spread whole. Nexus is where the standard lives, so a consumer that vendors this
 * library takes our position on what the compiler should refuse and how code should read, not a
 * menu to shop from. Turning one of these off is choosing something less crystalline.
 *
 * A rule registered in the plugin map above but absent here is inert: the plugin knows the name,
 * but nothing turns it on.
 *
 * Two things a consumer legitimately does to a rule in here. It may scope one off for a directory
 * it does not author, the way generated GraphQL output is exempt from naming rules nobody chose.
 * And it may re-state one with options, because a rule that needs to know a framework's reserved
 * names cannot know them from in here. Both are narrower than opting out.
 *
 * `boundary-no-project-import` is the exception and appears nowhere in this object. It takes the
 * library directory it guards as a required option and each consumer guards a different one, so
 * the consumer configures it directly.
 *
 * Four of the `@typescript-eslint` rules read type information, so a consumer must configure
 * `parserOptions.project` or `projectService`, and must spread this into a TypeScript-only block.
 * A JavaScript file linted with these in scope fails at configuration load, not at a line.
 */
export const NexusJavaScriptAndTypeScriptRules: Record<string, string | unknown[]> = {
    /*
     * Core correctness rules stay on in TypeScript, ruled by Kirk on 2026-08-25. typescript-eslint's
     * `eslint-recommended` turns these off for .ts and .tsx because the type checker reports the same
     * mistakes, and cohere's Nexus tier keeps them at error. Each one names a runtime fault (a const
     * reassigned, `this` before `super()`, a call to a non-function), and the two engines must agree
     * on what runs, so they are on here as they are there (#mnmx9s4).
     */
    'constructor-super': 'error',
    'getter-return': 'error',
    'no-class-assign': 'error',
    'no-const-assign': 'error',
    'no-dupe-class-members': 'error',
    'no-func-assign': 'error',
    'no-import-assign': 'error',
    'no-new-native-nonconstructor': 'error',
    'no-obj-calls': 'error',
    'no-setter-return': 'error',
    'no-this-before-super': 'error',
    'no-unsafe-negation': 'error',
    'no-with': 'error',

    // The formatter strips a byte order mark before printing and puts it back after, so this is the
    // only gate against one
    'unicode-bom': 'error',

    // Nexus stays self-contained: nothing reaches into its internals, and it reaches into nothing
    'nexus/boundary-no-internal-import': 'error',
    'nexus/boundary-no-nexus-outside-import': 'error',

    // An untranslated string is a defect in any consumer that ships to a reader
    'nexus/localization-no-untranslated-value': 'error',

    // With `noUncheckedIndexedAccess` on, an indexed read is `T | undefined`, and the assertion is
    // how that gets discarded. It never fails, which is the problem: it sits there being wrong at a
    // rate nobody measures while the next reader assumes somebody checked
    '@typescript-eslint/no-non-null-assertion': 'error',

    // `any` is not a type, it is a request to stop checking. Rest arguments are exempt because a
    // wrapper that forwards an unknown signature does not know its own parameters
    '@typescript-eslint/no-explicit-any': 'error',

    // An un-awaited promise swallows its own rejection, so the failure reaches no catch and no log
    '@typescript-eslint/no-floating-promises': 'error',

    // An async function passed where a void callback is expected returns a promise nothing awaits,
    // which is the same silence as a floating promise arriving through a different door
    '@typescript-eslint/no-misused-promises': 'error',

    // Awaiting a non-promise is a no-op that reads as a wait, so a refactor that makes a function
    // synchronous leaves call sites that still look correct and no longer are
    '@typescript-eslint/await-thenable': 'error',

    // A switch over a union that gains a member goes on compiling, and the new case falls through
    // to whatever the default happens to be
    '@typescript-eslint/switch-exhaustiveness-check': 'error',

    // An object that never defined how it reads as text prints "[object Object]" wherever it is stringified or
    // interpolated, so the log line or message it lands in silently loses the value. `never` is allowed in a
    // template because an exhaustiveness error message interpolates the value no case could reach
    '@typescript-eslint/no-base-to-string': 'error',
    '@typescript-eslint/restrict-template-expressions': ['error', { allowNever: true }],

    /*
     * Code that says less than it appears to. A union naming the same member twice, a destructured name renamed
     * to itself, and a default that can never apply because the type already rules out undefined all add a
     * reading with nothing behind it, and so does a void on anything but a call, which discards nothing. A sort with
     * no comparer sorts numbers as strings, so [10, 9] stays put
     */
    '@typescript-eslint/no-duplicate-type-constituents': 'error',
    'no-useless-rename': 'error',
    '@typescript-eslint/no-useless-default-assignment': 'error',
    '@typescript-eslint/no-meaningless-void-operator': 'error',
    '@typescript-eslint/require-array-sort-compare': 'error',

    // A local that only renames a property cuts the value from the object it came from, so a reader scrolls up to
    // learn its origin. Reach for the property instead; a local is for what the function makes (Reach Over Alias)
    'nexus/consistency-no-property-alias': 'error',

    // Dead bindings are the residue of a refactor nobody finished. A consumer that installs
    // `eslint-plugin-unused-imports` replaces this with that plugin's pair, which reports the same
    // set and autofixes the import half. A name destructured beside a `...rest` is used by being named,
    // since naming it is what keeps it out of the rest
    '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],

    // An empty block is either a mistake or a decision, and only the second deserves to survive.
    // Catches are exempt because swallowing on purpose is a real choice
    // An empty catch is a decision, so it says why in a comment; no allowance for silent ones
    'no-empty': 'error',

    // The type-only form erases at build time and states intent, so a later value-position use
    // fails at the import line rather than at the call site. Auto-fixable
    '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
    ],

    // A name should say what it holds, in the casing that says where it came from
    'nexus/consistency-no-abbreviated-identifier': 'error',
    'nexus/consistency-no-ambiguous-identifier': 'error',
    'nexus/consistency-no-stuttering-name': 'error',
    'nexus/consistency-require-constant-casing': 'error',
    'nexus/consistency-require-type-suffix': 'error',
    'nexus/consistency-no-screaming-snake-case': 'error',

    // A function named for a question should answer it, and a union beats an enum we cannot narrow
    'nexus/consistency-no-boolean-outcome': 'error',
    'nexus/consistency-no-enum': 'error',

    // Prose has a register: no shouting, no walls of slashes, no one-line JSDoc
    'nexus/consistency-no-shouting': 'error',
    'nexus/consistency-no-long-line-comment': 'error',
    'nexus/consistency-no-single-line-jsdoc': 'error',

    // A folder named for nothing collects everything, and a multiline arrow hides where a
    // function starts
    'nexus/consistency-no-utils-folder': 'error',
    'nexus/consistency-no-multiline-arrow-function': 'error',

    // One symbol, one home, one import path
    'nexus/import-no-forbidden-source': 'error',
    'nexus/import-require-module-alias': 'error',
    'nexus/import-require-node-namespace': 'error',

    // Correctness: constructs whose result is silently discarded or never reachable
    'array-callback-return': 'error',
    /*
     * Off, because it cannot see types. It flags exhaustive switches whose end the checker proves
     * unreachable, and effects typed `void | Destructor`. TypeScript's noImplicitReturns catches the
     * real fall-off-the-end bug, and a type-aware rule being built in Cohere enforces `return;` only
     * in void functions and `return undefined;` everywhere else.
     */
    'consistent-return': 'off',
    'no-constructor-return': 'error',
    'no-promise-executor-return': 'error',
    'no-unreachable-loop': 'error',
    'no-unmodified-loop-condition': 'error',
    'accessor-pairs': 'error',
    'grouped-accessor-pairs': 'error',
    '@typescript-eslint/related-getter-setter-pairs': 'error',
    '@typescript-eslint/no-confusing-void-expression': 'error',
    '@typescript-eslint/strict-void-return': 'error',

    // Async: an await that does nothing, and a promise nobody waits for
    /*
     * Off, because nexus/require-await runs it in its place: the core rule with cohere's contract exemption,
     * which leaves an async function alone where the position it is written into declares a type that
     * demands a promise (see RequireAwaitRule.ts). The parity check pairs nexus/require-await with cohere's
     * require-await, and fails if this one is turned back on.
     */
    'require-await': 'off',
    'nexus/require-await': 'error',
    /*
     * Off, because it cannot tell a loop that must be sequential from one that need not be. On ahra
     * roughly three in four of its findings were pagination, retries, polling, or ordered output, and
     * a rule that is wrong that often teaches everyone to suppress it unread. Cohere replaces it with
     * a rule that fires only where the iterations are provably independent.
     */
    'no-await-in-loop': 'off',
    /*
     * Off, because it flags any write after an await to something read before it. On ahra none of its 39
     * findings was a read-modify-write, so none could lose an update. Cohere replaces it with a rule that
     * fires only when the written value is computed from that same location read before the suspension.
     */
    'require-atomic-updates': 'off',
    '@typescript-eslint/return-await': 'error',
    '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',

    // Errors carry a stack and a type; a thrown literal carries neither
    'no-throw-literal': 'error',
    '@typescript-eslint/only-throw-error': 'error',
    // Off: @typescript-eslint/prefer-promise-reject-errors is the type-aware version of the same rule
    'prefer-promise-reject-errors': 'off',
    '@typescript-eslint/prefer-promise-reject-errors': 'error',

    // `any` reaching a call, a member, or a return is the type system going quiet
    '@typescript-eslint/no-unsafe-argument': 'error',
    '@typescript-eslint/no-unsafe-assignment': 'error',
    '@typescript-eslint/no-unsafe-call': 'error',
    '@typescript-eslint/no-unsafe-member-access': 'error',
    '@typescript-eslint/no-unsafe-return': 'error',
    '@typescript-eslint/restrict-plus-operands': 'error',

    // Operations the type system can prove are being applied to the wrong shape. `delete` on an
    // array leaves a hole rather than shortening it, so length stops matching contents; `for...in`
    // over an array walks string keys and inherited properties instead of elements; unary minus on
    // a non-number produces `NaN` silently
    '@typescript-eslint/no-array-delete': 'error',
    '@typescript-eslint/no-for-in-array': 'error',
    '@typescript-eslint/no-unsafe-unary-minus': 'error',
    // An enum compared with a raw string or number bypasses the enum's own type, so a renamed member
    // or a changed value stops matching without a type error
    '@typescript-eslint/no-unsafe-enum-comparison': 'error',

    // A parameter property already assigns the field, so assigning it again in the constructor body
    // is either a no-op or a sign the author expected different semantics
    '@typescript-eslint/no-unnecessary-parameter-property-assignment': 'error',

    // An `export {}` exists to force a file to be a module, which a file with any other export
    // already is. Left behind, it reads as though something was meant to be exported here
    '@typescript-eslint/no-useless-empty-export': 'error',

    // A binding should mean one thing in one place
    '@typescript-eslint/no-shadow': 'error',
    '@typescript-eslint/no-redeclare': 'error',
    '@typescript-eslint/no-dupe-class-members': 'error',
    /*
     * Off, because nexus/no-use-before-define runs it in its place: the core rule with cohere's ruling that a
     * forward reference in a cycle no ordering can remove, which cannot run before its target exists, is not
     * reported (see NoUseBeforeDefineRule.ts). The parity check pairs nexus/no-use-before-define with
     * cohere's no-use-before-define, and fails if this one is turned back on.
     */
    'no-use-before-define': 'off',
    'nexus/no-use-before-define': 'error',
    // A binding read before its first assignment, like a timer that a finish() closure declared above
    // it clears, cannot become const without a use before its definition, so prefer-const at its
    // default would forbid every spelling of two values that reference each other
    'prefer-const': ['error', { ignoreReadBeforeAssign: true }],
    'block-scoped-var': 'error',
    'vars-on-top': 'error',
    // Off: moduleDetection force makes every file a module, so there is no global scope left to leak into
    'no-implicit-globals': 'off',
    'no-label-var': 'error',
    'no-multi-assign': 'error',
    'no-param-reassign': 'error',
    'consistent-this': 'error',
    // Off: TypeScript's definite-assignment analysis already refuses a read before assignment. With no
    // mode the rule checks nothing, and set to always it forces `= undefined` placeholders onto every
    // try/catch-with-early-return and paired branch assignment, which blinds that analysis
    '@typescript-eslint/init-declarations': 'off',
    'no-undef-init': 'error',

    // Evaluating a string as code, or a URL as a script, is the same mistake twice. The
    // `@typescript-eslint` variant of the implied-eval rule replaces the base one: it reads types,
    // so it catches an alias whose value is `setTimeout` where the base rule only sees the name
    '@typescript-eslint/no-implied-eval': 'error',
    'no-eval': 'error',
    'no-new-func': 'error',
    'no-script-url': 'error',
    'no-alert': 'error',
    'no-proto': 'error',
    'no-extend-native': 'error',
    /*
     * `Buffer` is Node's global and does not exist on Workers, where Nexus also runs, and
     * @cloudflare/workers-types declares it `any`, so every call through it goes unchecked. The
     * web-standard byte helpers in encoding/ByteEncoding cover what it was used for.
     *
     * The rest is the confusing-browser-globals list (confusing-browser-globals 1.0.11, the list
     * create-react-app ships): names like `status`, `name`, `event` and `history` that the
     * browser declares on `window`, so a bare one that was meant to be a local or a property quietly
     * reads the window instead of failing. `${status.toLowerCase()}` in WisdomGateItems.ts rendered
     * `window.status`, which is always empty (#war4qsy). A deliberate read names the window:
     * `window.history`, `globalThis.self`
     */
    'no-restricted-globals': [
        'error',
        {
            name: 'Buffer',
            message:
                '`Buffer` is the Node global, and it does not exist on Cloudflare Workers, which is why @cloudflare/workers-types declares it `any`: nothing read through it is checked. Use the byte helpers in @nexus/source/encoding/ByteEncoding instead: utf8ToBytes / bytesToUtf8, base64ToBytes / bytesToBase64, base64UrlToBytes / bytesToBase64Url, hexToBytes / bytesToHex, concatenateBytes, utf8ByteLength, byteView, and `new Uint8Array(length)` for Buffer.alloc. A Buffer a Node API hands back (readFileSync, cipher.update) is already typed; keep using it as the Uint8Array it is..',
        },
        'addEventListener',
        'blur',
        'close',
        'closed',
        'confirm',
        'defaultStatus',
        'defaultstatus',
        'event',
        'external',
        'find',
        'focus',
        'frameElement',
        'frames',
        'history',
        'innerHeight',
        'innerWidth',
        'length',
        'location',
        'locationbar',
        'menubar',
        'moveBy',
        'moveTo',
        'name',
        'onblur',
        'onerror',
        'onfocus',
        'onload',
        'onresize',
        'onunload',
        'open',
        'opener',
        'opera',
        'outerHeight',
        'outerWidth',
        'pageXOffset',
        'pageYOffset',
        'parent',
        'print',
        'removeEventListener',
        'resizeBy',
        'resizeTo',
        'screen',
        'screenLeft',
        'screenTop',
        'screenX',
        'screenY',
        'scroll',
        'scrollbars',
        'scrollBy',
        'scrollTo',
        'scrollX',
        'scrollY',
        'self',
        'status',
        'statusbar',
        'stop',
        'toolbar',
        'top',
    ],
    // Off until there is a type to ban: with no ban list the rule checks nothing
    '@typescript-eslint/no-restricted-types': 'off',

    // Removed from the language in strict mode, kept alive by old tutorials. `arguments.callee`
    // and `arguments.caller` defeat inlining and leak the call stack; the `__iterator__` protocol
    // predates `Symbol.iterator` and does nothing on a modern runtime
    'no-caller': 'error',
    'no-iterator': 'error',
    // Every module is already strict, so a 'use strict' directive in one is noise a reader has to rule out
    strict: 'error',

    /*
     * Comparisons that read as one thing and evaluate as another. `==` runs coercion nobody wrote
     * down, so `0 == '0'` is true and `null == undefined` is true while `null == 0` is not, and the
     * exceptions are why the loose form is banned outright rather than case by case; no `== null`
     * comparison exists in the tree today, so the strict default costs nothing to adopt.
     * `parseInt` without a radix is the same class: the default is inferred from the string, so a
     * leading zero or `0x` silently changes the base. Yoda order is the readability half of the
     * same family, ordering a comparison the way it would be spoken rather than reversed
     */
    eqeqeq: 'error',
    radix: 'error',
    yoda: 'error',

    // The shorter spelling the language already provides
    'operator-assignment': 'error',
    /*
     * `if(!x) x = y` is `x ||= y` too. Off, because nexus/logical-assignment-operators runs it in its place:
     * the core rule, silent inside a function React Compiler compiles, which refuses the shorthand and would
     * leave the whole component uncompiled (see LogicalAssignmentOperatorsRule.ts). The parity check pairs
     * it with cohere's logical-assignment-operators, and fails if this one is turned back on.
     */
    'logical-assignment-operators': 'off',
    'nexus/logical-assignment-operators': ['error', 'always', { enforceForIfStatements: true }],
    'prefer-exponentiation-operator': 'error',
    'prefer-numeric-literals': 'error',
    'prefer-object-spread': 'error',
    'prefer-object-has-own': 'error',
    'prefer-regex-literals': 'error',
    // A template says the string's shape in one place; `+` across literals and values makes the reader assemble it
    'prefer-template': 'error',
    // `{ value }` for `{ value: value }`. Properties only: methods keep the house's explicit `name: function() {}`
    'object-shorthand': ['error', 'properties'],
    /*
     * `record.key` where `record['key']` says the same. The typed rule runs in place of the core one, so a protected
     * member reached through brackets, which TypeScript allows from a subclass or a test, is not reported.
     */
    'dot-notation': 'off',
    '@typescript-eslint/dot-notation': ['error', { allowProtectedClassPropertyAccess: true }],
    '@typescript-eslint/prefer-find': 'error',
    '@typescript-eslint/prefer-includes': 'error',
    '@typescript-eslint/prefer-for-of': 'error',
    '@typescript-eslint/prefer-nullish-coalescing': 'error',
    '@typescript-eslint/prefer-reduce-type-parameter': 'error',
    '@typescript-eslint/prefer-return-this-type': 'error',
    '@typescript-eslint/prefer-function-type': 'error',
    // A type the initializer already states, said twice; and String#match where RegExp#exec says what it does
    '@typescript-eslint/no-inferrable-types': 'error',
    '@typescript-eslint/prefer-regexp-exec': 'error',
    // One declaration per statement, so each binding reads, moves and deletes on its own line
    'one-var': ['error', 'never'],
    'no-unneeded-ternary': 'error',
    'no-useless-concat': 'error',
    '@typescript-eslint/no-unnecessary-template-expression': 'error',
    'no-template-curly-in-string': 'error',

    // Code that is already dead, or was never doing anything
    'no-empty-function': 'error',
    'no-useless-call': 'error',
    'no-useless-return': 'error',
    'no-useless-constructor': 'error',
    'no-useless-computed-key': 'error',
    'no-lone-blocks': 'error',
    'no-extra-bind': 'error',
    'no-extra-label': 'error',
    'no-labels': 'error',
    // The base rule from eslint:recommended only sees #private names; the typed extension supersedes it
    'no-unused-private-class-members': 'off',
    '@typescript-eslint/no-unused-private-class-members': 'error',
    '@typescript-eslint/no-unnecessary-qualifier': 'error',
    '@typescript-eslint/no-unnecessary-type-parameters': 'error',
    '@typescript-eslint/no-redundant-type-constituents': 'error',
    '@typescript-eslint/no-extraneous-class': 'error',
    '@typescript-eslint/ban-tslint-comment': 'error',

    // Shapes stated once, the same way each time
    '@typescript-eslint/array-type': 'error',
    '@typescript-eslint/consistent-indexed-object-style': 'error',
    '@typescript-eslint/consistent-generic-constructors': 'error',
    '@typescript-eslint/consistent-type-assertions': 'error',
    '@typescript-eslint/consistent-type-exports': 'error',
    '@typescript-eslint/method-signature-style': 'error',
    '@typescript-eslint/adjacent-overload-signatures': 'error',
    '@typescript-eslint/unified-signatures': 'error',
    '@typescript-eslint/class-literal-property-style': 'error',
    '@typescript-eslint/no-import-type-side-effects': 'error',

    // A comparison that cannot fail, or an assertion arguing with itself
    'no-self-compare': 'error',
    /*
     * Off, because eqeqeq already forbids every `==`, `== null` included, so this rule only reported
     * the same line a second time. A missing value is written as what its type allows: `=== null`,
     * `=== undefined`, or both.
     */
    'no-eq-null': 'off',
    '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'error',
    '@typescript-eslint/no-confusing-non-null-assertion': 'error',
    '@typescript-eslint/no-non-null-asserted-nullish-coalescing': 'error',
    // Off: its fix writes `x!`, which no-non-null-assertion forbids; the two rules contradicted each other
    '@typescript-eslint/non-nullable-type-assertion-style': 'off',
    /*
     * Off, because nexus/no-implicit-coercion runs it in its place: the core rule with cohere's ruling that a
     * value the checker proves already has the target type is not coerced, so `1 * zoom` with `zoom: number`
     * is not reported (see NoImplicitCoercionRule.ts). The parity check pairs nexus/no-implicit-coercion with
     * cohere's no-implicit-coercion, and fails if this one is turned back on.
     */
    'no-implicit-coercion': 'off',
    'nexus/no-implicit-coercion': 'error',

    /*
     * Enums we cannot narrow. The two enum-shape rules are off because consistency-no-enum bans enums,
     * so they could only ever fire inside fixtures of a banned construct. no-dynamic-delete is off
     * because it is taste wearing a correctness badge: TypeScript already owns the real hazard.
     */
    '@typescript-eslint/prefer-enum-initializers': 'off',
    '@typescript-eslint/prefer-literal-enum-member': 'off',
    '@typescript-eslint/no-mixed-enums': 'error',
    '@typescript-eslint/no-dynamic-delete': 'off',
    '@typescript-eslint/no-misused-spread': 'error',

    // Control flow that reads as one shape and runs as another
    'no-else-return': 'error',
    'no-lonely-if': 'error',
    'default-case-last': 'error',
    /*
     * Off, as in cohere, where `nexus/consistency-no-for-in` replaces it by banning `for...in` outright,
     * guarded or not. ESLint has no implementation of that rule, so it is stated as cohere-only below,
     * rather than this tier running a weaker check cohere does not (#mnmx9s4). Base ruled the same.
     */
    'guard-for-in': 'off',
    'no-inner-declarations': 'error',
    // Off, as in cohere: it can't tell a closure run inside the iteration from one run after it, or a flag shared on
    // purpose from a stale capture. Of 15 findings across ahra and api, none was a defect, and no-var removes the var form
    'no-loop-func': 'off',
    'no-sequences': 'error',
    'no-return-assign': 'error',
    'no-unexpected-multiline': 'error',
    'no-multi-str': 'error',
    'no-octal-escape': 'error',
    'no-div-regex': 'error',
    'arrow-body-style': 'error',
    'no-new': 'error',
    'no-new-wrappers': 'error',
    'no-object-constructor': 'error',
    '@typescript-eslint/no-invalid-this': 'error',
    '@typescript-eslint/default-param-last': 'error',
    'default-param-last': 'error',
    'symbol-description': 'error',

    // Ceilings, so a file or a callback chain stays readable
    /*
     * Off, because nexus/max-classes-per-file runs it in its place: the core rule with cohere's ruling that a
     * class declared inside a function, a test's fixture, is not a design unit and does not count (see
     * MaxClassesPerFileRule.ts). A class expression is a value, not a design unit, so it does not count
     * either (Kirk, 2026-10-02), through the core rule's own option. The parity check pairs
     * nexus/max-classes-per-file with cohere's max-classes-per-file, and fails if this one is turned back on.
     */
    'max-classes-per-file': 'off',
    'nexus/max-classes-per-file': ['error', { ignoreExpressions: true }],
    'max-nested-callbacks': 'error',
    // No file over 2,000 lines, counted as raw lines in TypeScript and Swift alike (#50tpzjq). Generated
    // output is exempt, by NexusGeneratedFileConfiguration below
    'max-lines': ['error', { max: 2000 }],
    // decoration lets a JSDoc-style `* TODO:` count too, so no warning comment hides behind a leading star
    'no-warning-comments': ['error', { decoration: ['*'] }],

    // Every suppression says why, after ` -- `, so the next reader can tell a decision from a shortcut.
    // cohere's typescript set enables the same rule and also reads its own `cohere-disable` spellings
    '@eslint-community/eslint-comments/require-description': 'error',
};

/*
 * Generated output, named `*.generated.*` beside its generator. It is held to every rule like
 * hand-written code (#c076xbg) except max-lines: a generator's output is as long as the schema it
 * prints, so its length measures the schema rather than a seam anyone chose. cohere's Nexus tier
 * carries the same override, so the engines agree on a generated file. A consumer places this block
 * after the one that spreads the rules above, so the later block wins.
 */
export const NexusGeneratedFileConfiguration = {
    files: ['**/*.generated.*'],
    rules: {
        'max-lines': 'off',
    },
};

/*
 * Where cohere and ESLint differ on purpose in this tier, each rule with why.
 *
 * The engine parity check (`s l <file> --print-config --linter both`) compares what each engine runs on
 * a file and fails on any difference not stated here, and on any reason here no difference needs. Only
 * a rule one engine cannot run belongs here: every other difference is settled by deciding which side
 * is right, so the two engines agree (#mnmx9s4).
 */
const cohereOnlyReason = "cohere's own rule, with no ESLint implementation to enable";

/*
 * ESLint's core rules for JavaScript only. typescript-eslint turns them off for TypeScript because the
 * compiler reports the same mistakes, and cohere doesn't implement them because its type checker
 * answers them on JavaScript too: every JavaScript file we own carries `// @ts-check`, and unreachable
 * code is a compile error. So the engines differ on these on a JavaScript file and agree on a
 * TypeScript one, and the reason is scoped to match (#na0hgjz).
 */
const javaScriptFiles = ['**/*.{js,mjs,cjs,jsx}'];
function answeredByTheTypeChecker(code: string): LintEngineDifferenceReasonType {
    return {
        files: javaScriptFiles,
        reason: `cohere's type checker reports this on JavaScript under // @ts-check (${code}), so cohere has no rule for it`,
    };
}

export const NexusLintEngineDifferenceReasons: Record<string, LintEngineDifferenceReasonType> = {
    'no-undef': answeredByTheTypeChecker('TS2304'),
    'no-dupe-keys': answeredByTheTypeChecker('TS1117'),
    'no-dupe-args': answeredByTheTypeChecker('TS2300'),
    'no-redeclare': {
        files: javaScriptFiles,
        reason: "cohere's type checker reports a redeclared let, const or function under // @ts-check (TS2451, TS2300), and no-var forbids the var that TypeScript allows twice",
    },
    'no-unreachable': answeredByTheTypeChecker('TS7027'),
    'nexus/concurrency-no-check-then-write': cohereOnlyReason,
    'nexus/concurrency-no-lost-update': cohereOnlyReason,
    'nexus/consistency-no-iso-string-date-cut': cohereOnlyReason,
    'nexus/correctness-no-callback-in-parse-try': cohereOnlyReason,
    'nexus/correctness-no-caller-data-mutation': cohereOnlyReason,
    'nexus/correctness-no-collection-misuse': cohereOnlyReason,
    'nexus/correctness-no-discarded-outcome': cohereOnlyReason,
    'nexus/correctness-no-discarded-pure-result': cohereOnlyReason,
    'nexus/correctness-no-global-listener-target-assertion': cohereOnlyReason,
    'nexus/correctness-no-identical-branches': cohereOnlyReason,
    'nexus/correctness-no-import-cycle-load-time-read': cohereOnlyReason,
    /*
     * TypeScript's noImplicitReturns (TS7030), answered by asking the checker which function ends are
     * reachable. ESLint has no way to ask, and a project that wants it there turns the flag on, which is
     * also what makes cohere's rule stand down.
     */
    'nexus/correctness-no-implicit-return': cohereOnlyReason,
    'nexus/correctness-no-leaked-number-render': cohereOnlyReason,
    'nexus/correctness-no-mock-on-module-namespace': cohereOnlyReason,
    'nexus/correctness-no-nullish-stripping-assertion': cohereOnlyReason,
    'nexus/correctness-no-test-on-global-regex': cohereOnlyReason,
    'nexus/correctness-no-uncleared-race-timeout': cohereOnlyReason,
    'nexus/correctness-require-blocking-standard-streams': cohereOnlyReason,
    'nexus/correctness-require-child-process-error-listener': cohereOnlyReason,
    'nexus/correctness-require-response-status-check': cohereOnlyReason,
    'nexus/security-no-interpolated-shell-command': cohereOnlyReason,
    'nexus/security-no-interpolated-sql-string': cohereOnlyReason,
    'nexus/consistency-no-for-in': cohereOnlyReason,
    'nexus/consistency-no-hand-rolled-delay': cohereOnlyReason,
    'nexus/consistency-no-return-void': cohereOnlyReason,
    'nexus/consistency-require-matching-return-type': cohereOnlyReason,
    'nexus/performance-no-independent-await-in-loop': cohereOnlyReason,
};
