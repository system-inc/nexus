// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { isInsideCustomHook } from '@nexus/code-quality/lint/utilities/AstWalkingUtilities.ts';
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule.ts';
import { getReactFileContext } from '@nexus/code-quality/lint/utilities/ReactFileContextUtilities.ts';

// Rule
type MessageIdsType = 'noDestructuringInHook';

export default createLintRule<[], MessageIdsType>({
    name: 'react-hook-no-destructuring',
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow destructuring inside custom React hook bodies — store values in variables',
        },
        messages: {
            noDestructuringInHook:
                'Destructuring is not allowed inside custom hooks. Store the value in a variable and access properties directly.',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        const reactFileContext = getReactFileContext(context.filename);
        if(!reactFileContext.isReactFile && !reactFileContext.isTypeScriptFile) {
            // hooks can live in .ts files too
            return {};
        }

        return {
            VariableDeclarator(node) {
                if(!node.id || node.id.type !== AST_NODE_TYPES.ObjectPattern || !node.init) {
                    return;
                }

                if(!isInsideCustomHook(node)) {
                    return;
                }

                context.report({
                    node: node.id,
                    messageId: 'noDestructuringInHook',
                });
            },
        };
    },
});
