// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import type { FunctionLikeNodeType } from '@nexus/code-quality/lint/utilities/AstWalkingUtilities.ts';
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule.ts';
import { isLikelyReactComponent } from '@nexus/code-quality/lint/utilities/ReactDetectionUtilities.ts';
import { getReactFileContext } from '@nexus/code-quality/lint/utilities/ReactFileContextUtilities.ts';

// Rule
type MessageIdsType = 'usePropertiesNotProps';

export default createLintRule<[], MessageIdsType>({
    name: 'react-component-require-properties-parameter',
    meta: {
        type: 'suggestion',
        docs: {
            description: "Require React component first parameter to be named 'properties'",
        },
        fixable: 'code',
        messages: {
            usePropertiesNotProps: "Use 'properties' instead of 'props' for component properties.",
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        const reactFileContext = getReactFileContext(context.filename);
        if(!reactFileContext.isReactFile) {
            return {};
        }

        function checkPropertiesParameter(node: FunctionLikeNodeType): void {
            if(!node.params || node.params.length === 0) return;

            const firstParameter = node.params[0];
            if(!firstParameter) return;

            if(!isLikelyReactComponent(node)) return;

            if(firstParameter.type === AST_NODE_TYPES.Identifier && firstParameter.name === 'props') {
                context.report({
                    node: firstParameter,
                    messageId: 'usePropertiesNotProps',
                    fix(fixer) {
                        return fixer.replaceText(firstParameter, 'properties');
                    },
                });
            }
        }

        return {
            FunctionDeclaration(node) {
                checkPropertiesParameter(node);
            },
            VariableDeclarator(node) {
                if(
                    node.init &&
                    (node.init.type === AST_NODE_TYPES.ArrowFunctionExpression ||
                        node.init.type === AST_NODE_TYPES.FunctionExpression)
                ) {
                    checkPropertiesParameter(node.init);
                }
            },
        };
    },
});
