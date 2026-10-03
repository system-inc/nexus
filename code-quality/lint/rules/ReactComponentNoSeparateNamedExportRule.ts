// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { getComponentFileAnalysis } from '@nexus/code-quality/lint/utilities/ComponentFileAnalysisUtilities.ts';
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule.ts';
import { getReactFileContext } from '@nexus/code-quality/lint/utilities/ReactFileContextUtilities.ts';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'noSeparateNamedExport';

// Helper — walk up to find the Program node from any node.
function findProgramNode(node: TypeScriptEsTree.Node): TypeScriptEsTree.Program | null {
    let current: TypeScriptEsTree.Node | undefined = node;
    while(current) {
        if(current.type === AST_NODE_TYPES.Program) {
            return current as TypeScriptEsTree.Program;
        }
        current = current.parent;
    }
    return null;
}

export default createLintRule<[], MessageIdsType>({
    name: 'react-component-no-separate-named-export',
    meta: {
        type: 'problem',
        docs: {
            description:
                'Disallow separate named exports at bottom of file — export components inline on the declaration',
        },
        fixable: 'code',
        messages: {
            noSeparateNamedExport:
                "Named exports at the bottom are not allowed. Export components directly when defining them: 'export function {{componentName}}(properties) {...}' instead of 'export {{ {{componentName}} }}'.",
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
            ExportNamedDeclaration(node: TypeScriptEsTree.ExportNamedDeclaration): void {
                if(node.declaration) return;
                if(node.specifiers.length === 0) return;

                // Get the cached analysis — first call builds, subsequent calls are free
                const programNode = findProgramNode(node);
                if(!programNode) return;

                const analysis = getComponentFileAnalysis(programNode);
                const implementedComponentNames = new Set(
                    analysis.components.map(function(component) {
                        return component.name;
                    }),
                );

                for(const specifier of node.specifiers) {
                    if(specifier.type !== AST_NODE_TYPES.ExportSpecifier) continue;

                    const exportedName =
                        specifier.exported.type === AST_NODE_TYPES.Identifier ? specifier.exported.name : null;
                    if(!exportedName) continue;

                    if(implementedComponentNames.has(exportedName) || exportedName === analysis.componentName) {
                        const reportedName = exportedName;
                        context.report({
                            node,
                            messageId: 'noSeparateNamedExport',
                            data: { componentName: reportedName },
                            fix(fixer: TypeScriptEsLint.RuleFixer) {
                                return fixer.remove(node);
                            },
                        });
                        break;
                    }
                }
            },
        };
    },
});
