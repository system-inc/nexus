/*
 * Predicates for "what role is this Identifier playing in the AST?". The naming-convention rules
 * need to skip identifiers that do not represent developer-controlled bindings: `obj.foo` accesses,
 * object literal keys, and imported names are all spelled by someone else, so a naming rule that
 * flagged them would be demanding a rename the author cannot perform.
 *
 * Every predicate here is a pure AST-shape question and holds in any TypeScript codebase. The two
 * that mention React match the *identifier text* `React` rather than the framework itself, so they
 * are inert in a codebase that has no such binding and correct in one that does. The Next.js
 * page/layout/route predicate is not here for the same reason it is not generic: it needs to know
 * what kind of file it is looking at, which is a question only the consuming project can answer.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES, TSESLint as TypeScriptEsLint } from '@typescript-eslint/utils';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Function — isMemberExpressionPropertyIdentifier
// True if `node` is the property side of a non-computed MemberExpression
// (i.e., the `foo` in `obj.foo`). Returns false for computed access
// (`obj[foo]`), where `foo` is a real binding rather than a property name.
export function isMemberExpressionPropertyIdentifier(node: TypeScriptEsTree.Identifier): boolean {
    if(!node.parent || node.parent.type !== AST_NODE_TYPES.MemberExpression) return false;
    if(node.parent.computed) return false;
    if(node.parent.property !== node) return false;

    /*
     * `this.foo` is the exception: the property belongs to the class being read, which is ours,
     * and its declaration is a `PropertyDefinition` that no member check protects. Treating it
     * like any other property read renames the declaration and leaves every `this.` read pointing
     * at the old name, which is how `BackoffTask` ended up declaring `maximumBackoff` while
     * reading `this.maximumBackoff`.
     */
    if(node.parent.object.type === AST_NODE_TYPES.ThisExpression) return false;

    return true;
}

/*
 * Function — resolvesToImportedBinding
 * True if `node` refers to a binding this file imported, wherever it appears: the specifier
 * itself, or any later reference to it.
 *
 * `isImportSpecifierIdentifier` only recognises the specifier, which left every *use* of an
 * imported name fair game. Renaming those is worse than renaming the specifier, because the
 * import organiser then drops the now-unreferenced specifier and the file is left with a name
 * nothing declares: `loadConfig` from `tsconfig-paths` lost its import that way and took two call
 * sites with it.
 *
 * The scope chain is walked rather than the text, so a local that merely shares a spelling with
 * an import is still judged on its own merits.
 */
export function resolvesToImportedBinding(
    node: TypeScriptEsTree.Identifier,
    scope: TypeScriptEsLint.Scope.Scope,
): boolean {
    for(const reference of scope.references) {
        if(reference.identifier !== node) continue;
        if(!reference.resolved) return false;
        return reference.resolved.defs.some(function(definition) {
            return definition.type === TypeScriptEsLint.Scope.DefinitionType.ImportBinding;
        });
    }

    for(const child of scope.childScopes) {
        if(resolvesToImportedBinding(node, child)) return true;
    }

    return false;
}

// Function — isObjectLiteralKeyIdentifier
// True if `node` is the key side of a non-computed Property in an object
// literal (i.e., the `foo` in `{ foo: 1 }`). Returns false for computed
// keys (`{ [foo]: 1 }`).
export function isObjectLiteralKeyIdentifier(node: TypeScriptEsTree.Identifier): boolean {
    if(!node.parent || node.parent.type !== AST_NODE_TYPES.Property) return false;
    if(node.parent.computed) return false;
    return node.parent.key === node;
}

/*
 * Function — isTypePropertySignatureKeyIdentifier
 * True if `node` is the key of a TSPropertySignature (interface/type literal
 * property declaration). Skipping these lets interfaces shape themselves to
 * external API surfaces (HTML input props, cookie spec, Google API fields)
 * without fighting the rule — the author picks the name, value-site callers
 * inherit it via type checking.
 */
export function isTypePropertySignatureKeyIdentifier(node: TypeScriptEsTree.Identifier): boolean {
    if(!node.parent || node.parent.type !== AST_NODE_TYPES.TSPropertySignature) return false;
    if(node.parent.computed) return false;
    return node.parent.key === node;
}

/*
 * Function — isImportSpecifierIdentifier
 * True if `node` is part of an ImportSpecifier, ImportDefaultSpecifier, or
 * ImportNamespaceSpecifier — i.e., the identifier was bound by an import
 * statement. We can't rename these because they refer to external library
 * surface area we don't control.
 */
export function isImportSpecifierIdentifier(node: TypeScriptEsTree.Identifier): boolean {
    if(!node.parent) return false;
    return (
        node.parent.type === AST_NODE_TYPES.ImportSpecifier ||
        node.parent.type === AST_NODE_TYPES.ImportDefaultSpecifier ||
        node.parent.type === AST_NODE_TYPES.ImportNamespaceSpecifier
    );
}

/*
 * Function — isReExportedSourceIdentifier
 * True if `node` names another module's export in a re-export, `export { local as exported } from
 * 'source'`: the `local` side always, and the `exported` side when it repeats the same name. Both
 * are that module's spelling, exactly like an import specifier. Structure's router re-exports
 * `useParams as useUrlParameters` from `next/navigation`, and a rename there breaks the re-export.
 * A renamed `exported` side is this module's own name and is still judged.
 */
export function isReExportedSourceIdentifier(node: TypeScriptEsTree.Identifier): boolean {
    const specifier = node.parent;
    if(!specifier || specifier.type !== AST_NODE_TYPES.ExportSpecifier) return false;
    const declaration = specifier.parent;
    if(!declaration || declaration.type !== AST_NODE_TYPES.ExportNamedDeclaration || !declaration.source) {
        return false;
    }
    if(specifier.local === node) return true;
    return (
        specifier.local.type === AST_NODE_TYPES.Identifier &&
        specifier.exported.type === AST_NODE_TYPES.Identifier &&
        specifier.local.name === specifier.exported.name
    );
}

// Function — isReactMemberExpressionIdentifier
// True if `node`'s parent is a MemberExpression whose object is the
// `React` identifier (e.g., `React.useState`).
export function isReactMemberExpressionIdentifier(node: TypeScriptEsTree.Identifier): boolean {
    if(!node.parent || node.parent.type !== AST_NODE_TYPES.MemberExpression) return false;
    return node.parent.object.type === AST_NODE_TYPES.Identifier && node.parent.object.name === 'React';
}

/*
 * Function — isReactQualifiedNameIdentifier
 * True if `node` is part of a TSQualifiedName rooted at `React` (e.g.,
 * `React.FC` in a type position). The check is one level deep — `React.FC`
 * rather than `React.foo.bar` — which matches the original predicate from
 * the naming rule.
 */
export function isReactQualifiedNameIdentifier(node: TypeScriptEsTree.Identifier): boolean {
    if(!node.parent || node.parent.type !== AST_NODE_TYPES.TSQualifiedName) return false;
    return node.parent.left.type === AST_NODE_TYPES.Identifier && node.parent.left.name === 'React';
}

/*
 * Function — isQualifiedNameMemberIdentifier
 * True if `node` is the right-hand member of a TSQualifiedName — the `Config` in
 * `TSESLint.FlatConfig.Config`, at any depth. The name belongs to whatever declared
 * the namespace, so it is no more ours to rename than a property read off an
 * imported object, which `isMemberExpressionPropertyIdentifier` already skips for
 * the same reason. Without this a third-party type surface reads as our own naming:
 * typescript-eslint spells its own config type `Config`, and no rename here can
 * change that.
 *
 * The left-hand root is deliberately still judged, since a locally declared
 * namespace is ours and its name should read like it.
 */
export function isQualifiedNameMemberIdentifier(node: TypeScriptEsTree.Identifier): boolean {
    if(!node.parent || node.parent.type !== AST_NODE_TYPES.TSQualifiedName) return false;
    return node.parent.right === node;
}

/*
 * Helper for `isReactReferencePropertyContext` — true if the parameter
 * pattern is an ObjectPattern (or an AssignmentPattern wrapping one) that
 * destructures `ref` shorthand. Ignores deeper nested patterns since React
 * 19's ref-as-property only ever sits at the top level of the properties
 * object.
 */
function objectPatternHasReferenceShorthand(parameter: TypeScriptEsTree.Node): boolean {
    let pattern: TypeScriptEsTree.Node = parameter;
    if(pattern.type === AST_NODE_TYPES.AssignmentPattern) pattern = pattern.left;
    if(pattern.type !== AST_NODE_TYPES.ObjectPattern) return false;
    for(const property of pattern.properties) {
        if(property.type !== AST_NODE_TYPES.Property) continue;
        if(property.computed) continue;
        if(property.key.type !== AST_NODE_TYPES.Identifier || property.key.name !== 'ref') continue;
        return true;
    }
    return false;
}

/*
 * Function — isReactReferencePropertyContext
 * True if this `ref` identifier is participating in React 19's ref-as-property
 * pattern — interface member, destructure shorthand at a function parameter,
 * or expression reference resolving to such a destructure binding. Lets the
 * canonical `ref` name survive the abbreviation rule, since React 19 made
 * `ref` a regular property on plain function components and any other name
 * would silently break ref forwarding for consumers.
 *
 * Recognized AST contexts:
 *   - TSPropertySignature key (e.g., `interface FooProperties { ref?: React.Ref<T> }`)
 *   - Object literal / destructure pattern key (e.g., `{ ref }` shorthand)
 *   - Expression-position references whose binding traces to an enclosing
 *     function whose parameter destructures `ref` from a properties object pattern
 */
export function isReactReferencePropertyContext(node: TypeScriptEsTree.Identifier): boolean {
    if(node.name !== 'ref') return false;

    if(!node.parent) return false;

    // TSPropertySignature key — `ref?: React.Ref<T>` in an interface/type
    if(node.parent.type === AST_NODE_TYPES.TSPropertySignature && node.parent.key === node && !node.parent.computed) {
        return true;
    }

    // Property key (covers both object literals and destructure patterns)
    if(node.parent.type === AST_NODE_TYPES.Property && node.parent.key === node && !node.parent.computed) {
        return true;
    }

    // Expression-position reference. Walk up looking for an enclosing
    // function whose parameters include an ObjectPattern destructuring `ref`
    // as a shorthand. If found, this identifier is the legitimate React 19
    // ref binding being forwarded onward (e.g., `<Child ref={ref} />`).
    let current: TypeScriptEsTree.Node | undefined = node.parent;
    while(current) {
        if(
            current.type === AST_NODE_TYPES.FunctionDeclaration ||
            current.type === AST_NODE_TYPES.FunctionExpression ||
            current.type === AST_NODE_TYPES.ArrowFunctionExpression
        ) {
            for(const parameter of current.params) {
                if(objectPatternHasReferenceShorthand(parameter)) return true;
            }
        }
        current = current.parent;
    }

    return false;
}

/*
 * Scope-name walkers.
 *
 * These answer "what is this identifier syntactically inside of?" — a pure AST question with no
 * framework in it. A naming rule uses them to exempt an identifier whose spelling is dictated by
 * the enclosing declaration rather than chosen by the author, e.g. a framework's required parameter
 * name inside a framework-recognized function.
 */

// Walk up the parent chain to find the enclosing function and return its name, if any.
// Exported for naming rules that exempt identifiers by their enclosing scope.
export function getEnclosingFunctionName(node: TypeScriptEsTree.Node): string | null {
    let current: TypeScriptEsTree.Node | undefined = node.parent;
    while(current) {
        if(
            current.type === AST_NODE_TYPES.FunctionDeclaration ||
            current.type === AST_NODE_TYPES.FunctionExpression ||
            current.type === AST_NODE_TYPES.ArrowFunctionExpression
        ) {
            // Named function declaration
            if(current.type === AST_NODE_TYPES.FunctionDeclaration && current.id) {
                return current.id.name;
            }
            // Arrow or expression assigned to a variable
            if(
                current.parent &&
                current.parent.type === AST_NODE_TYPES.VariableDeclarator &&
                current.parent.id.type === AST_NODE_TYPES.Identifier
            ) {
                return current.parent.id.name;
            }
            return null;
        }
        current = current.parent;
    }
    return null;
}

// Walk up the parent chain to find the enclosing interface or type alias declaration name.
// Returns the name if found, null otherwise.
// Covers: TSInterfaceDeclaration, TSTypeAliasDeclaration
export function getEnclosingTypeDeclarationName(node: TypeScriptEsTree.Node): string | null {
    let current: TypeScriptEsTree.Node | undefined = node.parent;
    while(current) {
        if(current.type === AST_NODE_TYPES.TSInterfaceDeclaration && current.id) {
            return current.id.name;
        }
        if(current.type === AST_NODE_TYPES.TSTypeAliasDeclaration && current.id) {
            return current.id.name;
        }
        current = current.parent;
    }
    return null;
}
