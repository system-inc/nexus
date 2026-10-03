/*
 * Backend-specific (Base/Nexus) helpers for decorator-aware, type-aware ESLint
 * rules. These consolidate the hand-rolled `_decoratorHelpers.mjs` module and
 * the copies that drifted across base-lint's decorator rules:
 *
 *   - getDecoratorName          — 5 inline copies, 3 drifting variants
 *   - resolveDecoratedParameterNode — 4 inline copies with divergent
 *                                 defaulted-parameter handling
 *   - hasRelationDecorator / RelationDecorators
 *   - isNullableType / typeIncludesUndefined / typeIncludesNull (TypeScript
 *     TypeFlags predicates)
 *   - getBooleanOption (tri-state boolean | null) / hasOption
 *
 * The AST-shape helpers (getDecoratorName, resolveDecoratedParameterNode,
 * hasRelationDecorator, getBooleanOption, hasOption) are pure TypeScriptEsTree walks and
 * need no parser services. The type predicates (isNullableType,
 * typeIncludesUndefined, typeIncludesNull) operate on `ts.Type` values obtained from
 * `ESLintUtils.getParserServices(context)` at the rule call site.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';
import * as TypeScript from 'typescript';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Constant — RelationDecorators
// The ORM relation decorators whose presence marks a property as a hydrated
// relation (undefined until loaded). Used by the nullability-parity rules to
// skip properties that `relation-must-be-optional` governs instead.
export const RelationDecorators = new Set<string>(['OrmManyToOne', 'OrmOneToMany', 'OrmOneToOne']);

/*
 * Constant — nullableTypeFlags
 * A type is "nullable" (in the GraphQL / serialization parity sense) when it
 * admits any of these: an explicit null/undefined, or one of the top types
 * (any/unknown) that erase the distinction, or void. Consolidates the inline
 * `NULLABLE_FLAGS` mask from `_decoratorHelpers.mjs`.
 */
const nullableTypeFlags =
    TypeScript.TypeFlags.Null |
    TypeScript.TypeFlags.Undefined |
    TypeScript.TypeFlags.Any |
    TypeScript.TypeFlags.Unknown |
    TypeScript.TypeFlags.Void;

/*
 * Constant — undefinedTypeFlags
 * The narrower "includes undefined" mask: undefined itself, or any/unknown.
 * Deliberately excludes Null and Void — `relation-must-be-optional` requires
 * `| undefined` specifically (relations are undefined until hydrated, and
 * `| null` alone does not satisfy). Consolidates `UNDEFINED_FLAGS`. Also names
 * the magic `32768` (Undefined) and `3` (Any | Unknown) used inline across the
 * brand-reading rules — see `anyOrUnknownTypeFlags` below.
 */
const undefinedTypeFlags = TypeScript.TypeFlags.Undefined | TypeScript.TypeFlags.Any | TypeScript.TypeFlags.Unknown;

/*
 * Constant — nullTypeFlags
 * The narrower "includes null" mask: null itself, or any/unknown, which admit
 * it. Excludes Undefined and Void — `graphql-nullable-parity` requires a
 * nullable GraphQL input to admit the explicit null a client can send, and
 * `| undefined` alone does not satisfy.
 */
const nullTypeFlags = TypeScript.TypeFlags.Null | TypeScript.TypeFlags.Any | TypeScript.TypeFlags.Unknown;

/*
 * Constant — anyOrUnknownTypeFlags
 * `any` (1) | `unknown` (2) === 3. A brand-resolved type intersecting this mask
 * carried no concrete contract (an un-migrated legacy site) and the type-aware
 * rules skip it rather than noise on every such site. Names the magic `3` that
 * appeared inline in InjectTypeMatchesParameterRule and
 * ProviderReturnMatchesTokenRule.
 */
export const AnyOrUnknownTypeFlags = TypeScript.TypeFlags.Any | TypeScript.TypeFlags.Unknown;

// Interface — GetDecoratorNameOptionsInterface
// Options controlling how a decorator's name is derived and what is returned
// when no name can be extracted.
export interface GetDecoratorNameOptionsInterface {
    /*
     * When true, a `@Namespace.decorator(...)` member-expression callee resolves
     * to its property name (`decorator`). When false (default), only bare
     * Identifier callees resolve; a member-expression callee yields the fallback.
     * The basic base-lint variant (ContextRequiresAccess, OrmColumnRequiresDeclare)
     * used false; the extended variant (InjectType, ProviderReturn) used true.
     */
    resolveMemberExpression?: boolean;
    // The value returned when no name can be derived. The AST-predicate rules
    // used `null`; the message-formatting rules used the sentinel `'<decorator>'`
    // so a report always has a printable name. Defaults to null.
    fallback?: string | null;
}

/*
 * Function — getDecoratorName
 * Derive the callee name of a decorator, consolidating the five inline copies
 * across base-lint. Handles:
 *   - `@decorator(...)`            — CallExpression + Identifier callee
 *   - `@Namespace.decorator(...)`  — CallExpression + MemberExpression callee
 *                                    (only when resolveMemberExpression is true)
 *   - `@decorator`                 — bare Identifier expression
 * Returns the configured fallback (default null) when none of these match.
 */
export function getDecoratorName(
    decorator: TypeScriptEsTree.Decorator,
    options: GetDecoratorNameOptionsInterface = {},
): string | null {
    const resolveMemberExpression = options.resolveMemberExpression ?? false;
    const fallback = options.fallback ?? null;

    if(decorator.expression.type === AST_NODE_TYPES.CallExpression) {
        if(decorator.expression.callee.type === AST_NODE_TYPES.Identifier) {
            return decorator.expression.callee.name;
        }
        if(
            resolveMemberExpression &&
            decorator.expression.callee.type === AST_NODE_TYPES.MemberExpression &&
            !decorator.expression.callee.computed &&
            decorator.expression.callee.property.type === AST_NODE_TYPES.Identifier
        ) {
            return decorator.expression.callee.property.name;
        }
    }
    if(decorator.expression.type === AST_NODE_TYPES.Identifier) {
        return decorator.expression.name;
    }
    return fallback;
}

/*
 * Function — resolveDecoratedParameterNode
 * From a `Decorator` node applied to a function parameter, resolve the AST node
 * whose type should be read (via `services.getTypeAtLocation`). Consolidates the
 * four drifting copies (GraphQlNullableParity, InjectType,
 * GraphQlOperationContext, Pagination) and applies the defaulted-parameter fix
 * uniformly:
 *
 *   - `@Dec() private x: T`         → TSParameterProperty  → its `.parameter`
 *   - `@Dec() x: T`                 → Identifier in params → the Identifier
 *   - `@Dec() x: T = default`       → AssignmentPattern    → its `.left` Identifier
 *
 * The GraphQlOperationContext copy returned the AssignmentPattern itself
 * instead of its `.left`, a divergence that read the wrong node's type for
 * defaulted parameters. This canonical version always returns the typed
 * identifier.
 * Returns null when the decorator's owner is not a parameter shape.
 */
export function resolveDecoratedParameterNode(decorator: TypeScriptEsTree.Decorator): TypeScriptEsTree.Node | null {
    const parent = decorator.parent as TypeScriptEsTree.Node | undefined;
    if(!parent) return null;

    if(parent.type === AST_NODE_TYPES.TSParameterProperty) {
        return parent.parameter;
    }

    /*
     * Both a plain Identifier and an AssignmentPattern sit directly in the
     * enclosing function's `params` array. Guard on that membership so we never
     * mistake an unrelated Identifier/AssignmentPattern (e.g. inside the
     * decorator's own arguments) for the decorated parameter. The `in` test
     * narrows to the node kinds TypeScriptEsTree declares with a `params` array,
     * so no shape has to be asserted.
     */
    const grandparent = parent.parent as TypeScriptEsTree.Node | undefined;
    const isParameterOfEnclosingFunction =
        grandparent !== undefined &&
        'params' in grandparent &&
        grandparent.params.some(function(parameter) {
            return parameter === parent;
        });

    if(!isParameterOfEnclosingFunction) return null;

    if(parent.type === AST_NODE_TYPES.Identifier) {
        return parent;
    }
    if(parent.type === AST_NODE_TYPES.AssignmentPattern && parent.left.type === AST_NODE_TYPES.Identifier) {
        return parent.left;
    }
    return null;
}

/*
 * Function — hasDecoratorInSet
 * True when `node` carries any decorator whose bare-Identifier callee name is in
 * `names`. The shared primitive under hasRelationDecorator, and the
 * `methodHasOperationDecorator` / `methodIsDownstreamResolver` predicates that
 * were duplicated across the GraphQL rules.
 */
export function hasDecoratorInSet(
    node: { decorators?: TypeScriptEsTree.Decorator[] } | null | undefined,
    names: ReadonlySet<string>,
): boolean {
    if(!node || !node.decorators) return false;
    return node.decorators.some(function(decorator) {
        if(decorator.expression.type !== AST_NODE_TYPES.CallExpression) return false;
        if(decorator.expression.callee.type !== AST_NODE_TYPES.Identifier) return false;
        return names.has(decorator.expression.callee.name);
    });
}

// Function — hasRelationDecorator
// True when `node` carries one of the ORM relation decorators. Thin wrapper over
// hasDecoratorInSet with RelationDecorators.
export function hasRelationDecorator(node: { decorators?: TypeScriptEsTree.Decorator[] } | null | undefined): boolean {
    return hasDecoratorInSet(node, RelationDecorators);
}

// Function — isNullableType
// True when the TypeScript type admits null, undefined, any, unknown, or void,
// checked recursively across union members. The parity rules use this to decide
// whether a decorator's `nullable`/`optional` flag matches the actual type.
export function isNullableType(type: TypeScript.Type): boolean {
    if((type.flags & nullableTypeFlags) !== 0) return true;
    if(type.isUnion()) {
        return type.types.some(isNullableType);
    }
    return false;
}

// Function — typeIncludesUndefined
// True when the type admits undefined (or any/unknown), checked recursively
// across union members. Narrower than isNullableType — `| null` alone does not
// satisfy. Used by `relation-must-be-optional`.
export function typeIncludesUndefined(type: TypeScript.Type): boolean {
    if((type.flags & undefinedTypeFlags) !== 0) return true;
    if(type.isUnion()) {
        return type.types.some(typeIncludesUndefined);
    }
    return false;
}

// Function — typeIncludesNull
// True when the type admits null (or any/unknown), checked recursively across
// union members. Narrower than isNullableType — `| undefined` alone does not
// satisfy. Used by `graphql-nullable-parity` on input positions.
export function typeIncludesNull(type: TypeScript.Type): boolean {
    if((type.flags & nullTypeFlags) !== 0) return true;
    if(type.isUnion()) {
        return type.types.some(typeIncludesNull);
    }
    return false;
}

/*
 * Function — getBooleanOption
 * Scan the ObjectExpression arguments of a decorator call for a property named
 * `keyName` and read its boolean literal value. The tri-state return is
 * load-bearing and callers branch on it:
 *   - true / false : the option is present as a boolean literal
 *   - null         : the option is present but non-boolean (e.g. 'items') — the
 *                    caller should skip (list-nullability is out of scope)
 *   - false        : the option is absent entirely (treated as "not nullable")
 * Because both "absent" and "present-and-false" return false, callers that must
 * distinguish those cases combine this with hasOption.
 */
export function getBooleanOption(callExpression: TypeScriptEsTree.CallExpression, keyName: string): boolean | null {
    for(const argument of callExpression.arguments) {
        if(argument.type !== AST_NODE_TYPES.ObjectExpression) continue;
        for(const property of argument.properties) {
            if(
                property.type !== AST_NODE_TYPES.Property ||
                property.key.type !== AST_NODE_TYPES.Identifier ||
                property.key.name !== keyName
            ) {
                continue;
            }
            if(property.value.type === AST_NODE_TYPES.Literal && typeof property.value.value === 'boolean') {
                return property.value.value;
            }
            // Present, but not a boolean literal — signal "skip" to the caller.
            return null;
        }
    }
    return false;
}

// Function — hasOption
// True when any ObjectExpression argument of the decorator call carries a
// property named `keyName`, regardless of its value. Used to detect a
// `defaultValue` on `@SerializableField` (which suppresses the parity check).
export function hasOption(callExpression: TypeScriptEsTree.CallExpression, keyName: string): boolean {
    for(const argument of callExpression.arguments) {
        if(argument.type !== AST_NODE_TYPES.ObjectExpression) continue;
        for(const property of argument.properties) {
            if(
                property.type === AST_NODE_TYPES.Property &&
                property.key.type === AST_NODE_TYPES.Identifier &&
                property.key.name === keyName
            ) {
                return true;
            }
        }
    }
    return false;
}
