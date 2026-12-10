/**
 * Markdown frontmatter: the `---` fenced YAML block at the top of a markdown
 * file, read apart from the prose body that follows it and written back in
 * front of one. The YAML inside the fences is read and written by Yaml, so
 * the frontmatter carries the shallow shapes that module handles.
 */

// Dependencies - Nexus
import { decodeYaml, encodeYaml } from '@nexus/source/serialization/yaml/Yaml';

// --- Types ---

export interface MarkdownFrontmatterParseResultInterface<TFrontmatter = Record<string, unknown>> {
    frontmatter: TFrontmatter;
    body: string;
}

// --- Public ---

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
        // No closing delimiter, so the file is read as having no frontmatter.
        return { frontmatter: {} as TFrontmatter, body: fileContents };
    }

    const frontmatterLines = lines.slice(1, closingIndex);
    const bodyLines = lines.slice(closingIndex + 1);
    // Strip a single leading blank line so the body starts cleanly.
    if(bodyLines[0] === '') bodyLines.shift();

    const frontmatter = decodeYaml(frontmatterLines.join('\n')) as TFrontmatter;
    return { frontmatter, body: bodyLines.join('\n') };
}

/**
 * Serialize a frontmatter object + body into the `---\n...\n---\n\nbody`
 * shape, for tools that write markdown files (e.g. the universe scaffold
 * command). The serializer handles the same shallow shapes the parser does.
 */
export function serializeMarkdownFrontmatter(frontmatter: Record<string, unknown>, body: string): string {
    return `---\n${encodeYaml(frontmatter)}\n---\n\n${body}`;
}
