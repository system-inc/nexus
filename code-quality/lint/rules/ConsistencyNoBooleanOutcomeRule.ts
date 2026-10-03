/*
 * Consistency, No Boolean Outcome
 *
 * Flags result shapes that report how an operation turned out with a boolean flag (`success`,
 * `succeeded`, `ok`, `isSuccess`, `failed`, `isError`) paired with an error or value field. Reach for
 * a named outcome instead:
 *
 *     export type PostOutcomeType =
 *         | { outcome: 'Found'; value: PostView }
 *         | { outcome: 'NotFound'; message: string };
 *
 * A boolean collapses every way an operation can turn out into one bit, at the moment the
 * distinction is cheapest to keep. "Not shaped like a code at all" and "shaped like one, but no such
 * code exists" are different facts a caller usually wants to act on. A named member set also stops
 * framing ordinary answers as failures: a lookup that finds nothing is an answer, not a fault.
 *
 * The rule fires only when a boolean-outcome name appears alongside an error or value field, so a
 * bare `isVisible` or a lone `succeeded` column on a database row is left alone. Three more shapes
 * are skipped structurally, because they are not ours to name: React properties (`*Properties`),
 * where `isError` is display state; interfaces carrying TanStack's own field set (`isLoading` beside
 * `isError`) or every field of a third-party wire envelope (Cloudflare API v4's); and generated files.
 *
 * Telemetry envelopes are exempt by the `allowedTypeNames` option: interfaces carrying timing or cost
 * on both paths, since a failed model call still bills. Splitting those into a union puts the cost in
 * the success arm and loses it where it is needed.
 *
 * No autofix. Naming the ways an operation can turn out is the judgment the pattern exists for, and
 * a rule cannot make it.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'booleanOutcome';

interface OptionsInterface {
    allowedTypeNames?: string[];
}

// Names that claim to say how an operation turned out. `ok` belongs here despite also being the
// `fetch` Response field, because the rule fires on declaration sites, never on a property read.
const outcomeFlagNames = new Set(['success', 'succeeded', 'ok', 'isSuccess', 'isOk', 'failed', 'isError', 'isFailure']);

// Presence of one of these turns a boolean flag into a result envelope rather than ordinary state.
const resultCompanionNames = new Set(['error', 'errors', 'message', 'value', 'result', 'reason', 'data']);

// TanStack Query's own fields. An interface carrying one beside its flag is mirroring a third-party
// result rather than declaring one, so the naming is not ours.
const thirdPartyRequestFieldNames = new Set(['isLoading', 'isPending', 'isFetching', 'isRefetching', 'status']);

// Result envelopes another system defines and sends over the wire, each the full field set its
// documentation gives. An interface carrying every field of one is mirroring that system's result
// rather than declaring our own. The whole set is required, so a shape of our own that shares a field
// or two with one is still reported.
const thirdPartyEnvelopes = [
    // Every Cloudflare API v4 response, success or failure:
    // https://developers.cloudflare.com/email-service/api/send-emails/rest-api/
    { name: 'Cloudflare API v4', fields: ['success', 'errors', 'messages', 'result'] },
];

// A literal `success: true` arm inside an already-discriminated union is fine, so only a bare
// `boolean` counts.
function isBooleanAnnotation(annotation: TypeScriptEsTree.TypeNode | undefined): boolean {
    if(!annotation) return false;
    return annotation.type === AST_NODE_TYPES.TSBooleanKeyword;
}

// Plain identifier keys only, so a computed or string-literal key is skipped.
function propertyNamesFromMembers(
    members: TypeScriptEsTree.TypeElement[],
): Map<string, TypeScriptEsTree.TSPropertySignature> {
    const names = new Map<string, TypeScriptEsTree.TSPropertySignature>();
    members.forEach(function(member) {
        if(member.type !== AST_NODE_TYPES.TSPropertySignature) return;
        if(member.computed) return;
        if(member.key.type !== AST_NODE_TYPES.Identifier) return;
        names.set(member.key.name, member);
    });
    return names;
}

// A member list is an envelope when it carries a boolean outcome flag plus a companion field.
// Returns the flag property so the report can point at it.
function findBooleanOutcomeFlag(members: TypeScriptEsTree.TypeElement[]): TypeScriptEsTree.TSPropertySignature | null {
    const properties = propertyNamesFromMembers(members);

    let flagProperty: TypeScriptEsTree.TSPropertySignature | null = null;
    let flagName = '';
    for(const [name, property] of properties) {
        if(!outcomeFlagNames.has(name)) continue;
        if(!isBooleanAnnotation(property.typeAnnotation?.typeAnnotation)) continue;
        flagProperty = property;
        flagName = name;
        break;
    }
    if(flagProperty === null) return null;

    // A flag on its own is state, not a result. Require a companion.
    const hasCompanion = Array.from(properties.keys()).some(function(name) {
        return name !== flagName && resultCompanionNames.has(name);
    });
    if(!hasCompanion) return null;

    // Mirroring a third-party request result, not declaring our own.
    const mirrorsThirdPartyRequest = Array.from(properties.keys()).some(function(name) {
        return thirdPartyRequestFieldNames.has(name);
    });
    if(mirrorsThirdPartyRequest) return null;

    // Mirroring a third-party wire envelope, every one of its documented fields.
    const mirrorsThirdPartyEnvelope = thirdPartyEnvelopes.some(function(envelope) {
        return envelope.fields.every(function(field) {
            return properties.has(field);
        });
    });
    if(mirrorsThirdPartyEnvelope) return null;

    // `isSuccess` and `isError` together describe one settled state from two sides, which is the
    // third-party request shape rather than an envelope.
    if(properties.has('isSuccess') && properties.has('isError')) return null;

    return flagProperty;
}

export default createLintRule<[OptionsInterface], MessageIdsType>({
    name: 'consistency-no-boolean-outcome',
    meta: {
        type: 'suggestion',
        docs: {
            description:
                'Disallow boolean result flags such as `success` or `ok` paired with an error or value field. Use the outcome-kind envelope instead.',
        },
        messages: {
            booleanOutcome:
                '`{{name}}: boolean` on {{declaration}} collapses every outcome into one bit. Return a named outcome instead, a union of `outcome` members naming each way the operation can turn out, with the payload on the arm that carries it. Suggested name: {{suggested}}OutcomeType.',
        },
        schema: [
            {
                type: 'object',
                properties: {
                    allowedTypeNames: {
                        type: 'array',
                        items: { type: 'string' },
                    },
                },
                additionalProperties: false,
            },
        ],
    },
    defaultOptions: [{}],
    create(context, [options]) {
        const allowedTypeNames = new Set(options.allowedTypeNames ?? []);

        // Generated output belongs to its generator, not to us.
        if(context.filename.includes('/generated/') || context.filename.includes('.generated.')) {
            return {};
        }

        // Strip the role suffix so the suggestion reads right: `ClaudeCallResultInterface` gives
        // `ClaudeCall`.
        function suggestedBaseName(declarationName: string): string {
            return declarationName.replace(/(Interface|Type|Result|Response|Properties)+$/, '') || declarationName;
        }

        function reportWhenBooleanOutcome(
            members: TypeScriptEsTree.TypeElement[],
            declarationName: string,
            declarationKind: string,
        ) {
            if(allowedTypeNames.has(declarationName)) return;

            // React props describe what to render, not how an operation turned
            // out, so an `isError` there is display state the parent hands down.
            if(declarationName.endsWith('Properties')) return;

            const flagProperty = findBooleanOutcomeFlag(members);
            if(flagProperty === null) return;
            if(flagProperty.key.type !== AST_NODE_TYPES.Identifier) return;

            context.report({
                node: flagProperty,
                messageId: 'booleanOutcome',
                data: {
                    name: flagProperty.key.name,
                    declaration: `${declarationKind} ${declarationName}`,
                    suggested: suggestedBaseName(declarationName),
                },
            });
        }

        return {
            TSInterfaceDeclaration(node: TypeScriptEsTree.TSInterfaceDeclaration) {
                reportWhenBooleanOutcome(node.body.body, node.id.name, 'interface');
            },
            TSTypeAliasDeclaration(node: TypeScriptEsTree.TSTypeAliasDeclaration) {
                // Only a bare type literal is a struct. A union alias is already
                // discriminated and is the shape this rule steers toward.
                if(node.typeAnnotation.type !== AST_NODE_TYPES.TSTypeLiteral) return;
                reportWhenBooleanOutcome(node.typeAnnotation.members, node.id.name, 'type');
            },
        };
    },
});
