/**
 * XML Utilities
 *
 * Functions for reading content out of XML-structured text and for escaping/unescaping
 * the standard XML entities when generating or parsing it.
 */

// Extract content from an XML tag
// Uses case-insensitive matching for robustness
export function xmlTagContent(tag: string, document: string): string | null {
    // Try exact match first
    const exactRegex = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`);
    const exactMatch = document.match(exactRegex);
    if(exactMatch && exactMatch[1] !== undefined) {
        return exactMatch[1].trim();
    }

    // Try case-insensitive match
    const caseInsensitiveRegex = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i');
    const caseMatch = document.match(caseInsensitiveRegex);
    if(caseMatch && caseMatch[1] !== undefined) {
        return caseMatch[1].trim();
    }

    return null;
}

// Extract content from an XML tag as lines
// Returns null if the tag is not found, empty array if tag exists but is empty
export function xmlTagContentLines(tag: string, document: string): string[] | null {
    const content = xmlTagContent(tag, document);
    if(content === null) return null;
    if(content.trim() === '') return [];

    return content
        .split('\n')
        .map(function(line) {
            return line.trim();
        })
        .filter(function(line) {
            return line.length > 0;
        });
}

// Extract every occurrence of an XML tag. Useful for repeated-child formats
// like S3 ListObjectsV2 (`<Contents>...</Contents>` per object).
// Case-sensitive by design, since repeated-block formats are typically machine-
// generated so we don't need the fuzzier matching that `xmlTagContent` does.
export function xmlTagContentAll(tag: string, document: string): string[] {
    const regex = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'g');
    const blocks: string[] = [];
    let match: RegExpExecArray | null;
    while((match = regex.exec(document)) !== null) {
        if(match[1] !== undefined) blocks.push(match[1]);
    }
    return blocks;
}

// Decode the five standard XML entities. Used when a tag's contents contain
// `&`, `<`, `>`, `'`, or `"` in the raw text. Servers like S3 escape these
// in response bodies (e.g., keys containing ampersands).
export function decodeXmlEntities(input: string): string {
    return input
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&');
}

/*
 * Escape the five standard XML entities, the inverse of `decodeXmlEntities`,
 * for use when interpolating arbitrary text into an XML document we generate
 * (e.g. a podcast RSS feed) so titles/descriptions containing `&`, `<`, `>`,
 * `'`, or `"` produce well-formed output. `&` must be replaced first so the
 * ampersands introduced by the other replacements are not double-escaped.
 */
export function encodeXmlEntities(input: string): string {
    return input
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
