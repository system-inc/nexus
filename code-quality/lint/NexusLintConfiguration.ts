// Dependencies - Nexus
import boundaryNoInternalImportRule from '@nexus/code-quality/lint/rules/BoundaryNoInternalImportRule';
import boundaryNoNexusOutsideImportRule from '@nexus/code-quality/lint/rules/BoundaryNoNexusOutsideImportRule';
import boundaryNoProjectImportRule from '@nexus/code-quality/lint/rules/BoundaryNoProjectImportRule';
import ConsistencyNoAbbreviatedIdentifierRule from '@nexus/code-quality/lint/rules/ConsistencyNoAbbreviatedIdentifierRule';
import ConsistencyNoAmbiguousIdentifierRule from '@nexus/code-quality/lint/rules/ConsistencyNoAmbiguousIdentifierRule';
import ConsistencyNoBooleanOutcomeRule from '@nexus/code-quality/lint/rules/ConsistencyNoBooleanOutcomeRule';
import ConsistencyNoEnumRule from '@nexus/code-quality/lint/rules/ConsistencyNoEnumRule';
import ConsistencyNoLongLineCommentRule from '@nexus/code-quality/lint/rules/ConsistencyNoLongLineCommentRule';
import ConsistencyNoMultilineArrowFunctionRule from '@nexus/code-quality/lint/rules/ConsistencyNoMultilineArrowFunctionRule';
import ConsistencyNoScreamingSnakeCaseRule from '@nexus/code-quality/lint/rules/ConsistencyNoScreamingSnakeCaseRule';
import ConsistencyNoShoutingRule from '@nexus/code-quality/lint/rules/ConsistencyNoShoutingRule';
import ConsistencyNoSingleLineJsDocRule from '@nexus/code-quality/lint/rules/ConsistencyNoSingleLineJsDocRule';
import ConsistencyNoStutteringNameRule from '@nexus/code-quality/lint/rules/ConsistencyNoStutteringNameRule';
import ConsistencyNoUtilsFolderRule from '@nexus/code-quality/lint/rules/ConsistencyNoUtilsFolderRule';
import ConsistencyRequireConstantCasingRule from '@nexus/code-quality/lint/rules/ConsistencyRequireConstantCasingRule';
import ConsistencyRequireTypeSuffixRule from '@nexus/code-quality/lint/rules/ConsistencyRequireTypeSuffixRule';
import ImportNoForbiddenSourceRule from '@nexus/code-quality/lint/rules/ImportNoForbiddenSourceRule';
import ImportRequireModuleAliasRule from '@nexus/code-quality/lint/rules/ImportRequireModuleAliasRule';
import ImportRequireNodeNamespaceRule from '@nexus/code-quality/lint/rules/ImportRequireNodeNamespaceRule';
import importRequirePathAliasRule from '@nexus/code-quality/lint/rules/ImportRequirePathAliasRule';
import localizationNoUntranslatedValueRule from '@nexus/code-quality/lint/rules/LocalizationNoUntranslatedValueRule';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint } from '@typescript-eslint/utils';

// Nexus plugin rules map
const nexusPluginRules: Record<string, TypeScriptEsLint.RuleModule<string, readonly unknown[]>> = {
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
    'consistency-no-screaming-snake-case': ConsistencyNoScreamingSnakeCaseRule,
    'consistency-no-shouting': ConsistencyNoShoutingRule,
    'consistency-no-single-line-jsdoc': ConsistencyNoSingleLineJsDocRule,
    'consistency-no-stuttering-name': ConsistencyNoStutteringNameRule,
    'consistency-no-utils-folder': ConsistencyNoUtilsFolderRule,
    'consistency-require-constant-casing': ConsistencyRequireConstantCasingRule,
    'consistency-require-type-suffix': ConsistencyRequireTypeSuffixRule,

    // Import
    'import-no-forbidden-source': ImportNoForbiddenSourceRule,
    'import-require-module-alias': ImportRequireModuleAliasRule,
    'import-require-node-namespace': ImportRequireNodeNamespaceRule,

    // Localization
    'localization-no-untranslated-value': localizationNoUntranslatedValueRule,
};

// ESLint JavaScript and TypeScript plugins
export const NexusJavaScriptAndTypeScriptPlugins = {
    nexus: {
        rules: nexusPluginRules,
    },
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
    '@typescript-eslint/no-explicit-any': ['error', { ignoreRestArgs: true }],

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

    // Dead bindings are the residue of a refactor nobody finished. A consumer that installs
    // `eslint-plugin-unused-imports` replaces this with that plugin's pair, which reports the same
    // set and autofixes the import half
    '@typescript-eslint/no-unused-vars': 'error',

    // An empty block is either a mistake or a decision, and only the second deserves to survive.
    // Catches are exempt because swallowing on purpose is a real choice
    'no-empty': ['error', { allowEmptyCatch: true }],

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
};
