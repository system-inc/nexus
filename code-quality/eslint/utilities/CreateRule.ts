// Thin factory wrapper around `@typescript-eslint/utils` `ESLintUtils.RuleCreator`.
// Provides a single import surface for rule authors so individual rule files only
// need to import from CreateRule.ts instead of remembering the utils package layout.

// Dependencies - Third-party
import { ESLintUtils } from '@typescript-eslint/utils';

// Dependencies - Types
import type { TSESLint, TSESTree } from '@typescript-eslint/utils';

/*
 * Interface — RuleDocsInterface
 * The plugin-specific `docs` metadata fields our rules carry beyond the base
 * `RuleMetaDataDocs` (description/url/frozen). `recommended` marks a rule as part
 * of the recommended config and `requiresTypeChecking` signals it needs type
 * information; both are informational metadata mirrored from the pre-typed .mjs
 * rules. Parameterizing RuleCreator with this keeps them type-valid at the call
 * site instead of forcing an `as` cast in every type-aware rule.
 */
export interface RuleDocsInterface {
    recommended?: boolean;
    requiresTypeChecking?: boolean;
}

// The docs URL is required by RuleCreator but is never fetched at runtime, so it points at where the
// rule sources actually live: vendored inside structure, not the retired published package.
export const createRule = ESLintUtils.RuleCreator<RuleDocsInterface>(
    (name: string) =>
        `https://github.com/ahra/structure/blob/main/libraries/nexus/code-quality/eslint/rules/${name}.ts`,
);

// Re-exports — convenience so rules can `import { createRule, ESLintUtils, TSESTree, TSESLint } from '../utilities/CreateRule.ts'`
// ESLintUtils is re-exported so type-aware rules can reach getParserServices without
// importing @typescript-eslint/utils directly, keeping CreateRule.ts the single import surface.
export { ESLintUtils };
export type { TSESLint, TSESTree };
