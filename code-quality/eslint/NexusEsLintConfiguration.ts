// Dependencies - Types
import type { TSESLint as TypeScriptEsLint } from '@typescript-eslint/utils';

// Dependencies - Local Components
import BoundaryNoInternalImportRule from './rules/BoundaryNoInternalImportRule.ts';
import BoundaryNoNexusOutsideImportRule from './rules/BoundaryNoNexusOutsideImportRule.ts';
import BoundaryNoProjectImportRule from './rules/BoundaryNoProjectImportRule.ts';
import ConsistencyNoBooleanOutcomeRule from './rules/ConsistencyNoBooleanOutcomeRule.ts';
import ConsistencyNoLongLineCommentRule from './rules/ConsistencyNoLongLineCommentRule.ts';
import LocalizationNoUntranslatedValueRule from './rules/LocalizationNoUntranslatedValueRule.ts';

// Nexus plugin rules map
const nexusPluginRules: Record<string, TypeScriptEsLint.RuleModule<string, readonly unknown[]>> = {
    'boundary-no-internal-import': BoundaryNoInternalImportRule,
    'boundary-no-nexus-outside-import': BoundaryNoNexusOutsideImportRule,
    'boundary-no-project-import': BoundaryNoProjectImportRule,
    'consistency-no-boolean-outcome': ConsistencyNoBooleanOutcomeRule,
    'consistency-no-long-line-comment': ConsistencyNoLongLineCommentRule,
    'localization-no-untranslated-value': LocalizationNoUntranslatedValueRule,
};

// ESLint JavaScript and TypeScript plugins
export const nexusJavaScriptAndTypeScriptPlugins = {
    nexus: {
        rules: nexusPluginRules,
    },
};

/*
 * ESLint JavaScript and TypeScript rules
 *
 * A rule registered above but absent here is inert: the plugin knows the name, but nothing turns it
 * on. Only `boundary-no-project-import` is deliberately left out, because it takes the library
 * directory it guards as a required option and each consumer guards a different one.
 */
export const nexusJavaScriptAndTypeScriptRules: Record<string, string> = {
    'nexus/boundary-no-internal-import': 'error',
    'nexus/boundary-no-nexus-outside-import': 'error',
    'nexus/consistency-no-boolean-outcome': 'error',
    'nexus/consistency-no-long-line-comment': 'error',
    'nexus/localization-no-untranslated-value': 'warn',
};
