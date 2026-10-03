// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { getComponentFileAnalysis } from '@nexus/code-quality/lint/utilities/ComponentFileAnalysisUtilities.ts';
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule.ts';
import { getReactFileContext } from '@nexus/code-quality/lint/utilities/ReactFileContextUtilities.ts';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'componentRequiresNamedExport';

export default createLintRule<[], MessageIdsType>({
    name: 'react-component-require-named-export',
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Require React components (non-page files) to have named exports',
        },
        fixable: 'code',
        messages: {
            componentRequiresNamedExport:
                'Component "{{componentName}}" is missing a named export. Export the function directly with "export function {{componentName}}(properties) {...}" instead of adding exports at the bottom.',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        const reactFileContext = getReactFileContext(context.filename);
        if(!reactFileContext.isReactFile) {
            return {};
        }
        if(reactFileContext.isPageFile || reactFileContext.isSpecialNextJsFile) {
            return {};
        }

        return {
            'Program:exit'(programNode: TypeScriptEsTree.Node): void {
                const analysis = getComponentFileAnalysis(programNode as TypeScriptEsTree.Program);

                if(analysis.components.length === 0 && !analysis.componentName) {
                    return;
                }

                if(analysis.hasNamedExport) {
                    return;
                }

                if(!analysis.componentName) {
                    return;
                }

                // Check if componentName is nested
                const isNested = analysis.components.some(function(component) {
                    return component.name === analysis.componentName && component.isNested;
                });
                if(isNested) {
                    return;
                }

                const targetName = analysis.componentName;

                context.report({
                    node: programNode,
                    messageId: 'componentRequiresNamedExport',
                    data: { componentName: targetName },
                    fix(fixer): TypeScriptEsLint.RuleFix | null {
                        let functionLikeNode: TypeScriptEsTree.Node | null = null;

                        const visited = new WeakSet<object>();

                        function findDeclaration(value: unknown): void {
                            if(functionLikeNode) return;
                            if(!value || typeof value !== 'object') return;
                            if(visited.has(value as object)) return;
                            visited.add(value as object);

                            if(Array.isArray(value)) {
                                for(const item of value) {
                                    findDeclaration(item);
                                    if(functionLikeNode) return;
                                }
                                return;
                            }

                            const node = value as TypeScriptEsTree.Node;

                            if(
                                node.type === AST_NODE_TYPES.FunctionDeclaration &&
                                node.id &&
                                node.id.name === targetName
                            ) {
                                functionLikeNode = node;
                                return;
                            }

                            if(
                                node.type === AST_NODE_TYPES.VariableDeclarator &&
                                node.id.type === AST_NODE_TYPES.Identifier &&
                                node.id.name === targetName
                            ) {
                                let parentNode: TypeScriptEsTree.Node | undefined = node.parent;
                                while(parentNode && parentNode.type !== AST_NODE_TYPES.VariableDeclaration) {
                                    parentNode = parentNode.parent as TypeScriptEsTree.Node | undefined;
                                }
                                if(parentNode) {
                                    functionLikeNode = parentNode;
                                    return;
                                }
                            }

                            const record = value as Record<string, unknown>;
                            const searchableKeys = ['body', 'declarations', 'declaration'];
                            for(const key of searchableKeys) {
                                const child = record[key];
                                if(child) {
                                    findDeclaration(child);
                                    if(functionLikeNode) return;
                                }
                            }
                        }

                        findDeclaration(programNode);

                        if(functionLikeNode) {
                            return fixer.insertTextBefore(functionLikeNode, 'export ');
                        }

                        return fixer.insertTextAfterRange(
                            [0, context.sourceCode.getText().length],
                            `\n\n\nexport { ${targetName} };\n`,
                        );
                    },
                });
            },
        };
    },
});
