/*
 * React Iframe Missing Sandbox — eslint-plugin-react's `iframe-missing-sandbox`, taught the ruling cohere
 * makes on where the dangerous pair is dangerous
 *
 * Upstream reports `allow-scripts allow-same-origin` on every iframe. The escape it warns about needs both
 * tokens and a framed document in the framing page's own origin, since only then can the frame's script
 * reach the parent and strip its own `sandbox`. A cross-origin document gets its own origin back from
 * `allow-same-origin`, which is what a YouTube player needs for its own storage, and it can reach nothing of
 * ours whatever its tokens. cohere is silent on the pair only when the frame is provably cross-origin, and
 * reports it when the origin is the page's or unknown, since a dynamic `src` that resolves same-origin is the
 * case the warning exists for (cohere's react/iframe_missing_sandbox.go, #3rxx2y9). www's
 * HomePagePodcastSection embeds youtube-nocookie.com with the pair, so ESLint reported it and cohere did not
 * (#p67vev4).
 *
 * This runs the upstream rule and drops an `invalidCombination` report only when the frame provably loads
 * another origin, read in member order as cohere reads it. A `srcDoc` takes the page's origin and wins over
 * `src`, no `src` at all is `about:blank`, which inherits it, and a spread, or any member this cannot name,
 * after the last `src` leaves the rendered `src` unknown: all three report. A `src` value is decided from its
 * text, a template from its head alone, a `const` from its initializer, and anything else from its type's
 * string and template literal constituents, every one of which must be cross-origin. Without type
 * information a value with no text proves nothing. The invalid-token and missing-attribute reports are
 * upstream's, untouched. NexusReactPlugins registers it in place of the upstream rule under the same name, so
 * the engines compare it as `react/iframe-missing-sandbox`.
 */

// Dependencies - Third-party
import EsLintPluginReact from 'eslint-plugin-react';
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import type { EsTreeNodeOfKindType, EsTreeNodeType } from '@nexus/code-quality/lint/utilities/EsTreeNodeTypes';
import { isTypeScriptNode, isTypeScriptProgram } from '@nexus/code-quality/lint/utilities/ParserServicesUtilities';

// Dependencies - Types
import type { Rule } from 'eslint';

const reactIframeMissingSandbox = EsLintPluginReact.rules['iframe-missing-sandbox'];

// Whether text is a URL scheme: a letter, then letters, digits, `+`, `-` or `.`. Text before a colon that
// fails this is a relative path, not a scheme
function isScheme(text: string): boolean {
    return /^[a-z][a-z0-9+.-]*$/u.test(text);
}

// What URL text proves about the framed document's origin
type OriginType = 'Same' | 'Cross' | 'Unknown';

// The text after an absolute URL's scheme or a protocol-relative `//`: another origin once its host is
// complete, which a delimiter proves in a prefix, and unknown before
function hostOrigin(rest: string, complete: boolean): OriginType {
    const end = rest.search(/[/?#]/u);
    const host = end === -1 ? rest : rest.slice(0, end);
    if(host === '' || (end === -1 && !complete)) return 'Unknown';
    return 'Cross';
}

/*
 * What URL text proves about the framed document's origin, cohere's iframeMissingSandboxClassifyUrl.
 * `complete` is false for a template's head, whose substitution may still change what the text means. A
 * relative reference is the page's origin, and so are `about:`, `blob:` and `javascript:`, whose documents
 * inherit their creator's. An `http:` or `https:` URL or a protocol-relative `//host` whose host is complete
 * is another origin, as are a `data:` URL, whose origin is opaque, and every other scheme. A prefix that stops
 * before that is settled is unknown. The URL parser drops tabs and newlines, strips leading spaces and
 * controls, reads a backslash as a slash and ignores how many slashes follow a special scheme, so the text is
 * normalised the same way first
 */
function classifyUrl(text: string, complete: boolean): OriginType {
    // Leading spaces and controls are every character at or below U+0020
    let start = 0;
    while(start < text.length && text.charCodeAt(start) <= 0x20) start += 1;
    const normalized = text
        .slice(start)
        .toLowerCase()
        .replace(/[\t\n\r]/gu, '')
        .replace(/\\/gu, '/');
    if(normalized.startsWith('//')) return hostOrigin(normalized.slice(2), complete);
    const end = normalized.search(/[:/?#]/u);
    // A bare reference like `embed.html` is relative. A prefix with no delimiter yet is not decided:
    // `${scheme}` may still follow it
    if(end === -1) return complete ? 'Same' : 'Unknown';
    const scheme = normalized.slice(0, end);
    if(normalized[end] === ':' && isScheme(scheme)) {
        if(['about', 'blob', 'javascript'].includes(scheme)) return 'Same';
        if(scheme === 'http' || scheme === 'https')
            return hostOrigin(normalized.slice(end + 1).replace(/^\/+/u, ''), complete);
        return 'Cross';
    }
    // A lone slash becomes protocol-relative if the substitution after it starts with another
    if(normalized === '/' && !complete) return 'Unknown';
    return 'Same';
}

// What an iframe's members say about where its document comes from, gathered in member order
interface FrameInterface {
    sourceDocument: boolean;
    sourceSeen: boolean;
    // The last `src`'s value, or null when it is present and unreadable, as a bare `<iframe src />`
    sourceValue: EsTreeNodeType | null;
    opaqueAfterSource: boolean;
}

// The upstream rule, with each invalidCombination report dropped on a frame provably loading another origin
export const ReactIframeMissingSandboxRule: Rule.RuleModule = {
    meta: reactIframeMissingSandbox.meta,
    create: function(context) {
        const services: unknown = context.sourceCode.parserServices;
        const program: unknown = services instanceof Object && 'program' in services ? services.program : undefined;
        const nodeMap: unknown =
            services instanceof Object && 'esTreeNodeToTSNodeMap' in services
                ? services.esTreeNodeToTSNodeMap
                : undefined;
        // typescript-estree keeps the node map as a WeakMap, keyed by ESTree node
        const checker =
            isTypeScriptProgram(program) && nodeMap instanceof WeakMap ? program.getTypeChecker() : undefined;

        // Whether a TypeScript node's text fixes another origin: a string literal, a template's head, or, once,
        // the initializer of a `const` it names
        function typeScriptTextIsCrossOrigin(node: TypeScript.Node, followConst: boolean): boolean {
            if(TypeScript.isStringLiteral(node) || TypeScript.isNoSubstitutionTemplateLiteral(node)) {
                return classifyUrl(node.text, true) === 'Cross';
            }
            if(TypeScript.isTemplateExpression(node)) return classifyUrl(node.head.text, false) === 'Cross';
            if(followConst && checker !== undefined && TypeScript.isIdentifier(node)) {
                const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
                if(
                    declaration !== undefined &&
                    TypeScript.isVariableDeclaration(declaration) &&
                    (TypeScript.getCombinedNodeFlags(declaration) & TypeScript.NodeFlags.Const) !== 0 &&
                    declaration.initializer !== undefined
                ) {
                    return typeScriptTextIsCrossOrigin(declaration.initializer, false);
                }
            }
            return false;
        }

        // Whether every value a `src` with no text of its own can take is a string or template literal type
        // that fixes another origin. Without type information it proves nothing
        function typeIsCrossOrigin(node: TypeScript.Node): boolean {
            if(checker === undefined) return false;
            const type = checker.getTypeAtLocation(node);
            return (type.isUnion() ? type.types : [type]).every(function(part) {
                if(part.isStringLiteral()) return classifyUrl(part.value, true) === 'Cross';
                if((part.flags & TypeScript.TypeFlags.TemplateLiteral) !== 0) {
                    const [head] = (part as TypeScript.TemplateLiteralType).texts;
                    return head !== undefined && classifyUrl(head, false) === 'Cross';
                }
                return false;
            });
        }

        // Whether a `src` value provably loads another origin: its text when it has one, a template's head, a
        // `const`'s initializer, else its type
        function valueIsCrossOrigin(source: EsTreeNodeType | null): boolean {
            if(source === null) return false;
            if(source.type === 'Literal') {
                return typeof source.value === 'string' && classifyUrl(source.value, true) === 'Cross';
            }
            if(source.type === 'TemplateLiteral') {
                const head = source.quasis[0]?.value.cooked;
                return (
                    head !== undefined &&
                    head !== null &&
                    classifyUrl(head, source.expressions.length === 0) === 'Cross'
                );
            }
            const node: unknown = nodeMap instanceof WeakMap ? nodeMap.get(source) : undefined;
            if(!isTypeScriptNode(node)) return false;
            return typeScriptTextIsCrossOrigin(node, true) || typeIsCrossOrigin(node);
        }

        // Whether the frame the members describe provably loads an origin other than the framing page's
        function provablyCrossOrigin(frame: FrameInterface): boolean {
            if(frame.sourceDocument || frame.opaqueAfterSource || !frame.sourceSeen) return false;
            return valueIsCrossOrigin(frame.sourceValue);
        }

        // The frame a JSX opening element's attributes describe. A spread may supply `src` or `srcDoc`
        function jsxFrame(element: Rule.Node): FrameInterface {
            const frame: FrameInterface = {
                sourceDocument: false,
                sourceSeen: false,
                sourceValue: null,
                opaqueAfterSource: false,
            };
            const attributes: unknown[] =
                'attributes' in element && Array.isArray(element.attributes) ? element.attributes : [];
            for(const attribute of attributes) {
                if(!(attribute instanceof Object) || !('type' in attribute)) continue;
                if(attribute.type !== 'JSXAttribute') {
                    frame.opaqueAfterSource = true;
                    continue;
                }
                const name =
                    'name' in attribute && attribute.name instanceof Object && 'name' in attribute.name
                        ? attribute.name.name
                        : undefined;
                const value = 'value' in attribute ? attribute.value : null;
                if(name === 'src') {
                    // A bare `src`, or `src={}`, is present and unreadable; an expression container holds its value
                    let sourceValue: unknown = value;
                    if(value instanceof Object && 'type' in value && value.type === 'JSXExpressionContainer') {
                        sourceValue = 'expression' in value ? value.expression : null;
                    }
                    const readable =
                        sourceValue instanceof Object &&
                        'type' in sourceValue &&
                        sourceValue.type !== 'JSXEmptyExpression';
                    frame.sourceSeen = true;
                    frame.sourceValue = readable ? (sourceValue as EsTreeNodeType) : null;
                    frame.opaqueAfterSource = false;
                }
                else if(name === 'srcDoc' || name === 'srcdoc') {
                    frame.sourceDocument = true;
                }
            }
            return frame;
        }

        // The frame a createElement call's props object describes. A quoted `src` key supplies `src` as surely
        // as a bare one, and a computed key, a spread, a getter or a method named `src` is opaque
        function propertiesFrame(call: EsTreeNodeOfKindType<'CallExpression'>): FrameInterface {
            const frame: FrameInterface = {
                sourceDocument: false,
                sourceSeen: false,
                sourceValue: null,
                opaqueAfterSource: false,
            };
            const properties = call.arguments[1]?.type === 'ObjectExpression' ? call.arguments[1].properties : [];
            for(const property of properties) {
                let name = '';
                if(property.type === 'Property' && !property.computed) {
                    if(property.key.type === 'Identifier') name = property.key.name;
                    else if(property.key.type === 'Literal' && typeof property.key.value === 'string')
                        name = property.key.value;
                }
                const plain = property.type === 'Property' && property.kind === 'init' && !property.method;
                if(name === 'src' && plain) {
                    // A shorthand's value is the binding it names, which the checker types
                    frame.sourceSeen = true;
                    frame.sourceValue = property.value;
                    frame.opaqueAfterSource = false;
                }
                else if(name === 'srcDoc' || name === 'srcdoc') {
                    frame.sourceDocument = true;
                }
                else if(name === '' || name === 'src') {
                    frame.opaqueAfterSource = true;
                }
            }
            return frame;
        }

        // ESLint freezes the context, so the override sits on an object that inherits from it, as
        // RequireAwaitRule's does
        const filteringContext = Object.create(context, {
            report: {
                value: function(descriptor: Rule.ReportDescriptor): void {
                    if(
                        'messageId' in descriptor &&
                        descriptor.messageId === 'invalidCombination' &&
                        'node' in descriptor
                    ) {
                        const node = descriptor.node as Rule.Node;
                        const frame = node.type === 'CallExpression' ? propertiesFrame(node) : jsxFrame(node);
                        if(provablyCrossOrigin(frame)) return;
                    }
                    context.report(descriptor);
                },
            },
        }) as typeof context;
        return reactIframeMissingSandbox.create(filteringContext);
    },
};
