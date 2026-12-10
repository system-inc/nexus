/*
 * The reply an email carries, apart from the thread it quotes. A reply's HTML holds the newest message first and then,
 * set off by its mail client, every message before it; a support ticket shows each comment as only what its writer
 * just said.
 */

/*
 * Where a mail client starts the quoted history, each a pattern whose first match marks the cut. A reply whose own
 * words match one is cut there too, since HTML alone can't tell the two apart.
 */
const quotedHistoryStarts = [
    // Gmail's quote, and its attribution line ("On ... wrote:") above it.
    /<div class="gmail_quote">/iu,
    /<blockquote class="gmail_quote"/iu,
    /<div class="gmail_attr">/u,
    // Apple Mail's quote.
    /<blockquote type="cite">/iu,
    // An attribution line ending a line of its own: "On Tuesday, Ada Lovelace wrote:".
    /On.*wrote:$/mu,
    // Outlook's divider, and the headers it repeats from the message it quotes.
    /-{2,}Original Message-{2,}/u,
    /From:[\s\S]*Sent:[\s\S]*To:[\s\S]*Subject:/u,
];

// Where the quoted history starts in a reply's HTML: the earliest match of any pattern, or the end when none matches.
function quotedHistoryIndex(html: string): number {
    let earliestIndex = html.length;
    for(const pattern of quotedHistoryStarts) {
        const index = html.search(pattern);
        if(index !== -1 && index < earliestIndex) {
            earliestIndex = index;
        }
    }
    return earliestIndex;
}

/**
 * The newest message of an email thread's HTML as plain text, the quoted history cut away: the text before the first
 * place a mail client starts quoting, its line breaks, divisions and paragraphs kept as line breaks, every other tag
 * dropped, and its non-breaking spaces and escaped angle brackets and ampersands written as themselves.
 *
 * A thread stored as the text `null` is empty. Base's support inbound email processor stores that text as the comment
 * that quotes an original email when the email it found had no content, so a ticket showing it would show the word.
 *
 * @example
 * latestReply('Thanks, that fixed it.<br><div class="gmail_quote">On Monday, Support wrote: ...</div>')
 * // 'Thanks, that fixed it.'
 */
export function latestReply(threadHtml: string): string {
    if(threadHtml === '' || threadHtml === 'null') {
        return '';
    }

    return (
        threadHtml
            .slice(0, quotedHistoryIndex(threadHtml))
            // Line breaks, divisions and paragraphs end lines, and every other tag goes.
            .replace(/<br\s*\/?>/giu, '\n')
            .replace(/<\/div>/giu, '\n')
            .replace(/<\/p>/giu, '\n\n')
            .replace(/<[^>]*>/gu, '')
            // The entities a mail client writes for plain text, `&amp;` last so an escaped entity stays escaped once.
            .replace(/&nbsp;/gu, ' ')
            .replace(/&lt;/gu, '<')
            .replace(/&gt;/gu, '>')
            .replace(/&amp;/gu, '&')
            // At most one empty line in a row.
            .replace(/\n\s*\n\s*\n/gu, '\n\n')
            .trim()
    );
}
