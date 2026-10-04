/*
 * No Use Before Define — ESLint's core `no-use-before-define`, taught the ruling cohere makes on a forward
 * reference no ordering can remove
 *
 * The rule's repair is "move the declaration above its first use", and for most forward references that is
 * the whole answer. It has none for declarations that refer to each other: two functions that call each
 * other, or two ORM entity classes whose relation decorators each name the other. Whichever is written
 * first refers forward to the second, so reporting it asks for an ordering that does not exist, and the only
 * way to a clean file was a suppression. cohere exempts such a reference, by @system_cohere's ruling of
 * 2026-10-03 from api's sites, when both hold (cohere's core/no_use_before_define_cycle.go):
 *
 * - It is part of a cycle among the statements of one block: the declaration it reaches reaches back,
 *   directly or through other statements of the block, to the statement holding the reference.
 * - It cannot run before its target exists: the target is a function declaration, initialized with its body
 *   before anything in the block runs, or the reference sits in a nullary thunk handed straight to a
 *   decorator (`@OrmOneToMany(() => Post)`), which the decorator calls after both classes exist.
 *
 * Everything else in a cycle still reports, since it can run in the temporal dead zone: a static or field
 * initializer, a thunk handed to an ordinary call, an immediately invoked function, a callback taking
 * parameters. ESLint reported api's OrmEntityHydrator pair where cohere did not (#p67vev4).
 *
 * This rule runs the core rule's own implementation, options included, and drops a report only on that
 * shape. cohere resolves each name through the checker; this resolves it through ESLint's scope manager,
 * which typescript-eslint's parser fills with the same bindings. The core rule is turned off beside it, and
 * the engine parity check pairs this rule with cohere's `no-use-before-define`.
 */

// Dependencies - Nexus
import { esLintCoreRule } from '@nexus/code-quality/lint/utilities/EsLintCoreRuleUtilities';

// Dependencies - Types
import type { Rule, Scope } from 'eslint';

const coreNoUseBeforeDefine = esLintCoreRule('no-use-before-define', 'nexus/no-use-before-define');

// The nodes whose children are a block's statements, as cohere's isUseBeforeDefineBlock names them. A class
// static block is one, since in TypeScript's tree its statements sit in a block
const blockTypes = new Set(['Program', 'BlockStatement', 'TSModuleBlock', 'SwitchCase', 'StaticBlock']);

// ESTree's node shape, read loosely: the rule walks parents and a few fields by name
type NodeType = Rule.Node;

// The statement a node belongs to in its block, the function or class declaration itself or the statement
// around a variable, or undefined when it sits in no block
function statementOf(node: NodeType): NodeType | undefined {
    for(let current: NodeType | null = node; current !== null; current = current.parent) {
        if(current.parent !== null && blockTypes.has(current.parent.type)) return current;
    }
    return undefined;
}

// The statement of a block that holds a node, or undefined when the node is not inside that block
function statementUnder(node: NodeType, block: NodeType): NodeType | undefined {
    for(let current: NodeType | null = node; current !== null; current = current.parent) {
        if(current.parent === block) return current;
    }
    return undefined;
}

// The declaration a variable is judged against, its earliest by where its name ends, as cohere's
// useBeforeDefineBindingDeclaration picks
function earliestDefinition(variable: Scope.Variable): Scope.Definition | undefined {
    let earliest: Scope.Definition | undefined;
    for(const definition of variable.defs) {
        const end = definition.name.range?.[1];
        if(end === undefined) continue;
        if(earliest === undefined || end < (earliest.name.range?.[1] ?? Infinity)) earliest = definition;
    }
    return earliest;
}

// Whether a reference cannot run before the declaration it names holds its value: the declaration is a
// function declaration with a body, or the innermost function holding the reference is a nullary arrow or
// function expression passed straight to a decorator
function runsAfterItsTargetExists(identifier: NodeType, declaration: NodeType): boolean {
    if(declaration.type === 'FunctionDeclaration' && declaration.body !== null) return true;
    for(let ancestor: NodeType | null = identifier.parent; ancestor !== null; ancestor = ancestor.parent) {
        if(ancestor.type !== 'ArrowFunctionExpression' && ancestor.type !== 'FunctionExpression') {
            if(ancestor.type === 'FunctionDeclaration' || ancestor.type === 'StaticBlock') return false;
            continue;
        }
        // The innermost function holding the reference decides, so a thunk inside some other callback is
        // judged as that callback. A method's value is a function expression whose parent is no call, so a
        // reference in a method body is refused here, as cohere refuses it at the method
        if(ancestor.params.length !== 0) return false;
        const call = ancestor.parent;
        if(call.type !== 'CallExpression' || (call.parent.type as string) !== 'Decorator') return false;
        return call.arguments.includes(ancestor);
    }
    return false;
}

// The core rule, with a forward reference in an unorderable cycle that cannot run early left unreported
export const NoUseBeforeDefineRule: Rule.RuleModule = {
    meta: coreNoUseBeforeDefine.meta,
    create: function(context) {
        // Every reference in the file and the variable it resolves to, read once when a report first needs it
        let resolvedReferences: Map<NodeType, Scope.Variable> | undefined;
        function references(): Map<NodeType, Scope.Variable> {
            if(resolvedReferences === undefined) {
                resolvedReferences = new Map();
                for(const scope of context.sourceCode.scopeManager.scopes) {
                    for(const reference of scope.references) {
                        if(reference.resolved !== null) {
                            resolvedReferences.set(reference.identifier as NodeType, reference.resolved);
                        }
                    }
                }
            }
            return resolvedReferences;
        }

        // Each block's statements and the statements of the same block each one refers to, built once per block
        const graphs = new Map<NodeType, Map<NodeType, Set<NodeType>>>();
        function graph(block: NodeType): Map<NodeType, Set<NodeType>> {
            const built = graphs.get(block);
            if(built !== undefined) return built;
            const edges = new Map<NodeType, Set<NodeType>>();
            for(const [identifier, variable] of references()) {
                const source = statementUnder(identifier, block);
                const definition = earliestDefinition(variable);
                if(source === undefined || definition === undefined) continue;
                const target = statementOf(definition.node as NodeType);
                if(target === undefined || target.parent !== block || target === source) continue;
                const targets = edges.get(source) ?? new Set<NodeType>();
                targets.add(target);
                edges.set(source, targets);
            }
            graphs.set(block, edges);
            return edges;
        }

        // Whether one statement of a block reaches another through the block's references
        function reaches(block: NodeType, from: NodeType, to: NodeType): boolean {
            const edges = graph(block);
            const seen = new Set<NodeType>([from]);
            const queue = [from];
            for(let current = queue.shift(); current !== undefined; current = queue.shift()) {
                for(const next of edges.get(current) ?? []) {
                    if(next === to) return true;
                    if(!seen.has(next)) {
                        seen.add(next);
                        queue.push(next);
                    }
                }
            }
            return false;
        }

        // Whether a reported identifier is a forward reference no ordering can remove and that cannot run early
        function isUnorderableCycle(identifier: NodeType): boolean {
            const variable = references().get(identifier);
            const definition = variable === undefined ? undefined : earliestDefinition(variable);
            const nameEnd = definition?.name.range?.[1];
            const identifierEnd = identifier.range?.[1];
            // Only a reference written above its declaration, as cohere's exemption applies to position alone
            if(
                definition === undefined ||
                nameEnd === undefined ||
                identifierEnd === undefined ||
                identifierEnd >= nameEnd
            ) {
                return false;
            }
            const declaration = definition.node as NodeType;
            if(!runsAfterItsTargetExists(identifier, declaration)) return false;
            const target = statementOf(declaration);
            const block = target?.parent;
            if(target === undefined || block === undefined || block === null) return false;
            const source = statementUnder(identifier, block);
            return source !== undefined && source !== target && reaches(block, target, source);
        }

        // ESLint freezes the context, so the override sits on an object that inherits from it, as
        // RequireAwaitRule's does
        const filteringContext = Object.create(context, {
            report: {
                value: function(descriptor: Rule.ReportDescriptor): void {
                    if('node' in descriptor && isUnorderableCycle(descriptor.node as NodeType)) return;
                    context.report(descriptor);
                },
            },
        }) as typeof context;
        return coreNoUseBeforeDefine.create(filteringContext);
    },
};
