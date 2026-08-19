// Dependencies - Types
import type { TSESLint as TypeScriptEsLint } from '@typescript-eslint/utils';

// Dependencies - Local Components
import boundaryNoInternalImportRule from '@nexus/code-quality/lint/rules/BoundaryNoInternalImportRule';
import importRequirePathAliasRule from '@nexus/code-quality/lint/rules/ImportRequirePathAliasRule';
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
import localizationNoUntranslatedValueRule from '@nexus/code-quality/lint/rules/LocalizationNoUntranslatedValueRule';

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
 * ESLint JavaScript and TypeScript rules — the default floor
 *
 * What every consumer of Nexus gets without asking. A rule registered above but absent from both
 * this object and the opt-in menu below is inert: the plugin knows the name, but nothing turns it
 * on.
 *
 * The floor is deliberately small, and the bar for adding to it is high: a rule belongs here only
 * if a consumer would be wrong to turn it off. The two boundary rules qualify because they are what
 * keeps Nexus self-contained — a consumer that disabled them could reach into Nexus internals or
 * let Nexus reach back out into project code, which breaks the vendoring premise for everyone
 * downstream, not just for that consumer. `localization-no-untranslated-value` qualifies because an
 * untranslated string is a defect in any consumer that ships to a reader, which is also why it sits
 * at `error` alongside them: a defect held at `warn` is one nobody has to answer, and the rule
 * already takes a line-level disable for the cases where a value is deliberately the same in every
 * locale.
 *
 * Everything else is a house style call, and house style is the consumer's to make. Those live in
 * `NexusOptionalJavaScriptAndTypeScriptRules` and are opted into by name.
 *
 * `boundary-no-project-import` appears in neither object. It takes the library directory it guards
 * as a required option and each consumer guards a different one, so the consumer configures it
 * directly rather than spreading it.
 */
export const NexusJavaScriptAndTypeScriptRules: Record<string, string> = {
    'nexus/boundary-no-internal-import': 'error',
    'nexus/boundary-no-nexus-outside-import': 'error',
    'nexus/localization-no-untranslated-value': 'error',
};

/*
 * ESLint JavaScript and TypeScript rules — the opt-in menu
 *
 * Registered and available, off unless a consumer names them. These encode a house style rather
 * than a correctness boundary, so Nexus offers them and lets each consumer decide.
 *
 * Spread this whole object to take the menu as-is, or pick individual keys to take some of it.
 * Structure and Base both take all of it, at error, in their own configuration factories.
 *
 * The severities here are the recommended ones, not the enforced ones — a consumer that spreads
 * this object and then re-states a key at a different severity wins, because the later key in an
 * ESLint rules object overrides the earlier one.
 */
export const NexusOptionalJavaScriptAndTypeScriptRules: Record<string, string> = {
    'nexus/consistency-no-abbreviated-identifier': 'error',
    'nexus/consistency-no-ambiguous-identifier': 'error',
    'nexus/consistency-no-boolean-outcome': 'error',
    'nexus/consistency-no-enum': 'error',
    'nexus/consistency-no-long-line-comment': 'error',
    'nexus/consistency-no-multiline-arrow-function': 'error',
    'nexus/consistency-no-screaming-snake-case': 'error',
    'nexus/consistency-no-shouting': 'error',
    'nexus/consistency-no-single-line-jsdoc': 'error',
    'nexus/consistency-no-stuttering-name': 'error',
    'nexus/consistency-no-utils-folder': 'error',
    'nexus/consistency-require-constant-casing': 'error',
    'nexus/consistency-require-type-suffix': 'error',
    'nexus/import-no-forbidden-source': 'error',
    'nexus/import-require-module-alias': 'error',
    'nexus/import-require-node-namespace': 'error',
};
