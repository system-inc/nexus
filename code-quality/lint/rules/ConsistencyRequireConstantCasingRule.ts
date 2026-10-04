/*
 * Consistency — Require Constant Casing
 * Enforces the mapping between a constant's casing and what it is:
 *   - `export const X` holding a value must be PascalCase
 *   - a file-local `const x` must be camelCase
 *   - a constant holding a class instance or a function is camelCase whatever its reach
 *
 * The third clause is where casing stops meaning reach and starts meaning kind. PascalCase is the
 * older, louder signal for "this is a type," so a PascalCase name on an instance reads as its class
 * and quietly lies: `IncantationsStore` looks like the class, while the class is actually
 * `AhraOsIncantationsStore`. An instance is a thing that acts, and `incantationsStore.findById()`
 * says so at the call site.
 *
 * Built-in containers are the exception, because they hold rather than act. `new Map()`, `new Set()`
 * and friends are data structures with an access syntax, so an exported one is exported data:
 * `Conversations.get(id)` is a lookup, not an object doing something. Those keep PascalCase.
 *
 * Why: `const` already tells the reader and TypeScript that the value is immutable, so casing is
 * free to carry something else, and the most useful thing it can carry is scope. Read the Go trick:
 * seeing `OrderColumns` at a call site tells you it came from somewhere else, `orderColumns` tells
 * you this file made it. That is provenance without scrolling to the import block, and it is the
 * same instinct as reaching over aliasing and importing from source — the identifier carries its own
 * origin.
 *
 * It also keeps a value and its type spelled the same way. We write string-literal unions in
 * PascalCase (`'Default' | 'Destructive'`), so an exported value that feeds one should not suddenly
 * drop to camelCase across the colon.
 *
 * The failure this catches is a name that lies about its reach. `export const
 * numberAbsentPlaceholder` is importable by anything in the tree while its name says "local, ignore
 * me."
 *
 * SCREAMING_SNAKE_CASE is deliberately not flagged here. It is neither casing, so it would fire, but
 * `consistency-no-screaming-snake-case` already owns that shape with a better message and with the
 * exemptions it needs (`process.env` reads, an allowlist for constants that mirror an external
 * system's grammar). Two rules, no overlap, each sharp at its own failure site.
 *
 * No autofix. The rule knows the casing a name should have, but renaming a binding means updating
 * every reference, and an exported one crosses files the rule cannot see. It also cannot know
 * whether the new name collides with something already in scope. Report, and let the author rename.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES, ESLintUtils as EsLintUtilities, TSESLint as TypeScriptEsLint } from '@typescript-eslint/utils';
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';
import { AnyOrUnknownTypeFlags } from '@nexus/code-quality/lint/utilities/DecoratorTypeUtilities';

// Dependencies - Types
import type { ParserServicesWithTypeInformation, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType =
    'requirePascalCaseExported' | 'requireCamelCaseLocal' | 'requireCamelCaseInstance' | 'requireCamelCaseFunction';

interface RuleOptionsInterface {
    /*
     * Exported names a framework or library reads verbatim, so the spelling is a contract rather
     * than a choice. Next.js reads `runtime` and `dynamic` off a route module; graphql-codegen
     * requires a plugin module to export `plugin`. The rule cannot know which of these apply, so the
     * consumer names them.
     */
    frameworkConstantNames?: string[];
}

/*
 * True when the binding is used as a JSX element name somewhere in its scope.
 *
 * JSX takes the casing slot for its own semantics: `<icon />` is the HTML tag, `<Icon />` is the
 * component. So `const Icon = getColumnIcon(column.type)` must stay PascalCase even though it is
 * file-local, and lowercasing it would not be a rename, it would silently start rendering an unknown
 * HTML element.
 *
 * This resolves the actual binding rather than trusting the file extension, so a PascalCase local in
 * a `.tsx` file that is never rendered is still reported.
 */
function isUsedAsJsxElementName(
    node: TypeScriptEsTree.VariableDeclarator,
    scope: TypeScriptEsLint.Scope.Scope,
): boolean {
    if(node.id.type !== AST_NODE_TYPES.Identifier) return false;

    const variable = scope.variables.find(function(scopeVariable) {
        return scopeVariable.name === (node.id as TypeScriptEsTree.Identifier).name;
    });
    if(!variable) return false;

    return variable.references.some(function(reference) {
        if(!reference.identifier.parent) return false;

        // Rendered directly: `<Icon />`.
        if(
            (reference.identifier.parent.type === AST_NODE_TYPES.JSXOpeningElement ||
                reference.identifier.parent.type === AST_NODE_TYPES.JSXClosingElement) &&
            reference.identifier.parent.name === reference.identifier
        ) {
            return true;
        }

        /*
         * Handed to something else to render: `icon={Icon}`. The binding holds a component rather
         * than a value, and React's convention capitalizes a component wherever it travels, because
         * the receiver will put it in element position where the casing becomes load-bearing again.
         */
        if(
            reference.identifier.parent.type === AST_NODE_TYPES.JSXExpressionContainer &&
            reference.identifier.parent.parent?.type === AST_NODE_TYPES.JSXAttribute
        ) {
            return true;
        }

        return false;
    });
}

/*
 * True when a PascalCase local shadows a camelCase binding it reads in its own initializer.
 *
 * `const ProcessingIcon = processingIcon ?? BrokenCircleIcon` is the standard way a component
 * property becomes a renderable local. The two names differ only in the first letter, and the
 * capital is load-bearing: rename it to camelCase and the declaration references itself.
 */
function shadowsCamelCaseSource(node: TypeScriptEsTree.VariableDeclarator): boolean {
    if(node.id.type !== AST_NODE_TYPES.Identifier) return false;
    if(!node.init) return false;

    const camelCaseName = node.id.name.charAt(0).toLowerCase() + node.id.name.slice(1);
    if(camelCaseName === node.id.name) return false;

    let found = false;
    (function walk(current: TypeScriptEsTree.Node | null | undefined): void {
        if(!current || found) return;
        if(current.type === AST_NODE_TYPES.Identifier && current.name === camelCaseName) {
            found = true;
            return;
        }
        for(const key of Object.keys(current)) {
            if(key === 'parent') continue;
            const value = (current as unknown as Record<string, unknown>)[key];
            if(Array.isArray(value)) {
                for(const item of value) {
                    if(item && typeof item === 'object' && 'type' in item) {
                        walk(item as TypeScriptEsTree.Node);
                    }
                }
            }
            else if(value && typeof value === 'object' && 'type' in value) {
                walk(value as TypeScriptEsTree.Node);
            }
        }
    })(node.init);

    return found;
}

/*
 * True when the initializer produces a React component rather than a plain function.
 *
 * A component is a function, so the function clause would demand camelCase and be wrong: JSX needs
 * the capital, and `React.memo(...)` is how a component is wrapped for identity stability. The tell
 * is the wrapped function's own name — `React.memo(function MenuSearch(...))` names its component in
 * PascalCase, which is the convention asserting what it is.
 *
 * Checked before the function clause, since every component is also function-valued.
 */
/*
 * True when the declaration is annotated as a React component.
 *
 * JSX decides between a component and an intrinsic element by the tag's first letter, so a
 * lowercase name stops being a reference and becomes a literal `<shareblock>` tag. The factory
 * check below catches `memo(...)` and `forwardRef(...)`, but a component can just as well say what
 * it is in its type: `export const ShareBlock: React.FC<Properties> = ...`. Recasing that one
 * produced `<shareBlock />`, which TypeScript then reported as an unknown HTML element.
 *
 * Matched on the annotation's own spelling rather than through the type checker, since the rule
 * runs without type information and every one of these names is written by hand.
 */
function isReactComponentAnnotation(node: TypeScriptEsTree.VariableDeclarator): boolean {
    const annotation = node.id.type === AST_NODE_TYPES.Identifier ? node.id.typeAnnotation?.typeAnnotation : undefined;
    if(!annotation) return false;
    if(annotation.type !== AST_NODE_TYPES.TSTypeReference) return false;

    const componentTypeNames = new Set(['FC', 'FunctionComponent', 'ComponentType', 'VoidFunctionComponent']);

    // `FC<P>` on its own, or `React.FC<P>` reached through the namespace.
    if(annotation.typeName.type === AST_NODE_TYPES.Identifier) return componentTypeNames.has(annotation.typeName.name);

    if(
        annotation.typeName.type === AST_NODE_TYPES.TSQualifiedName &&
        annotation.typeName.right.type === AST_NODE_TYPES.Identifier
    ) {
        return componentTypeNames.has(annotation.typeName.right.name);
    }

    return false;
}

function isReactComponentFactory(initializer: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!initializer) return false;
    if(initializer.type !== AST_NODE_TYPES.CallExpression) return false;

    const calleeName =
        initializer.callee.type === AST_NODE_TYPES.Identifier
            ? initializer.callee.name
            : initializer.callee.type === AST_NODE_TYPES.MemberExpression &&
                initializer.callee.property.type === AST_NODE_TYPES.Identifier
              ? initializer.callee.property.name
              : '';

    if(calleeName !== 'memo' && calleeName !== 'forwardRef' && calleeName !== 'useMemo') return false;

    const firstArgument = initializer.arguments[0];
    if(!firstArgument) return false;

    // `memo(function MenuSearch(...))` — the wrapped function names the component.
    if(firstArgument.type === AST_NODE_TYPES.FunctionExpression && firstArgument.id) {
        return /^[A-Z]/.test(firstArgument.id.name);
    }

    /*
     * `useMemo(function () { return function FormNotice(...) {...} }, [])` — the component is what
     * the factory returns, so read one level deeper.
     */
    if(calleeName === 'useMemo' && firstArgument.type === AST_NODE_TYPES.FunctionExpression) {
        if(firstArgument.body.type !== AST_NODE_TYPES.BlockStatement) return false;

        return firstArgument.body.body.some(function(statement) {
            if(statement.type !== AST_NODE_TYPES.ReturnStatement) return false;
            if(statement.argument?.type !== AST_NODE_TYPES.FunctionExpression) return false;
            if(!statement.argument.id) return false;
            return /^[A-Z]/.test(statement.argument.id.name);
        });
    }

    return false;
}

/*
 * True when the initializer calls a factory whose name says it returns a function.
 *
 * `export const createEsLintRule = EsLintUtilities.RuleCreator(...)` holds a function, but nothing
 * local proves it: the calls all live in other modules, so reading references in this file finds
 * none. Without type information the only remaining evidence is the factory's own name, and a
 * `create*` / `*Creator` / `*Factory` / `make*` name is a strong claim about what comes back.
 *
 * This is a naming heuristic rather than a fact, which is why it is last and narrow. A factory that
 * returns a value rather than a function is still judged on its casing, and the author can say so
 * with a disable comment.
 */
function isFactoryProducedFunction(initializer: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!initializer) return false;
    if(initializer.type !== AST_NODE_TYPES.CallExpression) return false;

    const calleeName =
        initializer.callee.type === AST_NODE_TYPES.Identifier
            ? initializer.callee.name
            : initializer.callee.type === AST_NODE_TYPES.MemberExpression &&
                initializer.callee.property.type === AST_NODE_TYPES.Identifier
              ? initializer.callee.property.name
              : '';

    if(calleeName === '') return false;

    /*
     * `Creator` / `Factory` only. The `create*` / `build*` prefixes were too eager: `buildRegistry()`
     * returns a class instance and `createLocaleMiddleware()` returns a function, and the name alone
     * cannot tell those apart. What can tell them apart is the declared return type, which
     * `isLocallyDeclaredFunctionReturn` reads when the factory lives in the same file.
     */
    return /(Creator|Factory)$/.test(calleeName);
}

/*
 * True when the initializer calls a locally-declared function whose declared return type is itself a
 * function type.
 *
 * This is the evidence-based version of the naming heuristic above. `createLocaleMiddleware(): (request)
 * => Response` returns a function and its constant takes camelCase; `buildRegistry():
 * EventSourceChannelRegistry` returns an instance and belongs to the instance clause. Both are
 * ordinary calls, and only the return type separates them.
 *
 * Resolved within the file, since following an imported factory needs type information this rule does
 * not have.
 */
function isLocallyDeclaredFunctionReturn(
    initializer: TypeScriptEsTree.Expression | null | undefined,
    scope: TypeScriptEsLint.Scope.Scope,
): boolean {
    if(!initializer) return false;
    if(initializer.type !== AST_NODE_TYPES.CallExpression) return false;
    if(initializer.callee.type !== AST_NODE_TYPES.Identifier) return false;

    const factoryName = initializer.callee.name;
    let currentScope: TypeScriptEsLint.Scope.Scope | null = scope;

    while(currentScope) {
        const variable = currentScope.variables.find(function(scopeVariable) {
            return scopeVariable.name === factoryName;
        });

        if(variable) {
            return variable.defs.some(function(definition) {
                if(definition.type !== TypeScriptEsLint.Scope.DefinitionType.FunctionName) return false;

                // An explicit function return type: `(): (request: Request) => Response`.
                if(definition.node.returnType?.typeAnnotation.type === AST_NODE_TYPES.TSFunctionType) return true;

                /*
                 * No annotation, so read what the body returns. A factory that returns a function
                 * expression is returning a function whatever its inferred type says.
                 */
                if(definition.node.returnType) return false;
                if(definition.node.body?.type !== AST_NODE_TYPES.BlockStatement) return false;

                return definition.node.body.body.some(function(statement) {
                    if(statement.type !== AST_NODE_TYPES.ReturnStatement) return false;
                    return (
                        statement.argument?.type === AST_NODE_TYPES.ArrowFunctionExpression ||
                        statement.argument?.type === AST_NODE_TYPES.FunctionExpression
                    );
                });
            });
        }

        currentScope = currentScope.upper;
    }

    return false;
}

// The members of a React element: what `ReactElement` declares and what `JSX.Element` inherits.
const elementMemberNames = ['type', 'props', 'key'];

/*
 * True when a call's return type is, or may be, a React element.
 *
 * Read from the members rather than from the name `ReactElement`, so it holds for `JSX.Element`,
 * which extends it, for the `ReactNode` union a `FunctionComponent` or a `memo` result declares, and
 * for any JSX library typed the same way, without asking where a declaration lives. It only ever
 * withholds the camelCase exemption, so reading it broadly can keep a report and never adds one: the
 * constant then falls through to be judged as data, which is what it was before the checker was
 * asked.
 *
 * A return the checker cannot see, `any` or `unknown`, may be an element. That is what a component's
 * return becomes when the JSX types do not resolve, and counting it as a plain function would tell
 * every `Object.assign(DialogRoot, {...})` in such a file to become camelCase.
 */
function mayReturnAnElement(typeChecker: TypeScript.TypeChecker, returnType: TypeScript.Type): boolean {
    if((returnType.flags & AnyOrUnknownTypeFlags) !== 0) return true;

    const returnTypeParts = returnType.isUnion() ? returnType.types : [returnType];
    return returnTypeParts.some(function(part) {
        if((part.flags & (TypeScript.TypeFlags.Object | TypeScript.TypeFlags.Intersection)) === 0) return false;

        return elementMemberNames.every(function(memberName) {
            return typeChecker.getPropertyOfType(part, memberName) !== undefined;
        });
    });
}

/*
 * True when the constant's type says it holds a function: every part of it, once null and undefined
 * are set aside, can be called and cannot be constructed.
 *
 * `export const connectedGraphQlClient = createGraphQlClient({...})` holds a function, and nothing in
 * its file proves it: the factory is imported and every call is in another module. The rule's other
 * evidence guesses from the factory, by its name or by its declared return type when it lives in the
 * same file, and both guesses miss this line. The constant's own type answers for an imported
 * factory, a local one, an annotation, and a cast alike.
 *
 * It only ever exempts a camelCase name, and never requires one. The type cannot see how the value
 * is used in other files, and a callable applied as `@VerifyEmail` is PascalCase by the decorator's
 * convention, so a PascalCase callable is judged as the constant it may be rather than told to rename.
 *
 * What the type must show, and why each part is there:
 *
 *   - A call signature. That is what "a function" means to the checker, and it is the only thing a
 *     caller of `connectedGraphQlClient(query)` relies on.
 *   - Properties do not disqualify it. `createGraphQlClient`'s result is a callable that also carries
 *     a `requestCapturingSetCookie` method, and a function with a property hung on it is a function.
 *     An object with methods and no call signature is not, and stays a constant.
 *   - No construct signature. A value that can be built with `new` is a constructor, which keeps the
 *     capital every reader expects at `new Decimal(...)`, even when it can also be called.
 *   - Every part of a union. `string | (() => string)` is sometimes a string, so nothing about it is
 *     reliably a function.
 *   - No call that returns a React element. A component is a function too, and JSX needs its capital,
 *     so it is not this clause's business; see `mayReturnAnElement`.
 *
 * `any` and `unknown` have no signatures, so they prove nothing here and the syntactic and usage
 * evidence beside this answers for them.
 *
 * This is the same decision cohere's copy of the rule makes, part for part, so the two engines agree
 * on which constants hold a function.
 */
function holdsAFunctionType(
    parserServices: ParserServicesWithTypeInformation,
    identifier: TypeScriptEsTree.Identifier,
): boolean {
    const typeChecker = parserServices.program.getTypeChecker();
    const nonNullableType = typeChecker.getNonNullableType(parserServices.getTypeAtLocation(identifier));
    const typeParts = nonNullableType.isUnion() ? nonNullableType.types : [nonNullableType];

    return typeParts.every(function(part) {
        const callSignatures = typeChecker.getSignaturesOfType(part, TypeScript.SignatureKind.Call);
        if(callSignatures.length === 0) return false;
        if(typeChecker.getSignaturesOfType(part, TypeScript.SignatureKind.Construct).length > 0) return false;

        return !callSignatures.some(function(signature) {
            return mayReturnAnElement(typeChecker, typeChecker.getReturnTypeOfSignature(signature));
        });
    });
}

/*
 * True when the constant is a singleton whose PascalCase name is already taken by the class it
 * instantiates, as in `export const networkService = new NetworkService()`.
 *
 * The rule's own suggestion is unusable here: renaming to `NetworkService` shadows the class on the
 * very line that calls it, so the code stops compiling. The camelCase name is not a lapse, it is the
 * only spelling available, and the convention it breaks was never reachable.
 *
 * Matched by comparing the declared name against the constructor being called, so this only fires on
 * the exact collision. A singleton named for something other than its class is still judged
 * normally.
 */
/*
 * Built-in constructors whose instances are containers of data rather than objects with behavior.
 *
 * `new Map()` and `new Set()` produce a data structure that happens to be read through methods, so
 * an exported one is exported data and keeps PascalCase. Everything else built with `new` is a class
 * someone here wrote, which is the case that actually acts.
 */
const dataStructureConstructors = new Set([
    'Map',
    'Set',
    'WeakMap',
    'WeakSet',
    'Date',
    'RegExp',
    'Array',
    'Int8Array',
    'Uint8Array',
    'Uint8ClampedArray',
    'Int16Array',
    'Uint16Array',
    'Int32Array',
    'Uint32Array',
    'Float32Array',
    'Float64Array',
    'BigInt64Array',
    'BigUint64Array',
    'ArrayBuffer',
    'SharedArrayBuffer',
    'DataView',
    'URL',
    'URLSearchParams',
    'Headers',
    'TextEncoder',
    'TextDecoder',
    // A boxed string holds one value and acts on nothing; it is here for the classes that extend it (#w26f1b0).
    'String',
]);

/*
 * True when a `new X()` callee's class extends a built-in container, directly or through classes of its
 * own. `class TypedDocumentString extends String` holds one operation's text, so it is data by the same
 * reason `Map` is, and Structure's GraphQL generator exports one instance per operation (#w26f1b0).
 *
 * With type information the class is followed through the checker, so an imported one counts. Without it,
 * only a class this file declares can be read, through scope. A class that cannot be found is not exempt:
 * a missed exemption, never an invented finding. cohere's port reads the same heritage the same two ways.
 */
function constructsAContainer(
    callee: TypeScriptEsTree.Identifier,
    scope: TypeScriptEsLint.Scope.Scope,
    parserServices: ParserServicesWithTypeInformation | null,
): boolean {
    if(parserServices) {
        const typeChecker = parserServices.program.getTypeChecker();
        let symbol = typeChecker.getSymbolAtLocation(parserServices.esTreeNodeToTSNodeMap.get(callee));
        for(let depth = 0; symbol && depth < 16; depth++) {
            if(symbol.flags & TypeScript.SymbolFlags.Alias) symbol = typeChecker.getAliasedSymbol(symbol);
            const classDeclaration = symbol.declarations?.find(function(declaration) {
                return TypeScript.isClassDeclaration(declaration) || TypeScript.isClassExpression(declaration);
            });
            if(!classDeclaration || !TypeScript.isClassLike(classDeclaration)) return false;
            const extendsClause = classDeclaration.heritageClauses?.find(function(clause) {
                return clause.token === TypeScript.SyntaxKind.ExtendsKeyword;
            });
            const base = extendsClause?.types[0]?.expression;
            if(!base || !TypeScript.isIdentifier(base)) return false;
            if(dataStructureConstructors.has(base.text)) return true;
            symbol = typeChecker.getSymbolAtLocation(base);
        }
        return false;
    }

    // The identifier naming the class to read next: the callee, then each class's own superclass.
    let className: TypeScriptEsTree.Identifier = callee;
    for(let depth = 0; depth < 16; depth++) {
        let classDeclaration: TypeScriptEsTree.ClassDeclaration | null = null;
        for(
            let currentScope: TypeScriptEsLint.Scope.Scope | null = scope;
            currentScope && !classDeclaration;
            currentScope = currentScope.upper
        ) {
            const variable = currentScope.set.get(className.name);
            const definition = variable?.defs.find(function(candidate) {
                return candidate.node.type === AST_NODE_TYPES.ClassDeclaration;
            });
            if(definition) classDeclaration = definition.node as TypeScriptEsTree.ClassDeclaration;
        }
        const superClass = classDeclaration?.superClass;
        if(!superClass || superClass.type !== AST_NODE_TYPES.Identifier) return false;
        if(dataStructureConstructors.has(superClass.name)) return true;
        className = superClass;
    }
    return false;
}

/*
 * True when the binding has a declared type that names a class-shaped type.
 *
 * `export const discordClient: Client = ...` and `export const tasksDatabase: TasksSqliteDatabase =
 * ...` both say what they hold right on the declaration, and the annotation is more reliable than
 * anything the initializer can show — the initializer may be a global lookup, a cache read, or a
 * factory imported from another module.
 *
 * A type is read as class-shaped when it is PascalCase and is not one of the built-in containers or
 * a type-suffixed name (`*Type`, `*Interface`, `*Properties`, `*Options`), since our own convention
 * gives those suffixes to shapes rather than to classes.
 */
function hasClassTypeAnnotation(node: TypeScriptEsTree.VariableDeclarator): boolean {
    if(node.id.type !== AST_NODE_TYPES.Identifier) return false;

    const annotation = node.id.typeAnnotation?.typeAnnotation;
    if(!annotation) return false;
    if(annotation.type !== AST_NODE_TYPES.TSTypeReference) return false;
    if(annotation.typeName.type !== AST_NODE_TYPES.Identifier) return false;

    /*
     * The annotation only proves a class when it names one that exists in this program. A generic
     * container like `Record<K, V>` is PascalCase too, and reading that as a class turned every
     * exported lookup table into a false report — 129 of them, all correct as PascalCase data.
     *
     * So require a bare type reference with no type arguments, which is what an instance annotation
     * looks like (`: Client`, `: TasksSqliteDatabase`), and exclude the suffixes our conventions give
     * to shapes rather than to classes.
     *
     * Tested against both `null` and `undefined`, though the declared type admits only `undefined`,
     * because the two parsers spell "absent" differently: `@typescript-eslint/parser` omits the
     * property, while oxlint sets it to `null`. A lone `!== undefined` passed under ESLint and
     * rejected every bare annotation under oxlint, which is how `discordClient` came to be told it
     * should be PascalCase.
     */
    if(annotation.typeArguments !== null && annotation.typeArguments !== undefined) return false;

    /*
     * The annotation alone still cannot tell a class from a type alias for a plain object —
     * `const CollapsibleTransition: Transition = { type: 'spring' }` names a Framer Motion shape, not
     * an instance. An object or array literal on the right is data whatever its annotation says, so
     * the initializer gets the final word.
     */
    if(node.init?.type === AST_NODE_TYPES.ObjectExpression || node.init?.type === AST_NODE_TYPES.ArrayExpression)
        return false;

    const typeName = annotation.typeName.name;
    if(!/^[A-Z]/.test(typeName)) return false;
    if(dataStructureConstructors.has(typeName)) return false;

    return !/(Type|Interface|Properties|Options|Kind|Record)$/.test(typeName);
}

/*
 * True when the binding is called as a function somewhere in its scope.
 *
 * This is the shape no initializer check can see: `const createEsLintRule = RuleCreator(...)` has an
 * ordinary call expression on the right, and only the fact that the result is later *invoked* proves
 * it holds a function. Usage is the evidence, so read the usage.
 *
 * Limited to the declaring scope's references, so a value that is merely passed around stays subject
 * to the casing rule. Only being invoked exempts it.
 */
function isCalledLikeAFunction(
    node: TypeScriptEsTree.VariableDeclarator,
    scope: TypeScriptEsLint.Scope.Scope,
): boolean {
    if(node.id.type !== AST_NODE_TYPES.Identifier) return false;

    const declaredName = node.id.name;
    let currentScope: TypeScriptEsLint.Scope.Scope | null = scope;

    while(currentScope) {
        const variable = currentScope.variables.find(function(scopeVariable) {
            return scopeVariable.name === declaredName;
        });

        if(variable) {
            return variable.references.some(function(reference) {
                if(!reference.identifier.parent) return false;
                return (
                    reference.identifier.parent.type === AST_NODE_TYPES.CallExpression &&
                    reference.identifier.parent.callee === reference.identifier
                );
            });
        }

        currentScope = currentScope.upper;
    }

    return false;
}

/*
 * True when the constant holds an instance of a class written here.
 *
 * This is the "kind beats reach" case: the value is a thing that acts, so it takes camelCase no
 * matter how far it travels. Three shapes reach it:
 *
 *   - the direct `new NetworkService()`
 *   - the resolver `resolveAgentManagerSingleton()` whose declared return type is the class, because
 *     a singleton routed through a function to survive module re-evaluation is still a singleton
 *   - the cached singleton `globalForThing.__thing ?? new Thing()`, which is the same singleton
 *     wearing the guard that keeps it alive across a hot reload
 *
 * The third shape was missing, and its absence was a real defect rather than an omission of taste:
 * `tasksDatabase`, `artDatabase`, and `discordClient` are all class instances the rule intends to
 * exempt, and all three were being told to become PascalCase. That is the rule contradicting its own
 * third clause, and renaming them would have made the names lie about what they hold.
 *
 * Built-in data structures are excluded by `dataStructureConstructors` above.
 */
function isClassInstance(
    node: TypeScriptEsTree.VariableDeclarator,
    scope: TypeScriptEsLint.Scope.Scope,
    parserServices: ParserServicesWithTypeInformation | null,
): boolean {
    if(!node.init) return false;

    /*
     * The cached-singleton form: `globalForThing.__thing ?? new Thing()`.
     *
     * Either side may be the construction, since the guard can be written in either order, so both
     * are checked. Only `??` and `||` qualify: those choose between two values that should be the
     * same kind, whereas `&&` yields the right operand only when the left is truthy and is not a
     * singleton guard.
     */
    if(
        node.init.type === AST_NODE_TYPES.LogicalExpression &&
        (node.init.operator === '??' || node.init.operator === '||')
    ) {
        const operands = [node.init.left, node.init.right];
        return operands.some(function(operand) {
            return isClassInstance(
                { ...node, init: operand } as TypeScriptEsTree.VariableDeclarator,
                scope,
                parserServices,
            );
        });
    }

    // The direct form: `new NetworkService()`.
    if(node.init.type === AST_NODE_TYPES.NewExpression) {
        if(node.init.callee.type !== AST_NODE_TYPES.Identifier) return false;
        if(dataStructureConstructors.has(node.init.callee.name)) return false;
        return !constructsAContainer(node.init.callee, scope, parserServices);
    }

    /*
     * The resolver form: `resolveAgentManagerSingleton()`, whose declared return type names a class.
     * A singleton routed through a function to survive module re-evaluation is still a singleton, so
     * the same reasoning has to reach it. Resolved only within this file, since following an
     * imported factory needs type information this rule does not have.
     */
    if(node.init.type === AST_NODE_TYPES.CallExpression && node.init.callee.type === AST_NODE_TYPES.Identifier) {
        const factoryName = node.init.callee.name;

        let currentScope: TypeScriptEsLint.Scope.Scope | null = scope;
        while(currentScope) {
            const variable = currentScope.variables.find(function(scopeVariable) {
                return scopeVariable.name === factoryName;
            });

            if(variable) {
                return variable.defs.some(function(definition) {
                    if(definition.type !== TypeScriptEsLint.Scope.DefinitionType.FunctionName) return false;

                    const returnType = definition.node.returnType?.typeAnnotation;
                    if(returnType?.type !== AST_NODE_TYPES.TSTypeReference) return false;
                    if(returnType.typeName.type !== AST_NODE_TYPES.Identifier) return false;

                    // A class-shaped return type, excluding the built-in containers.
                    return (
                        /^[A-Z]/.test(returnType.typeName.name) &&
                        !dataStructureConstructors.has(returnType.typeName.name)
                    );
                });
            }

            currentScope = currentScope.upper;
        }
    }

    return false;
}

/*
 * True when the initializer is a dynamic import, as in `const NodeFileSystem = await
 * import('node:fs')`.
 *
 * That is an import wearing a `const`, and `import-require-node-namespace` mandates exactly this
 * PascalCase namespace spelling. Without this check the two rules contradict each other on the same
 * line, which is a defect rather than a preference.
 */
function isDynamicImportBinding(initializer: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!initializer) return false;

    let expression: TypeScriptEsTree.Node = initializer;

    /*
     * Peel the wrappers a dynamic import arrives in. The bare form is `await import('node:fs')`, but
     * a default export is reached as `(await import('better-sqlite3')).default`, which puts a member
     * access outside the await. Both are imports wearing a `const`, and the second one usually holds
     * a constructor — missing it told `Database` to be lowercase while the next line reads `new
     * Database(...)`.
     */
    while(
        expression.type === AST_NODE_TYPES.MemberExpression ||
        expression.type === AST_NODE_TYPES.AwaitExpression ||
        expression.type === AST_NODE_TYPES.ChainExpression ||
        expression.type === AST_NODE_TYPES.TSNonNullExpression
    ) {
        expression =
            expression.type === AST_NODE_TYPES.MemberExpression
                ? expression.object
                : expression.type === AST_NODE_TYPES.AwaitExpression
                  ? expression.argument
                  : expression.expression;
    }

    return expression.type === AST_NODE_TYPES.ImportExpression;
}

/*
 * True when the constant holds a function rather than a value.
 *
 * The whole convention rests on casing signalling *reach*, which only reads cleanly on values. A
 * function is named for what it does, and it is called: `formatNumber()` says it formats a number,
 * `FormatNumber()` reads like a constructor. React hooks are stricter still — the `use` prefix is
 * how React's own linting recognizes a hook, so capitalizing one breaks that detection.
 *
 * This is a syntactic check on the initializer, not a guess from the name, so a value that merely
 * starts with `get` is still judged on its casing. A function declared with the `function` keyword
 * never reaches this rule at all, since it is not a `VariableDeclarator`.
 */
function isFunctionValued(initializer: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!initializer) return false;

    let expression: TypeScriptEsTree.Node = initializer;

    // Unwrap `as const`, `satisfies`, and parenthesized or type-asserted forms.
    while(
        expression.type === AST_NODE_TYPES.TSAsExpression ||
        expression.type === AST_NODE_TYPES.TSSatisfiesExpression ||
        expression.type === AST_NODE_TYPES.TSNonNullExpression
    ) {
        expression = expression.expression;
    }

    if(
        expression.type === AST_NODE_TYPES.ArrowFunctionExpression ||
        expression.type === AST_NODE_TYPES.FunctionExpression
    ) {
        return true;
    }

    /*
     * A memoized function, as in `const FormNotice = React.useMemo(function () { return function
     * FormNotice(...) {...} }, [])`. The value is whatever the callback returns, so look through the
     * memo to the callback's own return.
     */
    if(expression.type === AST_NODE_TYPES.CallExpression) {
        const calleeName =
            expression.callee.type === AST_NODE_TYPES.Identifier
                ? expression.callee.name
                : expression.callee.type === AST_NODE_TYPES.MemberExpression &&
                    expression.callee.property.type === AST_NODE_TYPES.Identifier
                  ? expression.callee.property.name
                  : '';

        if(calleeName === 'useMemo' || calleeName === 'useCallback' || calleeName === 'memo') {
            const firstArgument = expression.arguments[0];
            if(!firstArgument) return false;

            // `useCallback` and `memo` take the function directly.
            if(calleeName !== 'useMemo') {
                return (
                    firstArgument.type === AST_NODE_TYPES.ArrowFunctionExpression ||
                    firstArgument.type === AST_NODE_TYPES.FunctionExpression
                );
            }

            // `useMemo` takes a factory, so the function is what that factory returns.
            if(
                firstArgument.type !== AST_NODE_TYPES.ArrowFunctionExpression &&
                firstArgument.type !== AST_NODE_TYPES.FunctionExpression
            ) {
                return false;
            }

            // Concise arrow body: `() => function Foo() {}`
            if(
                firstArgument.body.type === AST_NODE_TYPES.ArrowFunctionExpression ||
                firstArgument.body.type === AST_NODE_TYPES.FunctionExpression
            ) {
                return true;
            }

            // Block body: find a `return` whose argument is a function.
            if(firstArgument.body.type === AST_NODE_TYPES.BlockStatement) {
                return firstArgument.body.body.some(function(statement) {
                    if(statement.type !== AST_NODE_TYPES.ReturnStatement) return false;
                    return (
                        statement.argument?.type === AST_NODE_TYPES.ArrowFunctionExpression ||
                        statement.argument?.type === AST_NODE_TYPES.FunctionExpression
                    );
                });
            }
        }
    }

    /*
     * An alias for a function declared elsewhere, as in `export const parseArguments =
     * sharedParseArguments`. The value is still a function and still called, so the same reasoning
     * applies, but the syntax alone cannot tell this from an alias for a value. Resolving the name
     * requires scope analysis, which the caller supplies.
     */
    return false;
}

/*
 * True when an identifier initializer resolves to a function.
 *
 * Split from the syntactic check above because it needs the scope chain: `export const formatNumber
 * = numberCompact` is only a function alias if `numberCompact` is itself a function, and that is a
 * question about a binding somewhere else in the file or its imports.
 *
 * An imported binding cannot be followed to its source without type information, so this only
 * resolves what is visible in the file. An alias for an imported value keeps being judged on its
 * casing, which is the safer default: a false report is a rename the author can decline, while a
 * false exemption silently lets a mis-cased export through.
 */
function isFunctionValuedIdentifier(
    initializer: TypeScriptEsTree.Expression | null | undefined,
    scope: TypeScriptEsLint.Scope.Scope,
): boolean {
    if(!initializer) return false;

    /*
     * Unwrap casts before looking for the name. `export const gql = gqlImplementation as unknown as
     * UnifiedGqlType` is a function reached through a double cast, and the identifier underneath is
     * what says so.
     */
    let expression: TypeScriptEsTree.Node = initializer;
    while(
        expression.type === AST_NODE_TYPES.TSAsExpression ||
        expression.type === AST_NODE_TYPES.TSSatisfiesExpression ||
        expression.type === AST_NODE_TYPES.TSNonNullExpression
    ) {
        expression = expression.expression;
    }

    if(expression.type !== AST_NODE_TYPES.Identifier) return false;
    const identifierName = expression.name;

    let currentScope: TypeScriptEsLint.Scope.Scope | null = scope;
    while(currentScope) {
        const variable = currentScope.variables.find(function(scopeVariable) {
            return scopeVariable.name === identifierName;
        });

        if(variable) {
            return variable.defs.some(function(definition) {
                // `function foo() {}`
                if(definition.type === TypeScriptEsLint.Scope.DefinitionType.FunctionName) return true;

                // `const foo = () => {}` or `const foo = function () {}`
                if(definition.type === TypeScriptEsLint.Scope.DefinitionType.Variable) {
                    return (
                        definition.node.init?.type === AST_NODE_TYPES.ArrowFunctionExpression ||
                        definition.node.init?.type === AST_NODE_TYPES.FunctionExpression
                    );
                }

                /*
                 * An imported binding re-exported under a local name, as in `export const
                 * formatNumber = numberCompact`. Whether it holds a function lives in another
                 * module, and this rule has no type information to ask.
                 *
                 * Treated as a function only when the imported name is itself camelCase, which is
                 * this codebase's own signal for a function. `export const AhraProjectRoot =
                 * ProjectRoot` aliases a PascalCase path string and is not a function, so the casing
                 * of the thing being aliased is the available evidence.
                 */
                if(definition.type === TypeScriptEsLint.Scope.DefinitionType.ImportBinding) {
                    return /^[a-z]/.test(identifierName);
                }

                return false;
            });
        }

        currentScope = currentScope.upper;
    }

    return false;
}

/*
 * True when any branch of the expression reads a PascalCase property.
 *
 * A constructor is rarely reached by a single clean member access. It is picked out of a fallback
 * chain — `polyfill ?? (typeof window !== 'undefined' ? window.ResizeObserver : undefined)` — where
 * the constructor sits two levels down inside a conditional inside a nullish coalesce. Reading only
 * the outermost node misses it entirely, and the constant then gets told to be camelCase while the
 * next line does `new ResizeObserverConstructor(handler)`.
 *
 * So walk the shapes a fallback is built from and ask whether any arm lands on a PascalCase
 * property. One arm is enough, since a fallback chain is picking between spellings of the same
 * thing.
 */
function anyBranchReadsPascalCaseProperty(node: TypeScriptEsTree.Node): boolean {
    // Optional access wraps the member expression: `settings.graphQl?.TypedDocumentString`.
    if(node.type === AST_NODE_TYPES.ChainExpression) {
        return anyBranchReadsPascalCaseProperty(node.expression);
    }

    // `a ?? b` and `a || b` — either side may hold the constructor.
    if(node.type === AST_NODE_TYPES.LogicalExpression) {
        return anyBranchReadsPascalCaseProperty(node.left) || anyBranchReadsPascalCaseProperty(node.right);
    }

    // `condition ? a : b` — the condition is a guard, so only the arms matter.
    if(node.type === AST_NODE_TYPES.ConditionalExpression) {
        return anyBranchReadsPascalCaseProperty(node.consequent) || anyBranchReadsPascalCaseProperty(node.alternate);
    }

    if(node.type === AST_NODE_TYPES.TSAsExpression || node.type === AST_NODE_TYPES.TSNonNullExpression) {
        return anyBranchReadsPascalCaseProperty(node.expression);
    }

    if(node.type !== AST_NODE_TYPES.MemberExpression) return false;
    if(node.computed) return false;
    if(node.property.type !== AST_NODE_TYPES.Identifier) return false;

    return /^[A-Z]/.test(node.property.name);
}

/*
 * True when the constant re-binds a PascalCase constructor or namespace from somewhere else, as in
 * `const NativeMap = globalThis.Map` or `const Buffer = NodeBuffer.Buffer`.
 *
 * The name is mirroring an upstream spelling rather than choosing one, and the value is a
 * constructor, so it is `new NativeMap()` at the call site where the capital is conventional. This
 * only fires when the source property is itself PascalCase, so `const total = counts.Sum` is
 * unaffected.
 */
function isPascalCaseReBinding(initializer: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!initializer) return false;

    let expression: TypeScriptEsTree.Node = initializer;
    while(expression.type === AST_NODE_TYPES.TSAsExpression || expression.type === AST_NODE_TYPES.TSNonNullExpression) {
        expression = expression.expression;
    }

    return anyBranchReadsPascalCaseProperty(expression);
}

/*
 * True when the initializer creates a React context, as in `const ThemeContext =
 * React.createContext(...)`.
 *
 * A context object is a component-adjacent value: it is read as `ThemeContext.Provider` in element
 * position, and React's own convention capitalizes it. This checks the call shape rather than the
 * `Context` name suffix, so a value merely named `*Context` is still judged on its casing.
 */
function isReactContextBinding(initializer: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!initializer) return false;
    if(initializer.type !== AST_NODE_TYPES.CallExpression) return false;

    // `createContext(...)`
    if(initializer.callee.type === AST_NODE_TYPES.Identifier) {
        return initializer.callee.name === 'createContext';
    }

    // `React.createContext(...)`
    if(
        initializer.callee.type === AST_NODE_TYPES.MemberExpression &&
        !initializer.callee.computed &&
        initializer.callee.property.type === AST_NODE_TYPES.Identifier
    ) {
        return initializer.callee.property.name === 'createContext';
    }

    return false;
}

/*
 * True for the const-enum shape `{ Member: 'Member' } as const`, matched the same way
 * `consistency-require-type-suffix` matches it.
 *
 * That rule *requires* these to end in `Kind`, which forces PascalCase, so flagging a local one here
 * would put two rules in direct contradiction. The value is also a type as much as a value, and we
 * spell string-literal unions in PascalCase, so the capital is carrying real meaning.
 */
function isConstEnumShape(initializer: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!initializer) return false;
    if(initializer.type !== AST_NODE_TYPES.TSAsExpression) return false;

    const annotation = initializer.typeAnnotation;
    if(annotation.type !== AST_NODE_TYPES.TSTypeReference) return false;
    if(annotation.typeName.type !== AST_NODE_TYPES.Identifier) return false;
    if(annotation.typeName.name !== 'const') return false;

    if(initializer.expression.type !== AST_NODE_TYPES.ObjectExpression) return false;
    if(initializer.expression.properties.length === 0) return false;

    return initializer.expression.properties.every(function(property) {
        if(property.type !== AST_NODE_TYPES.Property) return false;
        if(property.computed) return false;

        // PascalCase member names are what make this a discriminated value set rather than a lookup
        // table. A table's keys are labels (`small: '...'`), an enum's are members (`Positive: 1`).
        if(property.key.type !== AST_NODE_TYPES.Identifier) return false;
        if(!/^[A-Z]/.test(property.key.name)) return false;

        /*
         * The member's value is a literal it is keyed by, either the matching string (the string
         * enum form, `Positive: 'Positive'`) or a number (the numeric form, `Positive: 1`). A
         * unary minus wraps a negative number, which the parser reports as an expression rather
         * than a literal.
         */
        if(property.value.type === AST_NODE_TYPES.UnaryExpression && property.value.operator === '-') {
            return (
                property.value.argument.type === AST_NODE_TYPES.Literal &&
                typeof property.value.argument.value === 'number'
            );
        }
        if(property.value.type !== AST_NODE_TYPES.Literal) return false;
        if(typeof property.value.value === 'number') return true;
        if(typeof property.value.value !== 'string') return false;
        return property.key.name === property.value.value;
    });
}

/*
 * SCREAMING_SNAKE_CASE, matched exactly as `consistency-no-screaming-snake-case` matches it so the
 * two rules agree on the boundary between them. A single-word `RED` is not this shape and stays this
 * rule's business.
 */
function isScreamingSnakeCase(name: string): boolean {
    if(!/^[A-Z][A-Z0-9_]*[A-Z0-9]$/.test(name)) return false;
    return name.includes('_');
}

/*
 * PascalCase, and camelCase below it, each allowing a leading underscore.
 *
 * A leading underscore marks a binding that is declared and knowingly unused, which every linter
 * in this stack reads that way, so it is orthogonal to casing rather than a violation of it.
 * Rejecting it made `_results` report as not-camelCase while the converter handed back `_results`,
 * an error with no edit that satisfies it. The underscore is skipped and the rest is judged.
 */
function isPascalCase(name: string): boolean {
    return /^_*[A-Z][A-Za-z0-9]*$/.test(name);
}

function isCamelCase(name: string): boolean {
    return /^_*[a-z][A-Za-z0-9]*$/.test(name);
}

/*
 * The words a program cannot use as a binding name.
 *
 * A trailing underscore is the usual escape when a keyword is the name the domain wants, and
 * `ChatUsageReportService` used exactly that for a Durable Object handle: `do_`. Folding the
 * separator away produced `do`, which parses as the loop keyword and took the file with it. A
 * suggestion that cannot be typed is worse than no suggestion, so a name whose escape is load
 * bearing is left alone.
 */
const reservedWords = new Set([
    'break',
    'case',
    'catch',
    'class',
    'const',
    'continue',
    'debugger',
    'default',
    'delete',
    'do',
    'else',
    'enum',
    'export',
    'extends',
    'false',
    'finally',
    'for',
    'function',
    'if',
    'import',
    'in',
    'instanceof',
    'new',
    'null',
    'return',
    'super',
    'switch',
    'this',
    'throw',
    'true',
    'try',
    'typeof',
    'var',
    'void',
    'while',
    'with',
    'yield',
    'let',
    'static',
    'implements',
    'interface',
    'package',
    'private',
    'protected',
    'public',
    'await',
    'arguments',
    'eval',
]);

// True when a name only escapes a keyword, so recasing it would produce something unusable.
function escapesAReservedWord(name: string): boolean {
    return reservedWords.has(name.replace(/_+$/, '').toLowerCase());
}

/*
 * Fold the separators a name carries into word boundaries, so a suggestion is a name the checks
 * above would actually accept.
 *
 * Both predicates reject an underscore anywhere in the name, and neither converter used to remove
 * one, so a snake_case or underscore-prefixed constant was reported and then handed back its own
 * spelling: `Constant "user_id" should be camelCase ("user_id")`. That is an error no edit can
 * satisfy, and a reader who tries the suggestion gets the same report again.
 *
 * A leading underscore is deliberately kept, because it is the convention for a binding that is
 * declared and knowingly unused, which is a different claim from casing and not this rule's to
 * overrule.
 */
function splitIntoWords(name: string): { leadingUnderscores: string; words: string[] } {
    const leadingUnderscores = /^_*/.exec(name)?.[0] ?? '';
    const body = name.slice(leadingUnderscores.length);

    const words = body
        .split('_')
        .filter(function(part) {
            return part.length > 0;
        })
        .map(function(part) {
            /*
             * An all-uppercase part has no internal boundaries to preserve, so lowercase it whole:
             * leaving it produces `utmSOURCE` from `utm_SOURCE`, which is neither casing.
             */
            if(/^[A-Z0-9]+$/.test(part)) return part.toLowerCase();
            return part;
        });

    return { leadingUnderscores, words };
}

// Uppercase the first character of each word, so `numberAbsentPlaceholder` suggests
// `NumberAbsentPlaceholder` and `apple_root_ca` suggests `AppleRootCa`.
function toPascalCase(name: string): string {
    const { leadingUnderscores, words } = splitIntoWords(name);
    if(words.length === 0) return name;

    return (
        leadingUnderscores +
        words
            .map(function(word) {
                return word.charAt(0).toUpperCase() + word.slice(1);
            })
            .join('')
    );
}

// The mirror of the above: the first word stays lowercase, every later one is capitalized.
function toCamelCase(name: string): string {
    const { leadingUnderscores, words } = splitIntoWords(name);

    /*
     * An all-uppercase single word has no word boundaries to preserve, so lowercasing only the
     * first character produces `tHRESHOLDS`, which reads as a typo. `splitIntoWords` has already
     * lowercased it whole, so the first character work below is a no-op for that shape.
     */
    // A name that splits into no words has nothing to case, so it comes back untouched
    const [first, ...rest] = words;
    if(first === undefined) return name;

    return (
        leadingUnderscores +
        first.charAt(0).toLowerCase() +
        first.slice(1) +
        rest
            .map(function(word) {
                return word.charAt(0).toUpperCase() + word.slice(1);
            })
            .join('')
    );
}

/*
 * True when a local `export { X }` or `export { X as Y }` clause names this binding. That exports it
 * exactly as the modifier does, so its spelling crosses files. `export { X as default }` does not
 * count, since an importer names a default whatever it likes, and a clause with `from` names another
 * module's binding. Matched through the binding's own references, so a same-spelled inner constant
 * is never the exported one.
 */
function isExportedByLocalClause(
    node: TypeScriptEsTree.VariableDeclarator,
    scope: TypeScriptEsLint.Scope.Scope,
): boolean {
    if(node.id.type !== AST_NODE_TYPES.Identifier) return false;
    const variable = scope.set.get(node.id.name);
    if(!variable) return false;
    return variable.references.some(function(reference) {
        const specifier = reference.identifier.parent;
        if(specifier?.type !== AST_NODE_TYPES.ExportSpecifier || specifier.local !== reference.identifier) return false;
        if(specifier.parent.type !== AST_NODE_TYPES.ExportNamedDeclaration || specifier.parent.source !== null)
            return false;
        const exportedName =
            specifier.exported.type === AST_NODE_TYPES.Identifier ? specifier.exported.name : specifier.exported.value;
        return exportedName !== 'default';
    });
}

export default createLintRule<[RuleOptionsInterface], MessageIdsType>({
    name: 'consistency-require-constant-casing',
    meta: {
        type: 'suggestion',
        docs: {
            description:
                'Require PascalCase for exported constants and camelCase for file-local constants, so a name states its own reach. SCREAMING_SNAKE_CASE is left to consistency-no-screaming-snake-case.',
        },
        messages: {
            requirePascalCaseExported:
                'Constant "{{name}}" is exported and should be PascalCase ("{{suggestion}}"). `const` already signals immutability, so casing signals scope instead: PascalCase means the value crosses files, camelCase means this file made it. A camelCase export reads local at every call site while being importable from anywhere.',
            requireCamelCaseFunction:
                'Constant "{{name}}" holds a function and should be camelCase ("{{suggestion}}"), even though it is exported. A function is named for what it does and it is called, so "{{suggestion}}(...)" reads as an action while "{{name}}(...)" reads as a constructor. PascalCase is reserved for exported data and for components, which JSX needs capitalized.',
            requireCamelCaseInstance:
                'Constant "{{name}}" holds an instance and should be camelCase ("{{suggestion}}"), even though it is exported. Casing carries two signals and they collide here: PascalCase is the older, louder claim that a name is a type, so a PascalCase instance reads as its own class. An instance is a thing that acts, and "{{suggestion}}.method()" says so at the call site. Exported data structures like Map and Set keep PascalCase, because they hold rather than act.',
            requireCamelCaseLocal:
                'Constant "{{name}}" is file-local and should be camelCase ("{{suggestion}}"). `const` already signals immutability, so casing signals scope instead: camelCase means this file made it, PascalCase means the value crosses files. A PascalCase local sends the reader looking for an import that is not there.',
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                properties: {
                    frameworkConstantNames: {
                        type: 'array',
                        items: { type: 'string' },
                        description:
                            'Exported constant names a framework or library reads verbatim, so the spelling is a contract rather than a choice (e.g. `runtime` and `dynamic` on a Next.js route, `plugin` on a graphql-codegen plugin module).',
                    },
                },
            },
        ],
    },
    defaultOptions: [{ frameworkConstantNames: [] }],
    create(context, [options]) {
        const frameworkConstantNames = new Set(options.frameworkConstantNames ?? []);

        /*
         * The type checker, when this run has one, for the camelCase exemption `holdsAFunctionType`
         * answers. A run without type information (no `parserOptions.project`, or a parser other
         * than `@typescript-eslint/parser`) skips only that exemption, so the rule never demands
         * typed linting.
         */
        const parserServices = context.sourceCode.parserServices?.program
            ? EsLintUtilities.getParserServices(context)
            : null;

        return {
            VariableDeclarator(node: TypeScriptEsTree.VariableDeclarator) {
                // Destructuring binds several names at once and takes most of them from the shape of
                // the value rather than from a choice the author made, so only a plain identifier is
                // this rule's business.
                if(node.id.type !== AST_NODE_TYPES.Identifier) return;

                // `let` and `var` are rebindable, which is the premise the whole convention rests
                // on. Only `const` carries the immutability that frees its casing to mean scope.
                if(node.parent.type !== AST_NODE_TYPES.VariableDeclaration) return;
                if(node.parent.kind !== 'const') return;

                /*
                 * `declare const X` names something that already exists somewhere this file does not
                 * control — a runtime global, a script host's API, a value injected by a bundler.
                 * The declaration is a description, not a naming decision, so the upstream spelling
                 * is the contract. `declare const DocumentApp` describes Google Apps Script's own
                 * global, and lowercasing it would make the script throw at runtime while the
                 * type-checker stayed happy, because the declaration is all TypeScript ever sees.
                 */
                if(node.parent.declare) return;

                // Owned by consistency-no-screaming-snake-case, which knows about `process.env` and
                // carries an allowlist for constants mirroring an external system's grammar.
                if(isScreamingSnakeCase(node.id.name)) return;

                // The trailing underscore is escaping a keyword, so recasing it produces a name
                // the parser rejects. `do_` is a Durable Object handle, and `do` is a loop.
                if(escapesAReservedWord(node.id.name)) return;

                // A React context is read in element position as `X.Provider`.
                if(isReactContextBinding(node.init)) return;

                // A component wrapped in memo or forwardRef; JSX needs its capital.
                if(isReactComponentFactory(node.init)) return;

                // A component that says so in its annotation; JSX needs its capital just as much.
                if(isReactComponentAnnotation(node)) return;

                // Mirrors an upstream constructor's own spelling.
                if(isPascalCaseReBinding(node.init)) return;

                // `consistency-require-type-suffix` requires these to end in `Kind`.
                if(isConstEnumShape(node.init)) return;

                /*
                 * A function is named for what it does, not for how far it reaches, so like an
                 * instance it takes camelCase whatever its reach. Four shapes reach this: an inline
                 * function, an alias for one, a name the file itself calls, and a factory call whose
                 * name says a function comes back. The last two exist because a function exported for
                 * other modules to call has no local evidence at all — every call site is elsewhere.
                 *
                 * Requiring the casing rather than merely permitting it is what makes this useful. An
                 * exemption only means "do not flag," which leaves a PascalCase function sitting wrong
                 * and unreported: `LocaleMiddleware` was exactly that, a function whose consumer calls
                 * `localeMiddleware(request)` in another repository.
                 */
                if(
                    isFunctionValued(node.init) ||
                    isFunctionValuedIdentifier(node.init, context.sourceCode.getScope(node)) ||
                    isCalledLikeAFunction(node, context.sourceCode.getScope(node)) ||
                    isFactoryProducedFunction(node.init) ||
                    isLocallyDeclaredFunctionReturn(node.init, context.sourceCode.getScope(node))
                ) {
                    if(isCamelCase(node.id.name)) return;

                    // A component is a function too, and JSX needs its capital.
                    if(isUsedAsJsxElementName(node, context.sourceCode.getScope(node))) return;
                    if(shadowsCamelCaseSource(node)) return;

                    context.report({
                        node: node.id,
                        messageId: 'requireCamelCaseFunction',
                        data: { name: node.id.name, suggestion: toCamelCase(node.id.name) },
                    });
                    return;
                }

                /*
                 * A camelCase constant whose type is a function is exempt, wherever the value was
                 * made. This is the evidence an imported factory leaves: `export const
                 * connectedGraphQlClient = createGraphQlClient({...})` is called by name across the
                 * tree and nothing in its own file says so.
                 *
                 * The type only permits camelCase, it never requires it, so it adds no report and
                 * leaves every report the evidence above makes. It cannot see how the value is used
                 * elsewhere: Base's `VerifyEmail` and `GraphQlQuery` are callables from imported
                 * factories, applied as `@VerifyEmail` in other files, and stay PascalCase. Requiring
                 * camelCase from the type told 36 of them to rename. Cohere's copy makes the same
                 * decision at the same point. Without type information this is skipped.
                 */
                if(parserServices && isCamelCase(node.id.name) && holdsAFunctionType(parserServices, node.id)) return;

                // An import wearing a `const`. The namespace rule owns this spelling.
                if(isDynamicImportBinding(node.init)) return;

                /*
                 * An instance takes camelCase whatever its reach, so it is judged here rather than
                 * falling through to the exported/local split below. This is the clause where kind
                 * outranks scope: PascalCase would read as the class rather than the object.
                 */
                if(
                    isClassInstance(node, context.sourceCode.getScope(node), parserServices) ||
                    hasClassTypeAnnotation(node)
                ) {
                    if(isCamelCase(node.id.name)) return;

                    context.report({
                        node: node.id,
                        messageId: 'requireCamelCaseInstance',
                        data: { name: node.id.name, suggestion: toCamelCase(node.id.name) },
                    });
                    return;
                }

                const isExported =
                    node.parent.parent?.type === AST_NODE_TYPES.ExportNamedDeclaration ||
                    isExportedByLocalClause(node, context.sourceCode.getScope(node));

                if(isExported) {
                    if(isPascalCase(node.id.name)) return;
                    if(frameworkConstantNames.has(node.id.name)) return;

                    context.report({
                        node: node.id,
                        messageId: 'requirePascalCaseExported',
                        data: { name: node.id.name, suggestion: toPascalCase(node.id.name) },
                    });
                    return;
                }

                if(isCamelCase(node.id.name)) return;

                // JSX owns the capital letter: `<Icon />` is a component, `<icon />` is an HTML tag.
                if(isUsedAsJsxElementName(node, context.sourceCode.getScope(node))) return;

                // The capital is what keeps the declaration from referencing itself.
                if(shadowsCamelCaseSource(node)) return;

                context.report({
                    node: node.id,
                    messageId: 'requireCamelCaseLocal',
                    data: { name: node.id.name, suggestion: toCamelCase(node.id.name) },
                });
            },
        };
    },
});
