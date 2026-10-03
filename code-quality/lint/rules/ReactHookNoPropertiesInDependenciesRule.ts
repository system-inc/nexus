// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { isInsideComponent } from '@nexus/code-quality/lint/utilities/AstWalkingUtilities.ts';
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule.ts';
import { isReactMethodCall } from '@nexus/code-quality/lint/utilities/MemberExpressionUtilities.ts';
import { getReactFileContext } from '@nexus/code-quality/lint/utilities/ReactFileContextUtilities.ts';

// Rule
type MessageIdsType = 'extractPropertiesFirst';

const hooksWithDependencies: ReadonlySet<string> = new Set([
    'useCallback',
    'useMemo',
    'useEffect',
    'useLayoutEffect',
    'useImperativeHandle',
]);

export default createLintRule<[], MessageIdsType>({
    name: 'react-hook-no-properties-in-dependencies',
    meta: {
        type: 'problem',
        docs: {
            description:
                "Disallow passing entire 'properties' object in React hook dependencies — extract specific properties first",
        },
        messages: {
            extractPropertiesFirst:
                "Extract the specific properties you need from 'properties' before the {{hookName}} hook:\nconst propertiesOnRefresh = properties.onRefresh;\nconst propertiesAgentId = properties.agentId;\n\nThen use those variables in the dependency array: [propertiesOnRefresh, propertiesAgentId]",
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
                if(!isReactMethodCall(node.callee, (name) => hooksWithDependencies.has(name))) return;

                if(node.callee.property.type !== AST_NODE_TYPES.Identifier) return;
                const hookName = node.callee.property.name;

                // useImperativeHandle has deps as third argument; others as second
                const dependenciesArgument = hookName === 'useImperativeHandle' ? node.arguments[2] : node.arguments[1];

                if(!dependenciesArgument || dependenciesArgument.type !== AST_NODE_TYPES.ArrayExpression) {
                    return;
                }

                for(const element of dependenciesArgument.elements) {
                    if(!element) continue;
                    if(element.type !== AST_NODE_TYPES.Identifier) continue;
                    if(element.name !== 'properties') continue;

                    if(!isInsideComponent(node)) continue;

                    context.report({
                        node: element,
                        messageId: 'extractPropertiesFirst',
                        data: {
                            hookName: `React.${hookName}`,
                        },
                    });
                }
            },
        };
    },
});
