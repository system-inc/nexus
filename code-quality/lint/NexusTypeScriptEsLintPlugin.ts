/*
 * typescript-eslint's plugin, with two of its rules taught the exemption cohere makes for a nominal brand.
 *
 * A `declare` field emits nothing at runtime. Its job is to make a type nominal, as Base's
 * `declare private readonly __brand: MessageType` ties a binding to its message type, so nothing reading
 * it is the design rather than dead weight. cohere does not report it under
 * `@typescript-eslint/no-unused-private-class-members` (cohere 73c26973), nor a class type parameter whose
 * use is that field's type under `@typescript-eslint/no-unnecessary-type-parameters` (cohere 9dc3c06b).
 * typescript-eslint reports both. That is a difference in what the engines decide, which the parity check
 * cannot see, since both run the rule (#jzhxc0y).
 *
 * The two rules here run typescript-eslint's own implementation and drop a report only on exactly those
 * shapes, nothing wider. Everything else in the plugin is typescript-eslint's, unchanged.
 *
 * Flat config refuses a second plugin object under one name ("Cannot redefine plugin"), so this plugin
 * has to replace typescript-eslint's everywhere it is registered. A consumer spreads
 * `withNexusTypeScriptEsLintPlugin(TypeScriptEsLint.configs.recommended)` rather than the configs
 * themselves, and registers `NexusTypeScriptEsLintPlugin` wherever it would name the plugin directly.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLintUtilities, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

type RuleModuleType = TypeScriptEsLintUtilities.RuleModule<string, readonly unknown[]>;

// A rule that runs another rule and drops each report whose node the exemption names
function ruleWithoutReportsOn(rule: RuleModuleType, isExempt: (node: TypeScriptEsTree.Node) => boolean): RuleModuleType {
    return {
        ...rule,
        create: function(context) {
            const filteringContext = Object.create(context, {
                report: {
                    value: function(descriptor: TypeScriptEsLintUtilities.ReportDescriptor<string>) {
                        if('node' in descriptor && isExempt(descriptor.node as TypeScriptEsTree.Node)) {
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

// True for an ESTree node, as opposed to a token list, a location or a primitive on one
function isNode(value: unknown): value is TypeScriptEsTree.Node {
    return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';
}

// True when a type annotation references the type parameter of this name
function typeNamesParameter(node: TypeScriptEsTree.Node, parameterName: string): boolean {
    if(node.type === AST_NODE_TYPES.TSTypeReference && node.typeName.type === AST_NODE_TYPES.Identifier && node.typeName.name === parameterName) {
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

// typescript-eslint's plugin, with its two brand-blind rules taught cohere's exemption
export const NexusTypeScriptEsLintPlugin = {
    ...TypeScriptEsLint.plugin,
    rules: {
        ...typeScriptEsLintRules,
        'no-unused-private-class-members': ruleWithoutReportsOn(
            typeScriptEsLintRule('no-unused-private-class-members'),
            isDeclareFieldName,
        ),
        'no-unnecessary-type-parameters': ruleWithoutReportsOn(
            typeScriptEsLintRule('no-unnecessary-type-parameters'),
            isPhantomBrandParameter,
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
