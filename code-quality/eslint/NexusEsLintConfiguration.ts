// Dependencies - Local Components

// Dependencies - Types
import type { TSESLint as TsEsLintType } from '@typescript-eslint/utils';

import BoundaryNoInternalImportRule from './rules/BoundaryNoInternalImportRule.ts';
import BoundaryNoNexusOutsideImportRule from './rules/BoundaryNoNexusOutsideImportRule.ts';
import BoundaryNoProjectImportRule from './rules/BoundaryNoProjectImportRule.ts';
import LocalizationNoUntranslatedValueRule from './rules/LocalizationNoUntranslatedValueRule.ts';

// Nexus plugin rules map
const nexusPluginRules: Record<
    string,
    TsEsLintType.RuleModule<string, readonly unknown[]>
> = {
    'boundary-no-internal-import': BoundaryNoInternalImportRule,
    'boundary-no-nexus-outside-import': BoundaryNoNexusOutsideImportRule,
    // Registered here, enabled by each consumer. It takes the library directory
    // it guards and that library's whitelist as options, so it cannot go in the
    // severity-only map below — base and structure guard different directories
    // and allow different files.
    'boundary-no-project-import': BoundaryNoProjectImportRule,
    'localization-no-untranslated-value': LocalizationNoUntranslatedValueRule,
};

// ESLint JavaScript and TypeScript plugins
export const nexusJavaScriptAndTypeScriptPlugins = {
    nexus: {
        rules: nexusPluginRules,
    },
};

// ESLint JavaScript and TypeScript rules
export const nexusJavaScriptAndTypeScriptRules: Record<string, string> = {
    'nexus/boundary-no-internal-import': 'error',
    'nexus/boundary-no-nexus-outside-import': 'error',
    'nexus/localization-no-untranslated-value': 'warn',
};
