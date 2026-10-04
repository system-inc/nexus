/*
 * React Iframe Missing Sandbox — eslint-plugin-react's `iframe-missing-sandbox`, taught the ruling cohere
 * makes on where the dangerous pair is dangerous
 *
 * Upstream reports `allow-scripts allow-same-origin` on every iframe. The escape it warns about needs both
 * tokens and a framed document in the framing page's own origin, since only then can the frame's script
 * reach the parent and strip its own `sandbox`. A cross-origin document gets its own origin back from
 * `allow-same-origin`, which is what a YouTube player needs for its own storage, and it can reach nothing of
 * ours whatever its tokens. cohere reports the pair only when the frame is provably same-origin (cohere's
 * react/iframe_missing_sandbox.go). www's HomePagePodcastSection embeds youtube-nocookie.com with the pair,
 * so ESLint reported it and cohere did not (#p67vev4).
 *
 * This runs the upstream rule and drops an `invalidCombination` report unless the frame provably shares the
 * page's origin, read in member order as cohere reads it. A `srcDoc` always does, and wins over `src`. No
 * `src` at all is `about:blank`, which inherits the parent. A spread, or any member this cannot name, after
 * the last `src` makes the rendered `src` unknown. A `src` value is decided from its text, a template from
 * its head alone, and anything else from its type's string and template literal constituents, where one
 * same-origin constituent is enough. Without type information a value with no text proves nothing. The
 * invalid-token and missing-attribute reports are upstream's, untouched. NexusReactPlugins registers it in
 * place of the upstream rule under the same name, so the engines compare it as `react/iframe-missing-sandbox`.
 */

// Dependencies - Third-party
import EsLintPluginReact from 'eslint-plugin-react';
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { isTypeScriptNode, isTypeScriptProgram } from '@nexus/code-quality/lint/utilities/ParserServicesUtilities';

// Dependencies - Types
import type { Rule } from 'eslint';
import type * as EsTree from 'estree';

const reactIframeMissingSandbox = EsLintPluginReact.rules['iframe-missing-sandbox'];

// Whether text is a URL scheme: a letter, then letters, digits, `+`, `-` or `.`. Text before a colon that
// fails this is a relative path, not a scheme
function isScheme(text: string): boolean {
    return /^[a-z][a-z0-9+.-]*$/u.test(text);
}

/*
 * Whether URL text provably loads a document in the framing page's origin, cohere's
 * iframeMissingSandboxUrlIsSameOrigin. `complete` is false for a template's head, whose substitution may
 * still change what the text means. A relative reference is same-origin, and so are `about:`, `blob:` and
 * `javascript:`, whose documents inherit their creator's origin. An absolute or protocol-relative URL, a
 * `data:` URL and every other scheme prove nothing. The URL parser drops tabs and newlines, strips leading
 * spaces and controls and reads a backslash as a slash, so the text is normalised the same way first
 */
function urlIsSameOrigin(text: string, complete: boolean): boolean {
    // Leading spaces and controls are every character at or below U+0020
    let start = 0;
    while(start < text.length && text.charCodeAt(start) <= 0x20) start += 1;
    const normalized = text
        .slice(start)
        .toLowerCase()
        .replace(/[\t\n\r]/gu, '')
        .replace(/\\/gu, '/');
    if(normalized.startsWith('//')) return false;
    const end = normalized.search(/[:/?#]/u);
    // A bare reference like `embed.html` is relative. A prefix with no delimiter yet is not decided:
    // `${scheme}` may still follow it
    if(end === -1) return complete;
    if(normalized[end] === ':' && isScheme(normalized.slice(0, end))) {
        return ['about', 'blob', 'javascript'].includes(normalized.slice(0, end));
    }
    // A lone slash becomes protocol-relative if the substitution after it starts with another
    if(normalized === '/') return complete;
    return true;
}

// What an iframe's members say about where its document comes from, gathered in member order
interface FrameInterface {
    sourceDocument: boolean;
    sourceSeen: boolean;
    // The last `src`'s value, or null when it is present and unreadable, as a bare `<iframe src />`
    sourceValue: EsTree.Node | null;
    opaqueAfterSource: boolean;
}

// The upstream rule, with each invalidCombination report dropped on a frame not provably same-origin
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

        // Whether a value with no text of its own is typed as some string or template literal that is
        // same-origin. Without type information it proves nothing
        function typeIsSameOrigin(value: EsTree.Node): boolean {
            const node: unknown = nodeMap instanceof WeakMap ? nodeMap.get(value) : undefined;
            if(checker === undefined || !isTypeScriptNode(node)) return false;
            const type = checker.getTypeAtLocation(node);
            return (type.isUnion() ? type.types : [type]).some(function(part) {
                if(part.isStringLiteral()) return urlIsSameOrigin(part.value, true);
                if((part.flags & TypeScript.TypeFlags.TemplateLiteral) !== 0) {
                    const [head] = (part as TypeScript.TemplateLiteralType).texts;
                    return head !== undefined && urlIsSameOrigin(head, false);
                }
                return false;
            });
        }

        // Whether a `src` value is same-origin: its text when it has one, a template's head, else its type
        function valueIsSameOrigin(source: EsTree.Node | null): boolean {
            if(source === null) return false;
            if(source.type === 'Literal')
                return typeof source.value === 'string' && urlIsSameOrigin(source.value, true);
            if(source.type === 'TemplateLiteral') {
                const head = source.quasis[0]?.value.cooked;
                return head !== undefined && head !== null && urlIsSameOrigin(head, source.expressions.length === 0);
            }
            return typeIsSameOrigin(source);
        }

        // Whether the frame the members describe provably shares the framing page's origin
        function provablySameOrigin(frame: FrameInterface): boolean {
            if(frame.sourceDocument) return true;
            if(frame.opaqueAfterSource) return false;
            if(!frame.sourceSeen) return true;
            return valueIsSameOrigin(frame.sourceValue);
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
                    frame.sourceValue = readable ? (sourceValue as EsTree.Node) : null;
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
        function propertiesFrame(call: EsTree.CallExpression): FrameInterface {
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
                        if(!provablySameOrigin(frame)) return;
                    }
                    context.report(descriptor);
                },
            },
        }) as typeof context;
        return reactIframeMissingSandbox.create(filteringContext);
    },
};
