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

/*
 * Flatten Markdown to plain text for a place that renders none of it: a one-line glance,
 * a terminal column, a quote embedded inside another Markdown document. The last is the
 * dangerous one. A quoted fragment carrying a stray fence opens a code block in its host,
 * and everything down to the host's next fence reads as code: on 2026-09-28 one quote in
 * a wake briefing's Team section swallowed about 500 lines that way.
 *
 * Markers come off and the words inside them stay. Every backtick goes, paired or not,
 * because a fragment cut mid-span leaves half a pair and plain text never needs one. An
 * underscore or asterisk is only emphasis at a word's edge, so `snake_case`, `@ahra_os`
 * and `2*3` are kept. Line breaks are kept too; collapse whitespace afterward if the
 * result is going on one line.
 *
 * @example
 * plainTextFromMarkdown('## **Done**, see `55025fe` and _why_') // Returns "Done, see 55025fe and why"
 */
export function plainTextFromMarkdown(markdown: string): string {
    return (
        markdown
            // Fence lines go whole, language tag and all.
            .replace(/^ {0,3}(`{3,}|~{3,}).*$/gm, '')
            // Then every remaining backtick: code spans, and any half a truncation left.
            .replace(/`+/g, '')
            // Horizontal rules, before the emphasis passes read `***` as markers.
            .replace(/^ {0,3}([-*_])( *\1){2,} *$/gm, '')
            .replace(/^ {0,3}#{1,6}\s+/gm, '')
            .replace(/^ {0,3}>\s?/gm, '')
            // An asterisk bullet becomes a dash, so it cannot pair with a later asterisk.
            .replace(/^(\s*)[*+]\s+/gm, '$1- ')
            // Links and images keep their text and lose the target.
            .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
            // Emphasis markers at a word's edge: opening before a non-space, closing after one.
            .replace(/(?<![\w*])\*{1,3}(?=\S)|(?<=\S)\*{1,3}(?![\w*])/g, '')
            .replace(/(?<!\w)_{1,3}(?=[^\s_])|(?<=[^\s_])_{1,3}(?!\w)/g, '')
    );
}
