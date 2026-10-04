/*
 * Require Await — ESLint's core `require-await`, taught the contract exemption cohere makes
 *
 * The core rule reports an `async` function with no `await`. cohere's port does too, except where the
 * position the function is written into declares a type that demands a promise: a collector in a map typed
 * `=> Promise<...>`, a test double for a dependency whose real implementation awaits, a method satisfying
 * an interface whose member returns a promise. There the keyword is the contract, and removing it, which
 * is all the finding can ask for, would break the assignment (cohere's core/require_await.md, the ruling
 * recorded there). ESLint judges one function at a time and cannot see the position, so on ahra it
 * reported 92 such functions that cohere does not, every one of them this exemption (#cn8sthd).
 *
 * This rule runs the core rule's own implementation and drops a report only where the exemption holds,
 * asked of the checker exactly as cohere asks it (`requireAwaitSatisfiesPromiseContract` in cohere's
 * require_await.go, whose functions are named alike below). The core rule is turned off beside it, and
 * the engine parity check pairs this rule with cohere's `require-await`, so one ruling reads the same in
 * both engines.
 *
 * Without type information it exempts nothing and reports exactly what the core rule reports.
 */

// Dependencies - Third-party
import * as EsLintUseAtYourOwnRisk from 'eslint/use-at-your-own-risk';
import * as TypeScript from 'typescript';

// Dependencies - Types
import type { Rule } from 'eslint';

// Whether a value is a rule module: something with a `create` that ESLint can run
function isRuleModule(value: unknown): value is Rule.RuleModule {
    return value instanceof Object && 'create' in value && typeof value.create === 'function';
}

/*
 * The core rule, refused at load if ESLint stops shipping it under this name, since a missing rule would
 * leave this one silently reporting nothing. ESLint offers no other way to reach a core rule's
 * implementation than its `builtinRules` map, which typescript-eslint's own extension rules read too.
 *
 * Read by name off the module and checked, rather than imported by name, because the map is marked
 * deprecated in some ESLint releases and not others: a suppression for that warning is needed in one
 * consumer and reported as unused in the next (api's ESLint, #cn8sthd). Reading it this way names no
 * deprecated symbol, so it reads the same under every release.
 */
const builtinRules: unknown = Reflect.get(EsLintUseAtYourOwnRisk, 'builtinRules');
const coreRequireAwait: unknown = builtinRules instanceof Map ? builtinRules.get('require-await') : undefined;
if(!isRuleModule(coreRequireAwait)) {
    throw new Error('ESLint has no core rule named require-await, so nexus/require-await has nothing to run');
}

// The parts of each type in a union, or the type alone
function unionTypeParts(type: TypeScript.Type): TypeScript.Type[] {
    return type.isUnion() ? type.types : [type];
}

// Whether a parameter takes a callable, reading a rest parameter's element type
function isCallback(checker: TypeScript.TypeChecker, parameter: TypeScript.Symbol, node: TypeScript.Node): boolean {
    let type: TypeScript.Type | undefined = checker.getApparentType(checker.getTypeOfSymbolAtLocation(parameter, node));
    const declaration = parameter.valueDeclaration;
    if(declaration !== undefined && TypeScript.isParameter(declaration) && declaration.dotDotDotToken !== undefined) {
        type = checker.getIndexTypeOfType(type, TypeScript.IndexKind.Number);
        if(type === undefined) return false;
    }
    return unionTypeParts(type).some(function(part) {
        return checker.getSignaturesOfType(part, TypeScript.SignatureKind.Call).length > 0;
    });
}

/*
 * ts-api-utils' `isThenableType`, which cohere's `IsThenableType` ports: some part of the apparent type
 * has a `then` member whose call signature takes a callback first
 */
function isThenableType(checker: TypeScript.TypeChecker, node: TypeScript.Node, type: TypeScript.Type): boolean {
    for(const part of unionTypeParts(checker.getApparentType(type))) {
        const then = checker.getPropertyOfType(part, 'then');
        if(then === undefined) continue;
        for(const thenPart of unionTypeParts(checker.getTypeOfSymbolAtLocation(then, node))) {
            for(const signature of checker.getSignaturesOfType(thenPart, TypeScript.SignatureKind.Call)) {
                const [firstParameter] = signature.getParameters();
                if(firstParameter !== undefined && isCallback(checker, firstParameter, node)) return true;
            }
        }
    }
    return false;
}

// Whether a type is a tuple, which is a type reference whose arguments are its elements
function isTupleTypeReference(
    checker: TypeScript.TypeChecker,
    type: TypeScript.Type,
): type is TypeScript.TypeReference {
    return checker.isTupleType(type) && 'target' in type;
}

// The nearest function-like ancestor, TypeScript's internal `getContainingFunction`
function containingFunctionOf(node: TypeScript.Node): TypeScript.SignatureDeclaration | undefined {
    for(let current = node.parent; current !== undefined; current = current.parent) {
        if(TypeScript.isFunctionLike(current)) return current;
    }
    return undefined;
}

// Whether a value read off the parser services is the TypeScript program typescript-eslint attaches
function isTypeScriptProgram(value: unknown): value is TypeScript.Program {
    return value instanceof Object && 'getTypeChecker' in value && typeof value.getTypeChecker === 'function';
}

// Whether a value read from typescript-eslint's node map is a TypeScript node
function isTypeScriptNode(value: unknown): value is TypeScript.Node {
    return value instanceof Object && 'kind' in value && typeof value.kind === 'number' && 'parent' in value;
}

// The types standing in for each of a generic signature's type parameters, fixed by something other than
// the argument being judged
type SubstitutionsType = Map<TypeScript.Type, TypeScript.Type[]>;

// Each type split into its union parts, with a substituted type parameter replaced by its stand-ins
function expandTypes(types: TypeScript.Type[], substitutions: SubstitutionsType): TypeScript.Type[] {
    const expanded: TypeScript.Type[] = [];
    for(const type of types) {
        for(const part of unionTypeParts(type)) {
            const standIns = substitutions.get(part);
            if(standIns === undefined) {
                expanded.push(part);
                continue;
            }
            for(const standIn of standIns) expanded.push(...unionTypeParts(standIn));
        }
    }
    return expanded;
}

/*
 * Whether every call signature the position's types offer returns a thenable in every branch of its
 * return type. A position declared `T | Promise<T>` accepts either, so the keyword is optional there and
 * the finding stands, and a position offering no signature demands nothing
 */
function typesDemandPromise(
    checker: TypeScript.TypeChecker,
    node: TypeScript.Node,
    types: TypeScript.Type[],
    substitutions: SubstitutionsType,
): boolean {
    let sawSignature = false;
    for(const part of expandTypes(types, substitutions)) {
        for(const signature of checker.getSignaturesOfType(part, TypeScript.SignatureKind.Call)) {
            sawSignature = true;
            const returnParts = expandTypes([checker.getReturnTypeOfSignature(signature)], substitutions);
            for(const returnPart of returnParts) {
                if(!isThenableType(checker, node, returnPart)) return false;
            }
        }
    }
    return sawSignature;
}

// One step a contextual type takes from a container down to a child
type ContextStepType = { kind: 'Property'; name: string } | { kind: 'Element'; index: number } | { kind: 'Return' };

// A property name's text, for the names a step can follow
function propertyNameText(name: TypeScript.PropertyName): string | undefined {
    if(TypeScript.isIdentifier(name) || TypeScript.isStringLiteral(name) || TypeScript.isNumericLiteral(name)) {
        return name.text;
    }
    return undefined;
}

/*
 * Whether a function's returned expression is typed by the function's contextual signature: a function
 * expression or arrow with no declared return type that is neither async nor a generator
 */
function returnTakesContextualType(node: TypeScript.Node): boolean {
    if(!TypeScript.isFunctionExpression(node) && !TypeScript.isArrowFunction(node)) return false;
    if(node.type !== undefined) return false;
    if(
        node.modifiers?.some(function(modifier) {
            return modifier.kind === TypeScript.SyntaxKind.AsyncKeyword;
        })
    ) {
        return false;
    }
    return !(TypeScript.isFunctionExpression(node) && node.asteriskToken !== undefined);
}

// The type a signature declares for the argument at an index, reading a rest parameter's element type
function parameterTypeAt(
    checker: TypeScript.TypeChecker,
    signature: TypeScript.Signature,
    index: number,
): TypeScript.Type | undefined {
    const parameters = signature.getParameters();
    const declaration = signature.getDeclaration();
    const lastParameter = parameters.at(-1);
    if(TypeScript.hasRestParameter(declaration) && lastParameter !== undefined && index >= parameters.length - 1) {
        return checker.getIndexTypeOfType(checker.getTypeOfSymbol(lastParameter), TypeScript.IndexKind.Number);
    }
    const parameter = parameters[index];
    return parameter === undefined ? undefined : checker.getTypeOfSymbol(parameter);
}

/*
 * For each of the declared signature's type parameters, the types that fix it independently of the
 * argument being judged: another argument whose declared type is exactly the parameter, and a typed
 * position the call sits in when its declared return type is exactly the parameter
 */
function typeParameterStandIns(
    checker: TypeScript.TypeChecker,
    call: TypeScript.CallExpression | TypeScript.NewExpression,
    resolved: TypeScript.Signature,
    declared: TypeScript.Signature,
    argumentIndex: number,
): SubstitutionsType {
    const substitutions: SubstitutionsType = new Map();
    const typeParameters: TypeScript.Type[] = declared.getTypeParameters() ?? [];
    const declaredParameters = declared.getParameters();
    const resolvedParameters = resolved.getParameters();
    const hasRest = TypeScript.hasRestParameter(declared.getDeclaration());

    (call.arguments ?? []).forEach(function(_argument, index) {
        if(index === argumentIndex || index >= declaredParameters.length || index >= resolvedParameters.length) return;
        if(hasRest && index >= declaredParameters.length - 1) return;
        const declaredParameter = declaredParameters[index];
        const resolvedParameter = resolvedParameters[index];
        if(declaredParameter === undefined || resolvedParameter === undefined) return;
        const declaredType = checker.getTypeOfSymbol(declaredParameter);
        if(!typeParameters.includes(declaredType)) return;
        substitutions.set(declaredType, [
            ...(substitutions.get(declaredType) ?? []),
            checker.getTypeOfSymbol(resolvedParameter),
        ]);
    });

    const declaredReturn = checker.getReturnTypeOfSignature(declared);
    if(typeParameters.includes(declaredReturn)) {
        const positionType = checker.getContextualType(call);
        if(positionType !== undefined) {
            substitutions.set(declaredReturn, [...(substitutions.get(declaredReturn) ?? []), positionType]);
        }
    }
    return substitutions;
}

// One step down from a container's types to a child's
function applyContextStep(
    checker: TypeScript.TypeChecker,
    types: TypeScript.Type[],
    step: ContextStepType,
): TypeScript.Type[] {
    const next: TypeScript.Type[] = [];
    for(const part of types) {
        if(step.kind === 'Property') {
            const property = checker.getPropertyOfType(part, step.name);
            if(property !== undefined) {
                next.push(checker.getTypeOfSymbol(property));
                continue;
            }
            const indexed = checker.getIndexTypeOfType(part, TypeScript.IndexKind.String);
            if(indexed !== undefined) next.push(indexed);
        }
        else if(step.kind === 'Element') {
            if(isTupleTypeReference(checker, part)) {
                const element = checker.getTypeArguments(part)[step.index];
                if(element !== undefined) next.push(element);
                continue;
            }
            const indexed = checker.getIndexTypeOfType(part, TypeScript.IndexKind.Number);
            if(indexed !== undefined) next.push(indexed);
        }
        else {
            for(const signature of checker.getSignaturesOfType(part, TypeScript.SignatureKind.Call)) {
                next.push(checker.getReturnTypeOfSignature(signature));
            }
        }
    }
    return next;
}

// The steps replayed over the parameter type a generic call declares at the argument's position
function demandFromGenericCall(
    checker: TypeScript.TypeChecker,
    call: TypeScript.CallExpression | TypeScript.NewExpression,
    argument: TypeScript.Node,
    steps: ContextStepType[],
): { types: TypeScript.Type[]; substitutions: SubstitutionsType } | undefined {
    // Explicit type arguments are written by the author, so nothing was inferred from this function
    if(call.typeArguments !== undefined && call.typeArguments.length > 0) return undefined;

    const callArguments = call.arguments ?? TypeScript.factory.createNodeArray<TypeScript.Expression>();
    let argumentIndex = -1;
    for(const [index, candidate] of callArguments.entries()) {
        if(candidate === argument) {
            argumentIndex = index;
            break;
        }
        if(TypeScript.isSpreadElement(candidate)) return undefined;
    }
    // The callee, not an argument
    if(argumentIndex < 0) return undefined;

    const resolved = checker.getResolvedSignature(call);
    const declaration = resolved?.getDeclaration();
    if(resolved === undefined || declaration === undefined) return undefined;
    // The signature as declared, before this call instantiated it
    const declared = checker.getSignatureFromDeclaration(declaration);
    if(declared === undefined || (declared.getTypeParameters() ?? []).length === 0) return undefined;

    const parameterType = parameterTypeAt(checker, declared, argumentIndex);
    if(parameterType === undefined) return undefined;

    const substitutions = typeParameterStandIns(checker, call, resolved, declared, argumentIndex);
    let types = [parameterType];
    for(const step of [...steps].reverse()) {
        types = applyContextStep(checker, expandTypes(types, substitutions), step);
    }
    return { types, substitutions };
}

/*
 * The type a generic call declares for the position this function is written into, when the position's
 * contextual type comes from a generic call. After inference `[1, 2].map(async (n) => n)` resolves `U` to
 * `Promise<number>` from this very callback, so the inferred contextual type appears to demand the promise
 * the callback produced; replaying the declared parameter type asks what the call demands of it instead.
 * Undefined when the position is not inside a generic call, or the walk meets a shape it does not model
 */
function declaredGenericDemand(
    checker: TypeScript.TypeChecker,
    node: TypeScript.Node,
): { types: TypeScript.Type[]; substitutions: SubstitutionsType } | undefined {
    const steps: ContextStepType[] = [];
    let current: TypeScript.Node = node;

    if(TypeScript.isMethodDeclaration(node)) {
        // An object literal's method takes its contextual type from the literal, by name. A class method
        // is not in a call, and its contract comes from the heritage clause instead
        const object = node.parent;
        if(!TypeScript.isObjectLiteralExpression(object)) return undefined;
        const name = propertyNameText(node.name);
        if(name === undefined) return undefined;
        steps.push({ kind: 'Property', name });
        current = object;
    }

    for(;;) {
        if(TypeScript.isParenthesizedExpression(current.parent)) {
            // A parenthesis hands its contextual type straight through
            current = current.parent;
        }
        else if(TypeScript.isConditionalExpression(current.parent)) {
            if(current.parent.whenTrue !== current && current.parent.whenFalse !== current) return undefined;
            current = current.parent;
        }
        else if(TypeScript.isBinaryExpression(current.parent)) {
            // `a || b` and `a ?? b` give both operands the expression's contextual type
            const operator = current.parent.operatorToken.kind;
            if(
                operator !== TypeScript.SyntaxKind.BarBarToken &&
                operator !== TypeScript.SyntaxKind.QuestionQuestionToken
            ) {
                return undefined;
            }
            current = current.parent;
        }
        else if(TypeScript.isPropertyAssignment(current.parent)) {
            if(current.parent.initializer !== current) return undefined;
            const name = propertyNameText(current.parent.name);
            if(name === undefined) return undefined;
            steps.push({ kind: 'Property', name });
            current = current.parent.parent;
        }
        else if(TypeScript.isArrayLiteralExpression(current.parent)) {
            let index = -1;
            for(const [elementIndex, element] of current.parent.elements.entries()) {
                if(element === current) {
                    index = elementIndex;
                    break;
                }
                // A spread before this element moves its position by an amount the syntax does not state
                if(TypeScript.isSpreadElement(element)) return undefined;
            }
            if(index < 0) return undefined;
            steps.push({ kind: 'Element', index });
            current = current.parent;
        }
        else if(TypeScript.isReturnStatement(current.parent)) {
            const containingFunction = containingFunctionOf(current.parent);
            if(containingFunction === undefined || !returnTakesContextualType(containingFunction)) return undefined;
            steps.push({ kind: 'Return' });
            current = containingFunction;
        }
        else if(TypeScript.isArrowFunction(current.parent)) {
            if(current.parent.body !== current || !returnTakesContextualType(current.parent)) return undefined;
            steps.push({ kind: 'Return' });
            current = current.parent;
        }
        else if(TypeScript.isCallExpression(current.parent) || TypeScript.isNewExpression(current.parent)) {
            return demandFromGenericCall(checker, current.parent, current, steps);
        }
        else {
            return undefined;
        }
    }
}

/*
 * The type a class's implemented or extended types declare for this method, since a class method has no
 * contextual type of its own: `class CoinbaseAdapter implements FinanceAdapterInterface` puts the contract
 * on the class
 */
function heritageMemberType(checker: TypeScript.TypeChecker, node: TypeScript.Node): TypeScript.Type | undefined {
    if(!TypeScript.isMethodDeclaration(node) || !TypeScript.isIdentifier(node.name)) return undefined;
    const isStatic = node.modifiers?.some(function(modifier) {
        return modifier.kind === TypeScript.SyntaxKind.StaticKeyword;
    });
    if(isStatic === true) return undefined;
    const owner = node.parent;
    if(!TypeScript.isClassLike(owner)) return undefined;

    for(const clause of owner.heritageClauses ?? []) {
        for(const typeNode of clause.types) {
            const member = checker.getPropertyOfType(checker.getTypeAtLocation(typeNode), node.name.text);
            if(member !== undefined) return checker.getTypeOfSymbolAtLocation(member, node);
        }
    }
    return undefined;
}

/*
 * Whether this function's `async` is required by the contract it is written into: the position has a
 * type, and every call signature that type offers returns a thenable
 */
function satisfiesPromiseContract(checker: TypeScript.TypeChecker, node: TypeScript.Node): boolean {
    const genericDemand = declaredGenericDemand(checker, node);
    if(genericDemand !== undefined) {
        return typesDemandPromise(checker, node, genericDemand.types, genericDemand.substitutions);
    }
    const contextualType =
        (TypeScript.isFunctionExpression(node) || TypeScript.isArrowFunction(node)
            ? checker.getContextualType(node)
            : undefined) ?? heritageMemberType(checker, node);
    if(contextualType === undefined) return false;
    return typesDemandPromise(checker, node, [contextualType], new Map());
}

// The core rule, with each report dropped whose function is written into a promise contract
export const RequireAwaitRule: Rule.RuleModule = {
    meta: coreRequireAwait.meta,
    create: function(context) {
        const services: unknown = context.sourceCode.parserServices;
        const program: unknown = services instanceof Object && 'program' in services ? services.program : undefined;
        const nodeMap: unknown =
            services instanceof Object && 'esTreeNodeToTSNodeMap' in services
                ? services.esTreeNodeToTSNodeMap
                : undefined;
        // typescript-estree keeps the node map as a WeakMap, keyed by ESTree node
        if(!isTypeScriptProgram(program) || !(nodeMap instanceof WeakMap)) {
            return coreRequireAwait.create(context);
        }
        const checker = program.getTypeChecker();

        // ESLint freezes the context, so the override sits on an object that inherits from it, as
        // NexusTypeScriptEsLintPlugin's wrappers do; a Proxy may not hand back a different frozen property
        const filteringContext = Object.create(context, {
            report: {
                value: function(descriptor: Rule.ReportDescriptor): void {
                    const node: unknown = 'node' in descriptor ? nodeMap.get(descriptor.node) : undefined;
                    if(isTypeScriptNode(node) && satisfiesPromiseContract(checker, node)) return;
                    context.report(descriptor);
                },
            },
        }) as typeof context;
        return coreRequireAwait.create(filteringContext);
    },
};
