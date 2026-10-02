/*
 * Consistency — No Stuttering Name
 * Rejects the stutter: `outcome.outcome`, `result.result`, `value.value`, `data.data`.
 *
 * Why the stutter specifically, and not every generic name: a name is read where it is *used*, not
 * where it is declared, so the question is never "is this word generic" but "does this word still
 * carry anything by the time someone reads it." Most generic names are fine, because the value dies
 * three lines later — `const response = await fetch(url); return response.json()` needs no better
 * word, `response` is exactly what it is.
 *
 * The stutter is the case where the name provably carries nothing, and it is self-evident from the
 * text alone. `outcome.outcome === 'Unreadable'` reads as a value whose own name had nothing to say,
 * so it borrowed the field's word and said it twice. Whatever distinguishes this particular value
 * from any other of its kind, the name has declined to mention it, and the reader is sent back to
 * the declaration to find out.
 *
 * This started as a ban on generic names at the declaration and measured 1,355 hits across the
 * repo, of which roughly forty were real. The rest were HTTP responses named `response` and process
 * results named `result`, living four lines and correct as written. The stutter is the part of the
 * idea that survived contact with the codebase.
 *
 * No autofix. The right noun is the judgment this rule exists to demand.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'stutteringName';

interface RuleOptionsInterface {
    /*
     * Names that count as saying nothing when they stutter. Kept as an option because a project's
     * placeholder vocabulary is its own, but the default is the set that already reads as a
     * placeholder everywhere: it matches the suffixes `react-hook-require-result-naming` bans on
     * hook results, so the two rules agree on what counts as abdication.
     */
    genericNames?: string[];
}

const defaultGenericNames = ['outcome', 'result', 'data', 'value', 'output', 'response', 'state', 'item', 'thing'];

export default createLintRule<[RuleOptionsInterface], MessageIdsType>({
    name: 'consistency-no-stuttering-name',
    meta: {
        type: 'suggestion',
        docs: {
            description:
                'Disallow a placeholder name that stutters against its own field, as in `outcome.outcome` or `result.result`. The repetition is proof the name carries nothing the field did not already say.',
        },
        messages: {
            stutteringName:
                '"{{name}}.{{name}}" stutters, which means the name is carrying nothing: it repeats the field instead of saying which {{name}} this is. Rename the value for what it holds — the type it came back as, or whatever distinguishes it from another {{name}} in this scope — so a reader forty lines down does not have to find the declaration.',
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                properties: {
                    genericNames: {
                        type: 'array',
                        items: { type: 'string' },
                        description:
                            'Names that count as saying nothing when they stutter against a field of the same name. Replaces the default set.',
                    },
                },
            },
        ],
    },
    defaultOptions: [{}],
    create(context, [options]) {
        const genericNames = new Set(options.genericNames ?? defaultGenericNames);

        return {
            MemberExpression(node: TypeScriptEsTree.MemberExpression) {
                // `foo['foo']` is the same stutter, but a computed key is usually a variable, so
                // only the written-out form is checked.
                if(node.computed) return;
                if(node.object.type !== AST_NODE_TYPES.Identifier) return;
                if(node.property.type !== AST_NODE_TYPES.Identifier) return;

                if(node.object.name !== node.property.name) return;
                if(!genericNames.has(node.object.name)) return;

                context.report({
                    node: node.property,
                    messageId: 'stutteringName',
                    data: { name: node.object.name },
                });
            },
        };
    },
});
