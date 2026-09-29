/*
 * Pure Markdown string operations.
 *
 * Text-in, text-out helpers that treat Markdown as a string and never build a syntax tree, so they
 * carry no dependencies and run anywhere nexus runs, including Workers, Edge, and Base.
 */

// Strip the leading H1 heading from markdown content to avoid duplicate titles
// when the title is already rendered by the page component
export function stripLeadingH1(content: string): string {
    const match = content.match(/^\s*#\s+[^\n]+\n?/);
    if(match) {
        return content.slice(match[0].length);
    }
    return content;
}

/*
 * Push every `#` heading in `content` down by `levels` (`#` becomes `###` at two), so a
 * document embedded inside another nests under the host's headings instead of reading
 * as a sibling of them. Capped at six, the deepest heading Markdown has. Lines inside
 * fenced code blocks are left alone: a `#` there is a comment, not a heading.
 */
export function nestMarkdownHeadings(content: string, levels: number): string {
    let insideFence = false;
    return content
        .split('\n')
        .map(function(line) {
            if(/^ {0,3}(```|~~~)/.test(line)) insideFence = !insideFence;
            if(insideFence) return line;
            const match = line.match(/^( {0,3})(#{1,6})(\s.*)?$/);
            if(!match) return line;
            const depth = Math.min(6, (match[2] ?? '').length + levels);
            return `${match[1] ?? ''}${'#'.repeat(depth)}${match[3] ?? ''}`;
        })
        .join('\n');
}
