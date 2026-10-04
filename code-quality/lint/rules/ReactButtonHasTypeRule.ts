/*
 * React Button Has Type — eslint-plugin-react's `button-has-type`, taught the ruling cohere makes on a type
 * the checker proves
 *
 * `complexType` exists because a computed `type` "could evaluate to a value that silently submits a form".
 * When the expression's type is a union whose every constituent is a string literal the configuration
 * permits, it cannot. cohere's port stays silent there (cohere's react/button_has_type.go,
 * buttonHasTypeProvenPermitted); the upstream rule is type-blind and reports. Structure's Button.tsx is the
 * site: `<button type={type}>`, with `type = 'button'` destructured from a prop typed
 * `'button' | 'submit' | 'reset'` (#cn8sthd).
 *
 * This runs the upstream rule and drops a `complexType` report only when that proof holds. Every
 * constituent must be a string literal, so `undefined` (an optional prop with no default, where HTML's
 * `submit` default applies), `string`, `any` and a type parameter keep reporting, and every literal must be
 * permitted rather than merely known, so a configuration that turns `reset` off still reports a union that
 * holds it. Without type information it exempts nothing. NexusReactPlugins registers it in place of the
 * upstream rule under the same name, so the engines compare it as `react/button-has-type`.
 */

// Dependencies - Third-party
import EsLintPluginReact from 'eslint-plugin-react';

// Dependencies - Nexus
import { isTypeScriptNode, isTypeScriptProgram } from '@nexus/code-quality/lint/utilities/ParserServicesUtilities';

// Dependencies - Types
import type { Rule } from 'eslint';

const reactButtonHasType = EsLintPluginReact.rules['button-has-type'];

// The values a button's type can take, each permitted unless the rule's options turn it off
const buttonTypes = new Set(['button', 'submit', 'reset']);

// Whether the configuration permits a type value
function isPermitted(value: string, options: unknown): boolean {
    if(!buttonTypes.has(value)) return false;
    return !(options instanceof Object && Reflect.get(options, value) === false);
}

// The upstream rule, with each complexType report dropped whose expression is proven a permitted type
export const ReactButtonHasTypeRule: Rule.RuleModule = {
    meta: reactButtonHasType.meta,
    create: function(context) {
        const services: unknown = context.sourceCode.parserServices;
        const program: unknown = services instanceof Object && 'program' in services ? services.program : undefined;
        const nodeMap: unknown =
            services instanceof Object && 'esTreeNodeToTSNodeMap' in services
                ? services.esTreeNodeToTSNodeMap
                : undefined;
        // typescript-estree keeps the node map as a WeakMap, keyed by ESTree node
        if(!isTypeScriptProgram(program) || !(nodeMap instanceof WeakMap)) {
            return reactButtonHasType.create(context);
        }
        const checker = program.getTypeChecker();
        const options: unknown = context.options[0];

        // Whether every value the expression can take is a string literal naming a permitted type
        function isProvenPermitted(expression: unknown): boolean {
            const node: unknown =
                nodeMap instanceof WeakMap && expression instanceof Object ? nodeMap.get(expression) : undefined;
            if(!isTypeScriptNode(node)) return false;
            const type = checker.getTypeAtLocation(node);
            return (type.isUnion() ? type.types : [type]).every(function(part) {
                return part.isStringLiteral() && isPermitted(part.value, options);
            });
        }

        // ESLint freezes the context, so the override sits on an object that inherits from it, as
        // RequireAwaitRule's does
        const filteringContext = Object.create(context, {
            report: {
                value: function(descriptor: Rule.ReportDescriptor): void {
                    // Only complexType asks the checker. No other report of this rule lands on a node a permitted
                    // literal can type, a missing type on an element or an invalid literal on a value, so the
                    // id narrows the cost rather than the outcome, and a mutant dropping it survives for that
                    if(
                        'messageId' in descriptor &&
                        descriptor.messageId === 'complexType' &&
                        'node' in descriptor &&
                        isProvenPermitted(descriptor.node)
                    ) {
                        return;
                    }
                    context.report(descriptor);
                },
            },
        }) as typeof context;
        return reactButtonHasType.create(filteringContext);
    },
};
