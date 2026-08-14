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
