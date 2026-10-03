// Dependencies - Third-party
import { AST_NODE_TYPES, AST_TOKEN_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule.ts';
import { isReactMethodCall } from '@nexus/code-quality/lint/utilities/MemberExpressionUtilities.ts';
import { getReactFileContext } from '@nexus/code-quality/lint/utilities/ReactFileContextUtilities.ts';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'missingEffectComment';

const effectPrefix = 'Effect to';

// Function — startsWithEffectPrefix
// True when the cleaned comment text begins with "Effect to". Accepts both line
// comments (`// Effect to ...`) and JSDoc block comments (`/** Effect to ... */`).
function startsWithEffectPrefix(comment: TypeScriptEsTree.Comment): boolean {
    if(comment.type === AST_TOKEN_TYPES.Line) {
        return comment.value.trimStart().startsWith(effectPrefix);
    }

    // Block comment — strip leading asterisks/whitespace from each line, then
    // check the first non-empty line. Covers `/** Effect to ... */` and the
    // multi-line `/**\n * Effect to ...\n */` shape.
    const firstNonEmptyLine = comment.value
        .split('\n')
        .map(function(line) {
            return line.replace(/^\s*\*+\s?/, '').trim();
        })
        .find(function(line) {
            return line.length > 0;
        });

    if(!firstNonEmptyLine) return false;
    return firstNonEmptyLine.startsWith(effectPrefix);
}

export default createLintRule<[], MessageIdsType>({
    name: 'react-hook-require-effect-comment',
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Require an `// Effect to ...` comment immediately above every `React.useEffect` call',
        },
        messages: {
            missingEffectComment:
                "Add a comment immediately above this React.useEffect explaining what it does — the first line of the comment must start with 'Effect to ...'.\nExample:\n// Effect to sync isBlinking ref with state\n// Runs whenever the blinking flag changes.\nReact.useEffect(function () { ... }, [isBlinking]);",
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        const reactFileContext = getReactFileContext(context.filename);
        if(!reactFileContext.isReactFile) {
            return {};
        }

        return {
            CallExpression(node) {
                if(node.callee.type !== AST_NODE_TYPES.MemberExpression) return;
                if(
                    !isReactMethodCall(node.callee, function(name) {
                        return name === 'useEffect';
                    })
                ) {
                    return;
                }

                // Comments attach to the enclosing statement, not the CallExpression.
                // Walk up to the ExpressionStatement (or whichever statement-like parent
                // wraps this call) before asking the source for leading comments.
                let statementNode: TypeScriptEsTree.Node = node;
                while(statementNode.parent && statementNode.parent.type !== AST_NODE_TYPES.BlockStatement) {
                    statementNode = statementNode.parent;
                }

                /*
                 * ESLint treats every line of a line-comment run as a separate Comment node. To
                 * support multi-line explanations where only the first line needs to start with
                 * "Effect to ...", walk backwards from the last attached comment through the
                 * contiguous run, where each comment sits on the line directly above the next, and
                 * check the topmost one. A block comment already holds its full text in one node,
                 * so it is a single-step walk.
                 */
                const commentsBefore = context.sourceCode.getCommentsBefore(statementNode);
                if(commentsBefore.length === 0) {
                    context.report({ node: node.callee, messageId: 'missingEffectComment' });
                    return;
                }

                let runStartIndex = commentsBefore.length - 1;
                while(runStartIndex > 0) {
                    const current = commentsBefore[runStartIndex];
                    const previous = commentsBefore[runStartIndex - 1];
                    if(!current || !previous) break;
                    // Only collapse adjacent Line comments — a Block comment ends
                    // its own run, and any non-adjacent comment does too.
                    if(current.type !== AST_TOKEN_TYPES.Line || previous.type !== AST_TOKEN_TYPES.Line) break;
                    if(!current.loc || !previous.loc) break;
                    if(previous.loc.end.line !== current.loc.start.line - 1) break;
                    runStartIndex--;
                }

                const firstCommentOfRun = commentsBefore[runStartIndex];
                if(firstCommentOfRun && startsWithEffectPrefix(firstCommentOfRun)) {
                    return;
                }

                context.report({
                    node: node.callee,
                    messageId: 'missingEffectComment',
                });
            },
        };
    },
});
