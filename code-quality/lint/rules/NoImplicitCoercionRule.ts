/*
 * No Implicit Coercion — ESLint's core `no-implicit-coercion`, taught the ruling cohere makes on a value that
 * already has the type the shorthand would coerce it to
 *
 * The core rule reads its operand syntactically, so `1 * zoom` with `zoom: number` is reported and the rule
 * recommends `Number(zoom)`, which converts nothing. cohere asks the checker instead (cohere's
 * core/no_implicit_coercion.go, noImplicitCoercionIsAlready, and #vsy2eym for the string and boolean arms):
 * when every constituent of the operand's constrained type already has the target type, or is an
 * intersection with a part that does (a branded `number & { unit: 'pixels' }`), nothing is coerced and
 * nothing is reported. So `any`, `unknown`, `number | undefined`, `boolean | null` and an error type keep
 * reporting. www's ColorSystem writes `stepAmount * 1` as one row of a visible 0, 0.5, 1, 1.5 progression,
 * so ESLint reported it and cohere did not (#p67vev4).
 *
 * This rule runs the core rule's own implementation, options included, and drops a report only when the
 * arm's operand is proven already that type: a boolean under `!!`, a number under `+`, `* 1` and `- 0`, a
 * number or a bigint under `-(-x)` (an identity on a bigint, where the others throw), and a string under
 * `'' +` and `+= ''`. The `~indexOf` arm is never dropped. Without type information it drops nothing. The
 * core rule is turned off beside it, and the engine parity check pairs this rule with cohere's
 * `no-implicit-coercion`.
 */

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { esLintCoreRule } from '@nexus/code-quality/lint/utilities/EsLintCoreRuleUtilities';
import type { EsTreeNodeType } from '@nexus/code-quality/lint/utilities/EsTreeNodeTypes';
import { isTypeScriptNode, isTypeScriptProgram } from '@nexus/code-quality/lint/utilities/ParserServicesUtilities';

// Dependencies - Types
import type { Rule } from 'eslint';

const coreNoImplicitCoercion = esLintCoreRule('no-implicit-coercion', 'nexus/no-implicit-coercion');

// Upstream's isNumeric: a numeric literal, or a call to Number, parseInt or parseFloat
function isNumeric(node: EsTreeNodeType): boolean {
    if(node.type === 'Literal') return typeof node.value === 'number';
    return (
        node.type === 'CallExpression' &&
        node.callee.type === 'Identifier' &&
        ['Number', 'parseInt', 'parseFloat'].includes(node.callee.name)
    );
}

// Whether a node is an empty string, a literal or a template literal with no substitutions and empty text
function isEmptyString(node: EsTreeNodeType): boolean {
    if(node.type === 'Literal') return node.value === '';
    return node.type === 'TemplateLiteral' && node.expressions.length === 0 && node.quasis[0]?.value.cooked === '';
}

/*
 * The operand a report's arm would coerce and the type flags that make the coercion a no-op, or undefined
 * for an arm that is never dropped. `* 1` names the side upstream's getNonNumericOperand names: the right
 * unless it is numeric or itself a binary expression, else the left
 */
function coercedOperand(node: EsTreeNodeType): { operand: EsTreeNodeType; flags: TypeScript.TypeFlags } | undefined {
    if(node.type === 'UnaryExpression') {
        if(node.operator === '!' && node.argument.type === 'UnaryExpression' && node.argument.operator === '!') {
            return { operand: node.argument.argument, flags: TypeScript.TypeFlags.BooleanLike };
        }
        if(node.operator === '+') return { operand: node.argument, flags: TypeScript.TypeFlags.NumberLike };
        if(node.operator === '-' && node.argument.type === 'UnaryExpression' && node.argument.operator === '-') {
            return {
                operand: node.argument.argument,
                flags: TypeScript.TypeFlags.NumberLike | TypeScript.TypeFlags.BigIntLike,
            };
        }
        return undefined;
    }
    if(node.type === 'AssignmentExpression' && node.operator === '+=') {
        return { operand: node.left, flags: TypeScript.TypeFlags.StringLike };
    }
    if(node.type !== 'BinaryExpression' || node.left.type === 'PrivateIdentifier') return undefined;
    if(node.operator === '*') {
        if(node.right.type !== 'BinaryExpression' && !isNumeric(node.right)) {
            return { operand: node.right, flags: TypeScript.TypeFlags.NumberLike };
        }
        if(node.left.type !== 'BinaryExpression' && !isNumeric(node.left)) {
            return { operand: node.left, flags: TypeScript.TypeFlags.NumberLike };
        }
        return undefined;
    }
    if(node.operator === '-') return { operand: node.left, flags: TypeScript.TypeFlags.NumberLike };
    if(node.operator === '+') {
        return { operand: isEmptyString(node.left) ? node.right : node.left, flags: TypeScript.TypeFlags.StringLike };
    }
    return undefined;
}

// The core rule, with each report dropped whose operand the checker proves already has the target type
export const NoImplicitCoercionRule: Rule.RuleModule = {
    meta: coreNoImplicitCoercion.meta,
    create: function(context) {
        const services: unknown = context.sourceCode.parserServices;
        const program: unknown = services instanceof Object && 'program' in services ? services.program : undefined;
        const nodeMap: unknown =
            services instanceof Object && 'esTreeNodeToTSNodeMap' in services
                ? services.esTreeNodeToTSNodeMap
                : undefined;
        // typescript-estree keeps the node map as a WeakMap, keyed by ESTree node
        if(!isTypeScriptProgram(program) || !(nodeMap instanceof WeakMap)) {
            return coreNoImplicitCoercion.create(context);
        }
        const checker = program.getTypeChecker();

        /*
         * Whether every constituent of the operand's constrained type carries one of the flags, or is an
         * intersection with a part that does. The constraint is read so `T extends number` counts as the
         * number it is at run time
         */
        function isAlready(operand: EsTreeNodeType, flags: TypeScript.TypeFlags): boolean {
            const node: unknown = nodeMap instanceof WeakMap ? nodeMap.get(operand) : undefined;
            if(!isTypeScriptNode(node)) return false;
            const type = checker.getTypeAtLocation(node);
            const constrainedType = checker.getBaseConstraintOfType(type) ?? type;
            return (constrainedType.isUnion() ? constrainedType.types : [constrainedType]).every(function(part) {
                if((part.flags & flags) !== 0) return true;
                return (
                    part.isIntersection() &&
                    part.types.some(function(member) {
                        return (member.flags & flags) !== 0;
                    })
                );
            });
        }

        // ESLint freezes the context, so the override sits on an object that inherits from it, as
        // RequireAwaitRule's does
        const filteringContext = Object.create(context, {
            report: {
                value: function(descriptor: Rule.ReportDescriptor): void {
                    const coerced =
                        'node' in descriptor ? coercedOperand(descriptor.node as EsTreeNodeType) : undefined;
                    if(coerced !== undefined && isAlready(coerced.operand, coerced.flags)) return;
                    context.report(descriptor);
                },
            },
        }) as typeof context;
        return coreNoImplicitCoercion.create(filteringContext);
    },
};
