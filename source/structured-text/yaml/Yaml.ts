/**
 * YAML Utilities
 *
 * Narrow YAML support, scoped to parsing markdown frontmatter and the
 * shallow shapes it carries, such as journal entries and content metadata.
 * Handles:
 *   - scalars: strings (quoted and unquoted), numbers, booleans, null
 *   - block sequences (lines like `- item`)
 *   - one level of mapping nesting (`parent:\n  child: value`)
 *   - inline `[a, b, c]` flow sequences and `{a: 1, b: 2}` flow mappings
 *
 * Explicitly does not handle:
 *   - anchors (&) or aliases (*)
 *   - tagged values (!!str, etc.)
 *   - multi-document streams (---  inside the body)
 *   - block scalars (`|`, `>`) — multi-line strings should be quoted
 *
 * The output is `Record<string, unknown>`. Validation of field shapes lives
 * in the caller, which is the layer that knows what a valid document's
 * frontmatter looks like.
 *
 * If you need a richer parser, reach for `gray-matter` or `js-yaml`. This
 * one exists to avoid the dependency for the shallow common case.
 */

// Dependencies - Nexus
import { encodeJson } from '@nexus/source/structured-text/json/Json';

// --- Types ---

export interface MarkdownFrontmatterParseResultInterface<TFrontmatter = Record<string, unknown>> {
    frontmatter: TFrontmatter;
    body: string;
}

// --- Internal: serializer ---

// Quote strings that look like they could be misinterpreted as another type
// (numbers, booleans, null, flow markers). Bare strings are preferred for
// readability when safe.
function serializeScalarString(value: string): string {
    if(value === '') return '""';
    if(/^(true|false|yes|no|null|~)$/i.test(value)) return encodeJson(value);
    if(/^-?\d+$/.test(value) || /^-?\d*\.\d+$/.test(value) || /^-?\d+\.\d*$/.test(value)) {
        return encodeJson(value);
    }
    if(/[:#[\]{},&*!|>'"%@`]/.test(value)) return encodeJson(value);
    if(value !== value.trim()) return encodeJson(value);
    return value;
}

function serializeYamlBlock(value: Record<string, unknown>, indentLevel = 0): string[] {
    const indent = ' '.repeat(indentLevel * 2);
    const lines: string[] = [];
    for(const [key, fieldValue] of Object.entries(value)) {
        if(fieldValue === null || fieldValue === undefined) {
            lines.push(`${indent}${key}: null`);
        }
        else if(typeof fieldValue === 'string') {
            lines.push(`${indent}${key}: ${serializeScalarString(fieldValue)}`);
        }
        else if(typeof fieldValue === 'number' || typeof fieldValue === 'boolean') {
            lines.push(`${indent}${key}: ${String(fieldValue)}`);
        }
        else if(Array.isArray(fieldValue)) {
            if(fieldValue.length === 0) {
                lines.push(`${indent}${key}: []`);
            }
            else {
                lines.push(`${indent}${key}:`);
                for(const item of fieldValue) {
                    if(item === null || item === undefined) {
                        lines.push(`${indent}  - null`);
                    }
                    else if(typeof item === 'string') {
                        lines.push(`${indent}  - ${serializeScalarString(item)}`);
                    }
                    else if(typeof item === 'number' || typeof item === 'boolean') {
                        lines.push(`${indent}  - ${String(item)}`);
                    }
                    else {
                        // Nested objects inside arrays are out of scope; coerce
                        // to JSON to keep round-trip safe.
                        lines.push(`${indent}  - ${encodeJson(item)}`);
                    }
                }
            }
        }
        else if(typeof fieldValue === 'object') {
            const nestedLines = serializeYamlBlock(fieldValue as Record<string, unknown>, indentLevel + 1);
            if(nestedLines.length === 0) {
                lines.push(`${indent}${key}: {}`);
            }
            else {
                lines.push(`${indent}${key}:`);
                lines.push(...nestedLines);
            }
        }
        else {
            lines.push(`${indent}${key}: ${encodeJson(fieldValue)}`);
        }
    }
    return lines;
}

// --- Internal: scalar parsing ---

// Split a flow-style list "a, b, c" or "key: 1, other: 2" by top-level
// commas, respecting brackets and quotes.
function splitFlowItems(input: string): string[] {
    const items: string[] = [];
    let depth = 0;
    let quoteCharacter: '"' | "'" | null = null;
    let start = 0;
    /*
     * Walks code units, because `start` and `index` are both fed to `input.slice`, which counts
     * the same way. Iterating the string with `for...of` would walk whole code points instead, so
     * one emoji would shift every later index and cut the items apart mid-character.
     */
    for(let index = 0; index < input.length; index++) {
        const character = input.charAt(index);
        if(quoteCharacter) {
            if(character === quoteCharacter) quoteCharacter = null;
            continue;
        }
        if(character === '"' || character === "'") {
            quoteCharacter = character;
            continue;
        }
        if(character === '[' || character === '{') depth++;
        if(character === ']' || character === '}') depth--;
        if(character === ',' && depth === 0) {
            items.push(input.slice(start, index).trim());
            start = index + 1;
        }
    }
    const tail = input.slice(start).trim();
    if(tail !== '') items.push(tail);
    return items;
}

function parseScalar(rawValue: string): unknown {
    const value = rawValue.trim();

    // Quoted strings — strip the quotes literally. We don't unescape \n
    // etc. because the shallow shapes we use here don't need that.
    if(value.length >= 2) {
        if(value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1);
        if(value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1);
    }

    // Flow sequence: [a, b, c]
    if(value.startsWith('[') && value.endsWith(']')) {
        const inner = value.slice(1, -1).trim();
        if(inner === '') return [];
        return splitFlowItems(inner).map((item) => parseScalar(item));
    }

    // Flow mapping: {a: 1, b: 2}
    if(value.startsWith('{') && value.endsWith('}')) {
        const inner = value.slice(1, -1).trim();
        if(inner === '') return {};
        const out: Record<string, unknown> = {};
        for(const pairText of splitFlowItems(inner)) {
            const colonIndex = pairText.indexOf(':');
            if(colonIndex === -1) continue;
            const pairKey = pairText.slice(0, colonIndex).trim();
            const pairValue = pairText.slice(colonIndex + 1).trim();
            out[pairKey] = parseScalar(pairValue);
        }
        return out;
    }

    // Booleans (YAML 1.2 core: true/false only; we also accept yes/no for
    // friendliness).
    if(value === 'true' || value === 'yes') return true;
    if(value === 'false' || value === 'no') return false;

    // Null / empty
    if(value === '' || value === 'null' || value === '~') return null;

    // Numbers — integer or finite float.
    if(/^-?\d+$/.test(value)) {
        const asInteger = parseInt(value, 10);
        if(Number.isFinite(asInteger)) return asInteger;
    }
    if(/^-?\d*\.\d+$/.test(value) || /^-?\d+\.\d*$/.test(value)) {
        const asFloat = parseFloat(value);
        if(Number.isFinite(asFloat)) return asFloat;
    }

    // Default: bare string.
    return value;
}

// --- Internal: YAML block parser ---

function parseBlockSequence(lines: string[]): unknown[] {
    const items: unknown[] = [];
    for(const line of lines) {
        const trimmed = line.trim();
        if(!trimmed.startsWith('-')) continue;
        const itemValue = trimmed.slice(1).trim();
        items.push(itemValue === '' ? null : parseScalar(itemValue));
    }
    return items;
}

function parseNestedMapping(
    lines: string[],
    parseBlock: (blockLines: string[]) => Record<string, unknown>,
): Record<string, unknown> {
    // Strip a uniform leading indentation across all lines so that this
    // child block parses as if it were top-level.
    const leadingWhitespacePattern = /^(\s*)/;
    let minimumIndent = Infinity;
    for(const line of lines) {
        if(line.trim() === '') continue;
        const [, leadingWhitespace] = leadingWhitespacePattern.exec(line) ?? [];
        const indent = leadingWhitespace === undefined ? 0 : leadingWhitespace.length;
        if(indent < minimumIndent) minimumIndent = indent;
    }
    if(minimumIndent === Infinity) minimumIndent = 0;
    const dedented = lines.map(function dedent(line) {
        return line.slice(minimumIndent);
    });
    // The parser for the dedented block arrives as a parameter rather than being named here, so
    // this function never reaches forward to its own caller. The recursion is real; only one
    // direction of it needs to be a hard reference.
    return parseBlock(dedented);
}

// A frontmatter "block" is a list of lines without the surrounding `---`.
// We parse it line-by-line, tracking the current indentation level so that
// nested mappings and block sequences attach to the right parent.
function parseYamlBlock(lines: string[]): Record<string, unknown> {
    const root: Record<string, unknown> = {};
    let lineIndex = 0;

    while(lineIndex < lines.length) {
        const rawLine = lines[lineIndex] ?? '';
        const trimmed = rawLine.trim();

        // Skip blank lines and comments.
        if(trimmed === '' || trimmed.startsWith('#')) {
            lineIndex++;
            continue;
        }

        // Top-level entry: must be `key:` or `key: value`.
        const [, key, inlineValue] = /^([A-Za-z0-9_.-]+):\s*(.*)$/.exec(trimmed) ?? [];
        if(key === undefined || inlineValue === undefined) {
            // Malformed line — skip it rather than crash.
            lineIndex++;
            continue;
        }

        if(inlineValue !== '') {
            // Scalar or flow-style value on the same line.
            root[key] = parseScalar(inlineValue);
            lineIndex++;
            continue;
        }

        // Empty inline value — peek at the next lines to figure out whether
        // we are entering a block sequence (- item) or a nested mapping.
        const childLines: string[] = [];
        let peekIndex = lineIndex + 1;
        while(peekIndex < lines.length) {
            const peekRaw = lines[peekIndex] ?? '';
            if(peekRaw.trim() === '' || peekRaw.trim().startsWith('#')) {
                peekIndex++;
                continue;
            }
            // A child line must start with whitespace; otherwise we're out of
            // this key's scope.
            if(!/^\s/.test(peekRaw)) break;
            childLines.push(peekRaw);
            peekIndex++;
        }

        const [firstChildLine] = childLines;
        if(firstChildLine === undefined) {
            // Key with empty value — store as null.
            root[key] = null;
            lineIndex++;
            continue;
        }

        // Decide: is this a block sequence or a nested mapping?
        const firstChildTrimmed = firstChildLine.trim();
        if(firstChildTrimmed.startsWith('- ') || firstChildTrimmed === '-') {
            root[key] = parseBlockSequence(childLines);
        }
        else {
            root[key] = parseNestedMapping(childLines, parseYamlBlock);
        }

        lineIndex = peekIndex;
    }

    return root;
}

// --- Public: markdown frontmatter ---

const frontmatterDelimiter = /^---\s*$/;

/**
 * Parse a markdown file with optional `---` YAML frontmatter at the top.
 * Returns the parsed frontmatter object and the prose body (everything
 * after the closing `---`). If no frontmatter is present, frontmatter is
 * an empty object and the full file is returned as body.
 */
export function parseMarkdownFrontmatter<TFrontmatter = Record<string, unknown>>(
    fileContents: string,
): MarkdownFrontmatterParseResultInterface<TFrontmatter> {
    const lines = fileContents.split('\n');
    // Must start with `---` on line 1 (no leading whitespace, no leading blanks).
    if(lines.length === 0 || !frontmatterDelimiter.test(lines[0] ?? '')) {
        return { frontmatter: {} as TFrontmatter, body: fileContents };
    }

    // Find the closing `---`.
    let closingIndex = -1;
    for(let index = 1; index < lines.length; index++) {
        if(frontmatterDelimiter.test(lines[index] ?? '')) {
            closingIndex = index;
            break;
        }
    }
    if(closingIndex === -1) {
        // No closing delimiter — treat as no frontmatter.
        return { frontmatter: {} as TFrontmatter, body: fileContents };
    }

    const frontmatterLines = lines.slice(1, closingIndex);
    const bodyLines = lines.slice(closingIndex + 1);
    // Strip a single leading blank line so the body starts cleanly.
    if(bodyLines[0] === '') bodyLines.shift();

    const frontmatter = parseYamlBlock(frontmatterLines) as TFrontmatter;
    return { frontmatter, body: bodyLines.join('\n') };
}

/**
 * Serialize a frontmatter object + body into the `---\n...\n---\n\nbody`
 * shape, for tools that write markdown files (e.g. the universe scaffold
 * command). The serializer handles the same shallow shapes the parser does.
 */
export function serializeMarkdownFrontmatter(frontmatter: Record<string, unknown>, body: string): string {
    const yamlLines = serializeYamlBlock(frontmatter);
    return `---\n${yamlLines.join('\n')}\n---\n\n${body}`;
}
