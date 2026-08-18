/*
 * Consistency — No Enum
 * Bans TypeScript's native `enum` keyword (and `const enum`). Use the
 * `as const` + paired union type alias pattern instead, with the `Kind`
 * suffix on the value and `KindType` on the type:
 *
 *     export const FooKind = { A: 'A', B: 'B' } as const;
 *     export type FooKindType = (typeof FooKind)[keyof typeof FooKind];
 *
 * Why: smaller bundles (no reverse mapping), tree-shakeable, types narrow
 * to the literal string instead of an opaque branded enum, and matches the
 * generated GraphQL convention. See ProjectIdeaBanEnumsAdoptKindConst.md.
 *
 * No autofix — migrating an enum requires choosing the new name and
 * updating every reference site, which is a judgment call the rule can't
 * make safely without context.
 */

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Dependencies - Utilities
import { createEsLintRule } from '@nexus/code-quality/eslint/utilities/CreateEsLintRule.ts';

// Rule
type MessageIdsType = 'noEnum';

export default createEsLintRule<[], MessageIdsType>({
    name: 'consistency-no-enum',
    meta: {
        type: 'problem',
        docs: {
            description:
                'Disallow TypeScript `enum` declarations — use `as const` with the `Kind` / `KindType` pattern instead.',
        },
        messages: {
            noEnum: 'TypeScript `enum {{name}}` is banned. Use `as const` instead: `export const {{name}}Kind = { ... } as const; export type {{name}}KindType = (typeof {{name}}Kind)[keyof typeof {{name}}Kind];`',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        return {
            TSEnumDeclaration(node: TypeScriptEsTree.TSEnumDeclaration) {
                context.report({
                    node: node.id,
                    messageId: 'noEnum',
                    data: { name: node.id.name },
                });
            },
        };
    },
});
