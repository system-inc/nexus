/*
 * Logical Assignment Operators — ESLint's core `logical-assignment-operators`, taught the ruling cohere
 * makes inside a function React Compiler compiles
 *
 * Under `always` the core rule asks for `||=`, `&&=` and `??=`, and fixes a bare identifier to one
 * unattended. babel-plugin-react-compiler 1.0.0 refuses all three (BuildHIR, `Handle ??= operators in
 * AssignmentExpression`), so in a component or a hook that rewrite costs the whole function its
 * compilation. cohere's port is silent there, deciding "compiled" with the react shelf's
 * IsInsideComponentOrHook under its own `reactCompiler` option, on by default (cohere's
 * core/logical_assignment_operators.go). ESLint had three sites where it reported and cohere did not
 * (#cn8sthd), and an editor running ESLint's fix would have taken them.
 *
 * This rule runs the core rule's own implementation, options included, and drops an `always` report
 * (`assignment`, `logical` or `if`) only when ReactCompilerUtilities says the function holding it is
 * compiled, the same predicate ported. `never` reports the shorthand and expands it into the long form
 * the compiler accepts, so it is never dropped. The core rule is turned off beside it, and the engine
 * parity check pairs this rule with cohere's `logical-assignment-operators`.
 */

// Dependencies - Nexus
import { isNode } from '@nexus/code-quality/lint/utilities/AstWalkingUtilities';
import { esLintCoreRule } from '@nexus/code-quality/lint/utilities/EsLintCoreRuleUtilities';
import { isInsideComponentOrHook } from '@nexus/code-quality/lint/utilities/ReactCompilerUtilities';

// Dependencies - Types
import type { Rule } from 'eslint';

const coreLogicalAssignmentOperators = esLintCoreRule(
    'logical-assignment-operators',
    'nexus/logical-assignment-operators',
);

// The core rule's `always` reports, each asking for a shorthand the compiler refuses
const shorthandMessageIds = new Set(['assignment', 'logical', 'if']);

// The core rule, with each shorthand it asks for inside a compiled function dropped
export const LogicalAssignmentOperatorsRule: Rule.RuleModule = {
    meta: coreLogicalAssignmentOperators.meta,
    create: function(context) {
        // ESLint freezes the context, so the override sits on an object that inherits from it, as
        // RequireAwaitRule's does
        const filteringContext = Object.create(context, {
            report: {
                value: function(descriptor: Rule.ReportDescriptor): void {
                    const node: unknown = 'node' in descriptor ? descriptor.node : undefined;
                    if(
                        'messageId' in descriptor &&
                        descriptor.messageId !== undefined &&
                        shorthandMessageIds.has(descriptor.messageId) &&
                        isNode(node) &&
                        isInsideComponentOrHook(node)
                    ) {
                        return;
                    }
                    context.report(descriptor);
                },
            },
        }) as typeof context;
        return coreLogicalAssignmentOperators.create(filteringContext);
    },
};
