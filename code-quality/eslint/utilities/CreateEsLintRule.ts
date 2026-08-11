// Thin factory wrapper around `@typescript-eslint/utils` `ESLintUtils.RuleCreator`, so a rule file
// declares itself in one call rather than restating the creator's shape.

// Dependencies - Third-party
import { ESLintUtils as EsLintUtilities } from '@typescript-eslint/utils';

// The docs URL is required by RuleCreator but is never fetched at runtime. It names nexus rather
// than any consumer, since both structure and base declare their rules through this one creator and
// naming either would be a dependency nexus does not have.
export const createEsLintRule = EsLintUtilities.RuleCreator(
    (name: string) => `https://github.com/system-inc/nexus/blob/main/code-quality/eslint/rules/${name}.ts`,
);
