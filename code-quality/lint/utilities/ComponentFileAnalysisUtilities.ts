/*
 * Per-file analysis of React component declarations. Builds once per
 * Program node and caches via a module-level WeakMap so every component
 * rule that needs the same information gets it for free after the first call.
 *
 * Replaces the per-rule `createComponentTracker()` pattern — instead of each
 * rule independently walking the AST via visitor callbacks, this module walks
 * `programNode.body` once eagerly and serves the result to all consumers.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { isReactMethodCall } from '@nexus/code-quality/lint/utilities/MemberExpressionUtilities.ts';
import { isComponentName, isLikelyReactComponent } from '@nexus/code-quality/lint/utilities/ReactDetectionUtilities.ts';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Type — ComponentDeclaration
// A single React component discovered during file analysis.
export interface ComponentDeclarationInterface {
    name: string;
    node: TypeScriptEsTree.Node; // the identifier or function node (for reporting)
    functionNode:
        | TypeScriptEsTree.FunctionDeclaration
        | TypeScriptEsTree.FunctionExpression
        | TypeScriptEsTree.ArrowFunctionExpression;
    isNested: boolean; // defined inside another function
    isExportedNamed: boolean;
    isExportedDefault: boolean;
}

// Type — ComponentFileAnalysis
// Summarizes the React component declarations in a single file.
export interface ComponentFileAnalysisInterface {
    componentName: string | null; // first non-nested component found
    components: readonly ComponentDeclarationInterface[];
    hasNamedExport: boolean;
    hasDefaultExport: boolean;
}

// Cache — keyed on the Program node so it's automatically evicted when ESLint
// moves to the next file.
const analysisCache = new WeakMap<TypeScriptEsTree.Program, ComponentFileAnalysisInterface>();

// Helper — collect a component from a FunctionDeclaration if it qualifies.
function collectFromFunctionDeclaration(
    node: TypeScriptEsTree.FunctionDeclaration,
    isExportedNamed: boolean,
    isNested: boolean,
    out: ComponentDeclarationInterface[],
): void {
    const functionName = node.id?.name;
    if(!functionName) return;
    if(!isComponentName(functionName)) return;
    if(!isLikelyReactComponent(node)) return;

    // Avoid duplicate entries for the same function
    for(const existing of out) {
        if(existing.name === functionName && existing.functionNode === node) {
            // Update export status if needed
            if(isExportedNamed) {
                existing.isExportedNamed = true;
            }
            return;
        }
    }

    out.push({
        name: functionName,
        node: node.id ?? node,
        functionNode: node,
        isNested,
        isExportedNamed,
        isExportedDefault: false,
    });
}

// Helper — collect components from a VariableDeclaration's declarators.
function collectFromVariableDeclaration(
    node: TypeScriptEsTree.VariableDeclaration,
    isExportedNamed: boolean,
    isNested: boolean,
    out: ComponentDeclarationInterface[],
): void {
    for(const declarator of node.declarations) {
        if(declarator.id.type !== AST_NODE_TYPES.Identifier) continue;
        if(!isComponentName(declarator.id.name)) continue;
        if(!declarator.init) continue;

        // const Foo = React.forwardRef(...)
        if(
            declarator.init.type === AST_NODE_TYPES.CallExpression &&
            declarator.init.callee.type === AST_NODE_TYPES.MemberExpression &&
            isReactMethodCall(declarator.init.callee, (name) => name === 'forwardRef')
        ) {
            // For forwardRef, we don't have a direct function node — use a
            // synthetic approach: if the first argument is a function, use that.
            let functionNode: TypeScriptEsTree.FunctionExpression | TypeScriptEsTree.ArrowFunctionExpression | null =
                null;
            if(declarator.init.arguments.length > 0) {
                const firstArgument = declarator.init.arguments[0];
                if(
                    firstArgument &&
                    (firstArgument.type === AST_NODE_TYPES.FunctionExpression ||
                        firstArgument.type === AST_NODE_TYPES.ArrowFunctionExpression)
                ) {
                    functionNode = firstArgument;
                }
            }

            out.push({
                name: declarator.id.name,
                node: declarator.id,
                // Use the inner function if we found one, otherwise we need to
                // store the CallExpression. But our type requires a function node,
                // so use the inner function or fall back to a cast-safe approach.
                functionNode: functionNode ?? (declarator.init as unknown as TypeScriptEsTree.FunctionExpression),
                isNested,
                isExportedNamed,
                isExportedDefault: false,
            });
            continue;
        }

        // const Foo = function() {} or const Foo = () => {}
        if(
            (declarator.init.type === AST_NODE_TYPES.FunctionExpression ||
                declarator.init.type === AST_NODE_TYPES.ArrowFunctionExpression) &&
            isLikelyReactComponent(declarator.init)
        ) {
            out.push({
                name: declarator.id.name,
                node: declarator.id,
                functionNode: declarator.init,
                isNested,
                isExportedNamed,
                isExportedDefault: false,
            });
        }
    }
}

// Helper — dispatch statement types for collection.
function collectFromStatement(
    statement: TypeScriptEsTree.Statement | TypeScriptEsTree.ProgramStatement,
    isExportedNamed: boolean,
    isNested: boolean,
    out: ComponentDeclarationInterface[],
): void {
    if(statement.type === AST_NODE_TYPES.FunctionDeclaration) {
        collectFromFunctionDeclaration(statement, isExportedNamed, isNested, out);
    }
    else if(statement.type === AST_NODE_TYPES.VariableDeclaration) {
        collectFromVariableDeclaration(statement, isExportedNamed, isNested, out);
    }
}

// Function — getComponentFileAnalysis
// Build (or return cached) per-file analysis of React components.
export function getComponentFileAnalysis(programNode: TypeScriptEsTree.Program): ComponentFileAnalysisInterface {
    const cached = analysisCache.get(programNode);
    if(cached) {
        return cached;
    }

    const components: ComponentDeclarationInterface[] = [];
    let hasDefaultExport = false;
    const defaultExportedNames = new Set<string>();

    // First pass: collect all component declarations and export info
    for(const statement of programNode.body) {
        collectFromStatement(statement, false, false, components);

        if(statement.type === AST_NODE_TYPES.ExportNamedDeclaration) {
            if(statement.declaration) {
                if(statement.declaration.type === AST_NODE_TYPES.FunctionDeclaration) {
                    collectFromFunctionDeclaration(statement.declaration, true, false, components);
                }
                else if(statement.declaration.type === AST_NODE_TYPES.VariableDeclaration) {
                    collectFromVariableDeclaration(statement.declaration, true, false, components);
                }
            }

            // export { Foo, Bar } — check specifiers against already-found components
            for(const specifier of statement.specifiers) {
                if(specifier.type !== AST_NODE_TYPES.ExportSpecifier) continue;
                const exportedName =
                    specifier.exported.type === AST_NODE_TYPES.Identifier
                        ? specifier.exported.name
                        : specifier.exported.type === AST_NODE_TYPES.Literal &&
                            typeof specifier.exported.value === 'string'
                          ? specifier.exported.value
                          : null;
                if(!exportedName) continue;

                // export { X as default } counts as a default export
                if(exportedName === 'default') {
                    hasDefaultExport = true;
                    if(specifier.local.type === AST_NODE_TYPES.Identifier) {
                        defaultExportedNames.add(specifier.local.name);
                    }
                }

                // Mark any already-collected component as named-exported
                for(const component of components) {
                    if(component.name === exportedName) {
                        component.isExportedNamed = true;
                    }
                }
            }
        }

        if(statement.type === AST_NODE_TYPES.ExportDefaultDeclaration) {
            hasDefaultExport = true;

            // Track what name is being default-exported
            if(statement.declaration.type === AST_NODE_TYPES.Identifier) {
                defaultExportedNames.add(statement.declaration.name);
            }
            else if(statement.declaration.type === AST_NODE_TYPES.FunctionDeclaration && statement.declaration.id) {
                defaultExportedNames.add(statement.declaration.id.name);
                // Also collect as a component if it qualifies
                collectFromFunctionDeclaration(statement.declaration, false, false, components);
            }
        }
    }

    // Second pass: mark components that are default-exported
    for(const component of components) {
        if(defaultExportedNames.has(component.name)) {
            component.isExportedDefault = true;
        }
    }

    // Determine componentName — first non-nested component (matching original behavior)
    let componentName: string | null = null;
    for(const component of components) {
        if(!component.isNested) {
            componentName = component.name;
            break;
        }
    }

    // hasNamedExport — true if any component has isExportedNamed
    const hasNamedExport = components.some(function(component) {
        return component.isExportedNamed;
    });

    const result: ComponentFileAnalysisInterface = {
        componentName,
        components,
        hasNamedExport,
        hasDefaultExport,
    };

    analysisCache.set(programNode, result);
    return result;
}
