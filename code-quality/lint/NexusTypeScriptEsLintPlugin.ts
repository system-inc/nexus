/*
 * typescript-eslint's plugin, with five of its rules taught where cohere decides differently by ruling.
 *
 * A `declare` field emits nothing at runtime. Its job is to make a type nominal, as Base's
 * `declare private readonly __brand: MessageType` ties a binding to its message type, so nothing reading
 * it is the design rather than dead weight. cohere does not report it under
 * `@typescript-eslint/no-unused-private-class-members` (cohere 73c26973), nor a class type parameter whose
 * use is that field's type under `@typescript-eslint/no-unnecessary-type-parameters` (cohere 9dc3c06b).
 * typescript-eslint reports both. That is a difference in what the engines decide, which the parity check
 * cannot see, since both run the rule (#jzhxc0y).
 *
 * Two more follow cohere's rulings the same way (#cn8sthd). `@typescript-eslint/no-misused-spread` reports
 * no string spread, by Kirk's ruling of 2026-10-01: spread is the correct code-point iteration, and the
 * rule's only repair, `Array.from(text)`, is the same iteration under another name (cohere's
 * no_misused_spread.md). `@typescript-eslint/no-confusing-void-expression` reports an expression typed
 * `void`, not one typed `undefined`: `void` says there is no result, while `undefined` is a value somebody
 * returned on purpose (cohere's no_confusing_void_expression.md). `@typescript-eslint/prefer-nullish-coalescing`
 * reports no `if` it would turn into `??=` inside a function React Compiler compiles, since the compiler
 * refuses `??=` and the whole function goes uncompiled (cohere's prefer_nullish_coalescing.md, #cn8sthd).
 *
 * The rules here run typescript-eslint's own implementation and drop a report only on exactly those
 * shapes, nothing wider. Everything else in the plugin is typescript-eslint's, unchanged.
 *
 * Flat config refuses a second plugin object under one name ("Cannot redefine plugin"), so this plugin
 * has to replace typescript-eslint's everywhere it is registered. A consumer spreads
 * `withNexusTypeScriptEsLintPlugin(TypeScriptEsLint.configs.recommended)` rather than the configs
 * themselves, and registers `NexusTypeScriptEsLintPlugin` wherever it would name the plugin directly.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';
import * as TypeScript from 'typescript';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { childNodes, isNode } from '@nexus/code-quality/lint/utilities/AstWalkingUtilities';
import { isInsideComponentOrHook } from '@nexus/code-quality/lint/utilities/ReactCompilerUtilities';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLintUtilities, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

type RuleModuleType = TypeScriptEsLintUtilities.RuleModule<string, readonly unknown[]>;

// A rule that runs another rule and drops each report whose node, or message, the exemption names
type RuleContextType = Parameters<RuleModuleType['create']>[0];

function ruleWithoutReportsOn(
    rule: RuleModuleType,
    isExempt: (node: TypeScriptEsTree.Node, context: RuleContextType, messageId: string) => boolean,
): RuleModuleType {
    return {
        ...rule,
        create: function(context) {
            const filteringContext = Object.create(context, {
                report: {
                    value: function(descriptor: TypeScriptEsLintUtilities.ReportDescriptor<string>) {
                        if(
                            'node' in descriptor &&
                            isExempt(descriptor.node as TypeScriptEsTree.Node, context, descriptor.messageId)
                        ) {
                            return;
                        }
                        context.report(descriptor);
                    },
                },
            }) as typeof context;
            return rule.create(filteringContext);
        },
    };
}

// True for the name of a `declare` field, which is the node no-unused-private-class-members reports on
export function isDeclareFieldName(node: TypeScriptEsTree.Node): boolean {
    const member = node.parent;
    return member?.type === AST_NODE_TYPES.PropertyDefinition && member.declare && member.key === node;
}

// True when a type annotation references the type parameter of this name
function typeNamesParameter(node: TypeScriptEsTree.Node, parameterName: string): boolean {
    if(
        node.type === AST_NODE_TYPES.TSTypeReference &&
        node.typeName.type === AST_NODE_TYPES.Identifier &&
        node.typeName.name === parameterName
    ) {
        return true;
    }
    if('typeParameters' in node && node.typeParameters?.type === AST_NODE_TYPES.TSTypeParameterDeclaration) {
        const shadows = node.typeParameters.params.some(function(parameter) {
            return parameter.name.name === parameterName;
        });
        if(shadows) return false;
    }
    for(const [key, value] of Object.entries(node)) {
        if(key === 'parent') continue;
        const children = Array.isArray(value) ? value : [value];
        for(const child of children) {
            if(isNode(child) && typeNamesParameter(child, parameterName)) return true;
        }
    }
    return false;
}

// True for a class type parameter used in the type of one of that class's `declare` fields, which is the
// node no-unnecessary-type-parameters reports on. A nested type that declares its own parameter of the same
// name is not read, because a use inside it names that one instead
export function isPhantomBrandParameter(node: TypeScriptEsTree.Node): boolean {
    if(node.type !== AST_NODE_TYPES.TSTypeParameter) return false;
    const owner = node.parent?.parent;
    if(owner?.type !== AST_NODE_TYPES.ClassDeclaration && owner?.type !== AST_NODE_TYPES.ClassExpression) return false;

    const parameterName = node.name.name;
    return owner.body.body.some(function(member) {
        return (
            member.type === AST_NODE_TYPES.PropertyDefinition &&
            member.declare &&
            member.typeAnnotation !== undefined &&
            typeNamesParameter(member.typeAnnotation.typeAnnotation, parameterName)
        );
    });
}

// True when an access only stores into the member and never loads it, cohere's enumeration of the
// write-only shapes: a plain assignment, a compound assignment or an update whose result is discarded, a
// for-in or for-of target, and a destructuring target
function accessOnlyWrites(access: TypeScriptEsTree.Node): boolean {
    if(access.parent === undefined) return false;
    if(access.parent.type === AST_NODE_TYPES.AssignmentExpression) {
        if(access.parent.left !== access) return false;
        return access.parent.operator === '=' || access.parent.parent.type === AST_NODE_TYPES.ExpressionStatement;
    }
    if(access.parent.type === AST_NODE_TYPES.UpdateExpression) {
        return access.parent.parent.type === AST_NODE_TYPES.ExpressionStatement;
    }
    if(access.parent.type === AST_NODE_TYPES.ForInStatement || access.parent.type === AST_NODE_TYPES.ForOfStatement) {
        return access.parent.left === access;
    }
    if(access.parent.type === AST_NODE_TYPES.ArrayPattern || access.parent.type === AST_NODE_TYPES.RestElement) {
        return true;
    }
    if(access.parent.type === AST_NODE_TYPES.AssignmentPattern) {
        return access.parent.left === access;
    }
    if(access.parent.type === AST_NODE_TYPES.Property) {
        return access.parent.value === access && access.parent.parent.type === AST_NODE_TYPES.ObjectPattern;
    }
    return false;
}

/*
 * True for the name of a private member that its own class body reads through a receiver other than
 * `this`, as `rounded.toFixedPointStringPadded(places)` inside Decimal reads Decimal's own private method.
 * The language allows it, and it is a use. typescript-eslint reads a receiver's class from syntax, a
 * `this`, a `const self = this` or an annotation naming the class, so a receiver whose type is inferred
 * goes uncounted. cohere counts any receiver the checker resolves to this member anywhere inside the
 * declaring class's body, a nested class included, and this asks the same. Without type information it
 * cannot resolve a receiver and exempts nothing
 */
function isReadThroughAnotherReceiver(node: TypeScriptEsTree.Node, context: RuleContextType): boolean {
    const member = node.parent;
    if(
        (member?.type !== AST_NODE_TYPES.PropertyDefinition && member?.type !== AST_NODE_TYPES.MethodDefinition) ||
        member.key !== node ||
        node.type !== AST_NODE_TYPES.Identifier
    ) {
        return false;
    }
    const classBody = member.parent;
    const services = context.sourceCode.parserServices;
    if(
        classBody.type !== AST_NODE_TYPES.ClassBody ||
        services?.program === undefined ||
        services.program === null ||
        services.esTreeNodeToTSNodeMap === undefined
    ) {
        return false;
    }
    const checker = services.program.getTypeChecker();
    // Compared by declaration, as cohere compares: a field read through an instance can resolve to a
    // symbol object other than the declaration's own while naming the same declaration
    const memberDeclaration = services.esTreeNodeToTSNodeMap.get(member);

    const memberName = node.name;
    // Walked with a stack in this scope rather than a nested function, so the guard above still narrows
    // services here. Any order will do: the question is whether some node reads the member
    const pending = childNodes(classBody);
    for(let current = pending.pop(); current !== undefined; current = pending.pop()) {
        if(
            current.type === AST_NODE_TYPES.MemberExpression &&
            !current.computed &&
            current.object.type !== AST_NODE_TYPES.ThisExpression &&
            current.property.type === AST_NODE_TYPES.Identifier &&
            current.property.name === memberName &&
            !accessOnlyWrites(current) &&
            (
                checker.getSymbolAtLocation(services.esTreeNodeToTSNodeMap.get(current.property))?.declarations ?? []
            ).includes(memberDeclaration)
        ) {
            return true;
        }
        pending.push(...childNodes(current));
    }
    return false;
}

// True for an expression that carries no data, read through `as`, `<T>`, `!` and `satisfies`, as cohere's
// yieldsNoValue does: null, undefined or a void expression
function yieldsNoValue(expression: TypeScriptEsTree.Node): boolean {
    let current = expression;
    while(
        current.type === AST_NODE_TYPES.TSAsExpression ||
        current.type === AST_NODE_TYPES.TSTypeAssertion ||
        current.type === AST_NODE_TYPES.TSNonNullExpression ||
        current.type === AST_NODE_TYPES.TSSatisfiesExpression
    ) {
        current = current.expression;
    }
    if(current.type === AST_NODE_TYPES.Literal) return current.value === null && current.raw === 'null';
    if(current.type === AST_NODE_TYPES.UnaryExpression) return current.operator === 'void';
    return current.type === AST_NODE_TYPES.Identifier && current.name === 'undefined';
}

// True when a function's body can only hand back null, undefined or nothing: an expression body that
// yields no value, or a block whose every return does, not counting returns inside nested functions or
// classes. No body at all, a function type or a declaration, has nothing to read and counts as true
function bodyNeverYieldsAValue(body: TypeScriptEsTree.Node | null | undefined): boolean {
    if(body === null || body === undefined) return true;
    if(body.type !== AST_NODE_TYPES.BlockStatement) return yieldsNoValue(body);
    function yieldsValue(current: TypeScriptEsTree.Node): boolean {
        if(
            current.type === AST_NODE_TYPES.FunctionDeclaration ||
            current.type === AST_NODE_TYPES.FunctionExpression ||
            current.type === AST_NODE_TYPES.ArrowFunctionExpression ||
            current.type === AST_NODE_TYPES.ClassDeclaration ||
            current.type === AST_NODE_TYPES.ClassExpression
        ) {
            return false;
        }
        if(current.type === AST_NODE_TYPES.ReturnStatement) {
            return current.argument !== null && !yieldsNoValue(current.argument);
        }
        return childNodes(current).some(yieldsValue);
    }
    return !childNodes(body).some(yieldsValue);
}

const witnessOwnerTypes = new Set<string>([
    AST_NODE_TYPES.FunctionDeclaration,
    AST_NODE_TYPES.FunctionExpression,
    AST_NODE_TYPES.ArrowFunctionExpression,
    AST_NODE_TYPES.TSDeclareFunction,
    AST_NODE_TYPES.TSFunctionType,
    AST_NODE_TYPES.TSConstructorType,
    AST_NODE_TYPES.TSCallSignatureDeclaration,
    AST_NODE_TYPES.TSConstructSignatureDeclaration,
]);

/*
 * True for a type parameter that is a witness rather than a hidden cast, cohere's ruling of 2026-10-01 as
 * narrowed on 2026-10-02 (isTypeWitnessParameter in cohere's no_unnecessary_type_parameters.go). Its owner
 * is a function or function type that is not a method and takes no value parameters, `this` counting as
 * one; its body, if it has one, never yields a value; and the parameter is referenced only inside the
 * return type. `typeOnly<Shape>(): Shape` returning null is one, and so is each `<T>() => T extends L ? 1
 * : 2` in the exact type-equality idiom
 */
function isTypeWitnessParameter(node: TypeScriptEsTree.Node): boolean {
    if(node.type !== AST_NODE_TYPES.TSTypeParameter) return false;
    const owner = node.parent?.parent;
    if(owner === undefined || !witnessOwnerTypes.has(owner.type)) return false;
    const ownerParent = owner.parent;
    if(
        ownerParent?.type === AST_NODE_TYPES.MethodDefinition ||
        ownerParent?.type === AST_NODE_TYPES.TSAbstractMethodDefinition ||
        (ownerParent?.type === AST_NODE_TYPES.Property && ownerParent.method)
    ) {
        return false;
    }
    if(!('params' in owner) || owner.params.length > 0) return false;
    const returnType = 'returnType' in owner ? owner.returnType : undefined;
    if(returnType === undefined || returnType === null) return false;
    const body = 'body' in owner ? owner.body : undefined;
    if(!bodyNeverYieldsAValue(body as TypeScriptEsTree.Node | null | undefined)) return false;

    const parameterName = node.name.name;
    let insideReturn = false;
    let outsideReturn = false;
    function visit(current: TypeScriptEsTree.Node, withinReturn: boolean): void {
        if(current === body) return;
        if(
            'typeParameters' in current &&
            current !== owner &&
            current.typeParameters?.type === AST_NODE_TYPES.TSTypeParameterDeclaration
        ) {
            const shadows = current.typeParameters.params.some(function(parameter) {
                return parameter.name.name === parameterName;
            });
            if(shadows) return;
        }
        if(
            current.type === AST_NODE_TYPES.TSTypeReference &&
            current.typeName.type === AST_NODE_TYPES.Identifier &&
            current.typeName.name === parameterName
        ) {
            if(withinReturn) insideReturn = true;
            else outsideReturn = true;
        }
        for(const child of childNodes(current)) {
            visit(child, withinReturn || child === returnType);
        }
    }
    visit(owner, false);
    return insideReturn && !outsideReturn;
}

/*
 * True for an expression typed `undefined` rather than `void`, which is the node no-confusing-void-expression
 * reports on. The rule asks for `TypeFlags.VoidLike`, void or undefined, of the expression's constrained
 * type; cohere asks for `TypeFlags.Void` alone, so a report whose type carries no Void flag is one cohere
 * does not make. Without type information it cannot read the type and exempts nothing
 */
function isUndefinedNotVoid(node: TypeScriptEsTree.Node, context: RuleContextType): boolean {
    const services = context.sourceCode.parserServices;
    if(services?.program === undefined || services.program === null || services.esTreeNodeToTSNodeMap === undefined) {
        return false;
    }
    const checker = services.program.getTypeChecker();
    // The constrained type, as typescript-eslint's getConstrainedTypeAtLocation reads it
    const type = checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));
    const constrainedType = checker.getBaseConstraintOfType(type) ?? type;
    return (constrainedType.flags & TypeScript.TypeFlags.Void) === 0;
}

// typescript-eslint types its plugin loosely for compatibility, without its rules, so they are read here
const typeScriptEsLintRules: Record<string, RuleModuleType> =
    'rules' in TypeScriptEsLint.plugin ? (TypeScriptEsLint.plugin.rules as Record<string, RuleModuleType>) : {};

// The rule typescript-eslint ships under this name, refusing at load if a release has renamed it, since
// a missing rule would otherwise leave its configured severity silently doing nothing
function typeScriptEsLintRule(name: string): RuleModuleType {
    const rule = typeScriptEsLintRules[name];
    if(rule === undefined) {
        throw new Error(`typescript-eslint has no rule named ${name}, so NexusTypeScriptEsLintPlugin cannot wrap it`);
    }
    return rule;
}

// typescript-eslint's plugin, with five rules taught cohere's rulings
export const NexusTypeScriptEsLintPlugin = {
    ...TypeScriptEsLint.plugin,
    rules: {
        ...typeScriptEsLintRules,
        'no-unused-private-class-members': ruleWithoutReportsOn(
            typeScriptEsLintRule('no-unused-private-class-members'),
            function(node, context) {
                return isDeclareFieldName(node) || isReadThroughAnotherReceiver(node, context);
            },
        ),
        'no-unnecessary-type-parameters': ruleWithoutReportsOn(
            typeScriptEsLintRule('no-unnecessary-type-parameters'),
            function(node) {
                return isPhantomBrandParameter(node) || isTypeWitnessParameter(node);
            },
        ),
        'no-misused-spread': ruleWithoutReportsOn(
            typeScriptEsLintRule('no-misused-spread'),
            function(node, context, messageId) {
                return messageId === 'noStringSpread';
            },
        ),
        'prefer-nullish-coalescing': ruleWithoutReportsOn(
            typeScriptEsLintRule('prefer-nullish-coalescing'),
            function(node, context, messageId) {
                return messageId === 'preferNullishOverAssignment' && isInsideComponentOrHook(node);
            },
        ),
        'no-confusing-void-expression': ruleWithoutReportsOn(
            typeScriptEsLintRule('no-confusing-void-expression'),
            function(node, context) {
                return isUndefinedNotVoid(node, context);
            },
        ),
    },
};

// True for a plugins map that registers typescript-eslint's plugin
function hasTypeScriptEsLintPlugin(plugins: unknown): plugins is Record<string, unknown> {
    return typeof plugins === 'object' && plugins !== null && '@typescript-eslint' in plugins;
}

// typescript-eslint's configs with this plugin in place of its own, wherever one registers it
export function withNexusTypeScriptEsLintPlugin<ConfigurationType extends object>(
    configurations: readonly ConfigurationType[],
): ConfigurationType[] {
    return configurations.map(function(configuration) {
        if(!('plugins' in configuration) || !hasTypeScriptEsLintPlugin(configuration.plugins)) return configuration;
        return {
            ...configuration,
            plugins: { ...configuration.plugins, '@typescript-eslint': NexusTypeScriptEsLintPlugin },
        };
    });
}
