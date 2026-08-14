/*
 * Markdown → HTML string conversion.
 *
 * A pure, runtime-neutral string→string converter, usable from a server, a script, or a worker with
 * no DOM. It exists for the places that need real HTML markup rather than rendered UI, such as an
 * RSS feed's <content:encoded>, where podcast apps want clean semantic HTML.
 *
 * Built on the unified/remark stack (notably remark-gfm), so tables, lists, and other
 * GitHub-flavored constructs render the same way here as they do in any renderer sharing that stack.
 * A UI layer terminating in JSX is a separate concern; this terminates in an HTML string
 * (via rehype-stringify).
 */

// Dependencies - Third-party
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

// A single shared processor — building the pipeline once and reusing it is the documented unified
// pattern and avoids re-instantiating plugins per call.
const markdownProcessor = unified()
    .use(remarkParse) // Markdown text → MDAST
    .use(remarkGfm) // GitHub-flavored markdown (tables, strikethrough, autolinks, task lists)
    .use(remarkRehype) // MDAST → HAST (HTML AST)
    .use(rehypeStringify); // HAST → HTML string

// Convert a Markdown string to an HTML string. Synchronous so it can be used from pure, non-async
// renderers (like the podcast feed generator). Returns an empty string for empty input.
export function renderMarkdownToHtml(markdown: string): string {
    const trimmed = markdown.trim();
    if(trimmed === '') {
        return '';
    }
    return String(markdownProcessor.processSync(trimmed));
}
