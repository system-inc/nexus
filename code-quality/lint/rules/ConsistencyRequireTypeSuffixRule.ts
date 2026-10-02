/*
 * Consistency — Require Type Suffix
 * Enforces our role-suffix convention on declarations:
 *   - `type X` aliases must end in `Type`
 *   - `interface X` declarations must end in `Interface` or `Properties`
 *   - `const X = { ... } as const` enum-shaped objects must end in `Kind`
 *
 * Reading mid-file, the suffix tells you the role at a glance:
 * `OrderType` is a type alias, `OrderProperties` is a React props interface,
 * `OperatorKind` is an enum-shaped const. No autofix — the new name is a
 * judgment call that depends on what the value represents.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'noTypeAliasSuffix' | 'noInterfaceSuffix' | 'noConstEnumSuffix';

/*
 * Detect const-enum shape: object literal wrapped in `as const` whose every
 * property is `KeyName: 'KeyName'`, with the key name and the string value matching
 * exactly. This is the structural signature of a discriminated value set
 * where the runtime form is the type form, which is what the Kind/KindType
 * convention applies to.
 *
 * Lookup tables (CSS class maps, ID-by-name dictionaries, frontend-to-wire
 * name translations) are structurally `{ key: 'unrelated string' } as const`
 * too, but they aren't enums — keys are labels and values are unrelated data.
 * The `key === value` check filters them out cleanly. Computed-property keys
 * (`[OtherEnum.X]: 'something'`) also fail this check, which is correct: those
 * are typed maps over an existing kind, not new kinds.
 */
function isConstEnumShape(node: TypeScriptEsTree.VariableDeclarator): boolean {
    const initializer = node.init;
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
        if(property.key.type !== AST_NODE_TYPES.Identifier) return false;
        if(property.value.type !== AST_NODE_TYPES.Literal) return false;
        if(typeof property.value.value !== 'string') return false;
        return property.key.name === property.value.value;
    });
}

export default createLintRule<[], MessageIdsType>({
    name: 'consistency-require-type-suffix',
    meta: {
        type: 'suggestion',
        docs: {
            description:
                'Require role-suffixes on declarations: types end in "Type", "Properties", "Interface", or "Options"; interfaces in "Interface", "Properties", or "Options"; const enums in "Kind".',
        },
        messages: {
            noTypeAliasSuffix:
                'Type alias "{{name}}" should end in "Type", "Properties", "Interface", or "Options". Rename to "{{name}}Type", "{{name}}Properties" if it shapes React component props, "{{name}}Options" if it is an options/config bag, or convert to an interface and use "{{name}}Interface".',
            noInterfaceSuffix:
                'Interface "{{name}}" should end in "Interface", "Properties", or "Options". Rename to "{{name}}Interface", "{{name}}Properties" if it shapes React component props, or "{{name}}Options" if it is an options/config bag.',
            noConstEnumSuffix:
                'Const enum-shaped object "{{name}}" should end in "Kind". Rename to "{{name}}Kind" with a paired "{{name}}KindType" type alias: `export const {{name}}Kind = { ... } as const; export type {{name}}KindType = (typeof {{name}}Kind)[keyof typeof {{name}}Kind];`',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        return {
            TSTypeAliasDeclaration(node: TypeScriptEsTree.TSTypeAliasDeclaration) {
                if(node.id.name.endsWith('Type')) return;
                if(node.id.name.endsWith('Properties')) return;
                if(node.id.name.endsWith('Interface')) return;
                if(node.id.name.endsWith('Options')) return;

                context.report({
                    node: node.id,
                    messageId: 'noTypeAliasSuffix',
                    data: { name: node.id.name },
                });
            },

            TSInterfaceDeclaration(node: TypeScriptEsTree.TSInterfaceDeclaration) {
                if(node.id.name.endsWith('Interface')) return;
                if(node.id.name.endsWith('Properties')) return;
                if(node.id.name.endsWith('Options')) return;

                context.report({
                    node: node.id,
                    messageId: 'noInterfaceSuffix',
                    data: { name: node.id.name },
                });
            },

            VariableDeclarator(node: TypeScriptEsTree.VariableDeclarator) {
                if(node.id.type !== AST_NODE_TYPES.Identifier) return;
                if(!isConstEnumShape(node)) return;
                if(node.id.name.endsWith('Kind')) return;

                context.report({
                    node: node.id,
                    messageId: 'noConstEnumSuffix',
                    data: { name: node.id.name },
                });
            },
        };
    },
});
