/*
 * Consistency — No Shouting
 * All-caps in a comment is shouting. Backtick anything that is code; say the rest in a normal voice.
 *
 * Why a lint rule and not just a style note: comments are the register the next reader inherits. A
 * mind that opens a file already shouting comes up braced, and writes its own comments a little
 * louder to match, so the volume ratchets file by file until emphasis means nothing because
 * everything has it. The same check already guards messages between minds; this points it at the
 * other surface where our prose lives.
 *
 * There is a craft argument underneath the tone one. `NEVER cache this` is a writer hoping volume
 * will carry a claim the sentence does not. "Caching this returns a stale session id after a fork"
 * needs no capitals, because it gives the reason. Turning the volume down tends to force the reason
 * out, which is the actual repair.
 *
 * Backticks are the escape hatch, and they are the whole discipline: the rule is not "no capitals",
 * it is "tell me which kind of capitals this is." Code wears backticks and is never read as
 * shouting, so `NOT_FOUND`, `API`, and a shell line are all fine. Everything outside them is you
 * talking. An acronym that reads naturally in prose (API, JSON, HTTP) stays allowed unquoted through
 * the shared allowlist, so ordinary technical writing is unaffected.
 *
 * The detection itself lives in nexus/source/utilities/prose/Shouting.ts, shared with the manners
 * check that guards messages, so the two surfaces can never drift into separate opinions about what
 * shouting is.
 *
 * No autofix. Lowercasing the word leaves the sentence that needed shouting still weak; the repair
 * is usually to state the reason instead, and a rule cannot write that.
 */

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Dependencies - Local Components
import { isShoutedToken, maskCodeAndCommands } from '@nexus/source/utilities/prose/Shouting.ts';

// Dependencies - Utilities
import { createEsLintRule } from '@nexus/code-quality/eslint/utilities/CreateEsLintRule.ts';

// Rule
type MessageIdsType = 'shoutingInComment';

interface RuleOptionsInterface {
    // Extra tokens this project legitimately writes in capitals, beyond the shared allowlist.
    allow?: string[];
}

export default createEsLintRule<[RuleOptionsInterface], MessageIdsType>({
    name: 'consistency-no-shouting',
    meta: {
        type: 'suggestion',
        docs: {
            description:
                'Disallow all-caps words in comments. Backtick anything that is code; an acronym that reads naturally in prose stays allowed.',
        },
        messages: {
            shoutingInComment:
                '{{tokens}} in a comment reads as shouting, and the register spreads: the next reader mirrors it, so emphasis on everything becomes emphasis on nothing. If it is code, put it in backticks. If it is a point, make it in a normal voice, and if the sentence needed the volume to land, it probably needed the reason instead.',
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                properties: {
                    allow: {
                        type: 'array',
                        items: { type: 'string' },
                        description:
                            'Additional uppercase tokens this project writes legitimately, beyond the shared allowlist.',
                    },
                },
            },
        ],
    },
    defaultOptions: [{}],
    create(context, [options]) {
        const additionalAllowed = new Set(options.allow ?? []);

        return {
            Program() {
                for(const comment of context.sourceCode.getAllComments()) {
                    /*
                     * A block comment carries its own line structure, so it is masked and scanned as
                     * a body rather than a single string. That keeps a fenced example inside a
                     * doc comment invisible, the same way it is in a message.
                     */
                    const maskedValue = maskCodeAndCommands(comment.value);

                    const shoutedTokens = [
                        ...new Set(
                            (maskedValue.match(/\b[A-Z][A-Z0-9_]*\b/g) ?? []).filter(function (token) {
                                if(additionalAllowed.has(token)) return false;
                                return isShoutedToken(token);
                            }),
                        ),
                    ];

                    if(shoutedTokens.length === 0) continue;

                    context.report({
                        node: comment as unknown as TypeScriptEsTree.Node,
                        messageId: 'shoutingInComment',
                        data: {
                            tokens: shoutedTokens
                                .slice(0, 4)
                                .map(function (token) {
                                    return `"${token}"`;
                                })
                                .join(', '),
                        },
                    });
                }
            },
        };
    },
});
