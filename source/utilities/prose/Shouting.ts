/*
 * What counts as shouting, in one place.
 *
 * All-caps is shouting. It reads as aggression to whoever receives it, and it spreads: a reader
 * mirrors the register of what they are answering, so one shouted line ratchets a whole thread, or a
 * whole file's comments, into block capitals. In a codebase written largely by minds that read their
 * own prose back as context, the volume compounds.
 *
 * This module owns the detection and nothing else. It is imported by the lint rule that reads code
 * comments and by the manners check that reads messages between minds, so the two can never drift
 * into separate opinions about what shouting is. Everything downstream of the verdict, the drafts,
 * the CLI ceremony, the rejection, belongs to the caller.
 *
 * Why the detection is shaped like this, bought with a corpus survey rather than a guess: a naive
 * "is it uppercase" test cannot tell shouted English from an acronym, and real prose is full of
 * both. The measured corpus put `NOT`, `THE`, `IS`, `AND`, `ONE` right beside SDK, API, DB, and RPC.
 * The discriminator that separates them without shipping a dictionary is shape: an acronym is
 * usually a consonant cluster, or carries digits or underscores; a shouted word almost always has a
 * vowel and is a real word. Vowel-plus-allowlist was right across the whole measured corpus.
 *
 * Backticks are the escape hatch, and the rule that makes the allowlist small: anything that is code
 * wears backticks, and inside them nothing is read as shouting. That is the same discipline prose
 * wants anyway, since an identifier set in backticks reads as an identifier rather than as a raised
 * voice. Fenced blocks and plain command lines are masked for the same reason.
 */

// Known acronyms, identifiers, and protocol names that are legitimately uppercase and must never
// read as shouting. Drawn from a live corpus survey plus the vocabulary this codebase speaks. A
// token here is always allowed, whatever its shape.
const allowedUppercaseTokens = new Set([
    // Web, protocol, and format
    'API',
    'SDK',
    'CLI',
    'DB',
    'SSE',
    'JSON',
    'URL',
    'URI',
    'HTTP',
    'HTTPS',
    'RPC',
    'SQL',
    'DNS',
    'IP',
    'SSH',
    'TLS',
    'SSL',
    'FTP',
    'REST',
    'CRUD',
    'JWT',
    'SSO',
    'OAUTH',
    'PKCE',

    // Operating system and process vocabulary that reads as a noun in prose. A signal name or an
    // errno code is a literal constant and wears backticks instead, since the reader is meant to
    // match it against the one the system emits.
    'PTY',
    'POSIX',

    // Domain vocabulary this codebase speaks
    'EKG',
    'CORS',
    'CDN',
    'DOM',
    'CSS',
    'HTML',
    'XML',
    'YAML',
    'CSV',
    'PDF',
    'SVG',
    'PNG',
    'JPG',
    'GIF',
    'WEBP',
    'MIME',
    'UTF',
    'ASCII',
    'ISO',
    'UTC',
    'SPA',
    // Runtime, storage, and systems
    'OS',
    'CPU',
    'GPU',
    'RAM',
    'SSD',
    'WAL',
    'FIFO',
    'LIFO',
    'UUID',
    'FK',
    'PK',
    'ORM',
    'ACID',
    'TTL',
    'PID',
    'ENV',
    'TTY',
    'STDIN',
    'STDOUT',
    'STDERR',
    'EOF',
    'EOL',
    'HEAD',
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS',
    'SELECT',
    'FROM',
    'WHERE',
    'INSERT',
    'UPDATE',
    'JOIN',
    'NULL',
    'TRUE',
    'FALSE',
    // Languages and tooling
    'TS',
    'JS',
    'TSX',
    'JSX',
    'PHP',
    'CSS',
    'NPM',
    'PNPM',
    'GIT',
    'CI',
    'CD',
    'QA',
    'MVP',
    'IDE',
    'AST',
    'JIT',
    'REPL',
    // Domain vocabulary this kingdom speaks
    'AI',
    'ML',
    'LLM',
    'UX',
    'UI',
    'DM',
    'PR',
    // Mobile release vocabulary. These are vowel-bearing, so the pronounceable-word
    // heuristic reads them as shouting unless they are named here: IPA and IAP are the
    // iOS build artifact and in-app purchase, AAB is the Android bundle.
    'OTA',
    'IPA',
    'IAP',
    'APK',
    'AAB',
    'APNS',
    'FCM',
    'UDID',
    'SKU',
    'ECE',
    'PI',
    'BTC',
    'USD',
    'MRR',
    'ARR',
    'KPI',
    'ROI',
    'B2B',
    'SAAS',
    'GDPR',
    'SLA',
    'SEO',
    'CTA',
    'CTR',
    'FAQ',
    'GA4',
    'R2',
    'S3',
    'DNA',
    // Common shorthand that is notation rather than volume
    'OK',
    'NA',
    'TODO',
    'FIXME',
    'NOTE',
    'WIP',
    'EOD',
    'FYI',
    'ASAP',
    'AKA',
    'ETA',
    'IDK',
    'TL',
]);

/*
 * Two-letter words that are shouting when capitalized.
 *
 * At two characters the vowel test cannot help: `IS` and `IP` have the same shape. So the short
 * words are named, and every other two-letter token is assumed to be an abbreviation.
 */
const shoutedTwoLetterWords = new Set([
    'IS',
    'DO',
    'NO',
    'ON',
    'UP',
    'MY',
    'IT',
    'GO',
    'TO',
    'IN',
    'OR',
    'BY',
    'AT',
    'OF',
    'IF',
    'AS',
    'BE',
    'WE',
    'SO',
    'AN',
    'HE',
    'ME',
    'US',
    'AM',
]);

/*
 * A single shouted passage, located so the writer can find and fix it.
 *
 * `kind` names what we saw rather than changing the verdict: a whole line in capitals reads as a
 * banner, a word or two inside a sentence reads as a raised voice, and both are shouting.
 */
export interface ShoutedPassageInterface {
    lineNumber: number;
    line: string;
    tokens: string[];
    kind: 'Banner' | 'Inline';
}

// Is this uppercase token shouting, or a legitimate acronym or identifier?
export function isShoutedToken(token: string): boolean {
    if(allowedUppercaseTokens.has(token)) return false;
    // Digits or underscores mean an identifier, never a shout: C1, H3, DATABASE_URL.
    if(/[0-9_]/.test(token)) return false;
    if(token.length < 2) return false;
    if(token.length === 2) return shoutedTwoLetterWords.has(token);
    // A vowel is the tell of a pronounceable word; a consonant cluster is an acronym.
    return /[AEIOUY]/.test(token);
}

/*
 * Blank out anything that is code, so nothing inside it is ever read as shouting: fenced blocks,
 * inline backticks, and lines that are plainly a command the reader is meant to run.
 *
 * Replacing with spaces rather than deleting preserves every offset, so line and column numbers
 * stay true for a caller that reports positions.
 */
export function maskCodeAndCommands(text: string): string {
    let masked = text.replace(/```[\s\S]*?```/g, (match) => ' '.repeat(match.length));

    /*
     * Inline backticks, including a pair that wraps across a line.
     *
     * A block comment reflows, so a long snippet often ends up split with the continuation sitting
     * behind a `*` gutter. Matching a single line would leave that pair unmasked and read the code
     * inside it as shouting, which is the opposite of what backticks are for. Newlines and gutters
     * are preserved so every offset, and therefore every reported line number, stays true.
     */
    masked = masked.replace(/`[^`]*`/g, function (match) {
        return match.replace(/[^\n]/g, ' ');
    });
    masked = masked
        .split('\n')
        .map(function (line) {
            return /^\s*(\$|ahra\s|git\s|pnpm\s|npm\s|sqlite3\s|curl\s|s\s+c\b)/.test(line)
                ? ' '.repeat(line.length)
                : line;
        })
        .join('\n');
    return masked;
}

/*
 * Find every shouted passage in a body.
 *
 * Reads the masked copy so code is invisible, but reports the original line, which is what the
 * writer needs to see.
 */
export function findShoutedPassages(body: string): ShoutedPassageInterface[] {
    const originalLines = body.split('\n');
    const maskedLines = maskCodeAndCommands(body).split('\n');
    const passages: ShoutedPassageInterface[] = [];

    for(let index = 0; index < maskedLines.length; index++) {
        const maskedLine = maskedLines[index] ?? '';
        const tokens = (maskedLine.match(/\b[A-Z][A-Z0-9_]*\b/g) ?? []).filter(isShoutedToken);
        if(tokens.length === 0) continue;
        // A line whose letters are all uppercase, carrying more than one shouted word, is a banner.
        const letters = maskedLine.replace(/[^A-Za-z]/g, '');
        const isBanner = letters.length > 0 && letters === letters.toUpperCase() && tokens.length >= 2;
        passages.push({
            lineNumber: index + 1,
            line: (originalLines[index] ?? '').trim(),
            tokens: [...new Set(tokens)],
            kind: isBanner ? 'Banner' : 'Inline',
        });
    }
    return passages;
}

/*
 * Turn a shouted token down to how it should read in prose.
 *
 * A banner was a heading and stays one, so it takes Title Case. An inline shout drops to lowercase
 * inside its sentence, except at a sentence start where it keeps its capital.
 */
export function quietToken(token: string, isBanner: boolean, atSentenceStart: boolean): string {
    const lowered = token.toLowerCase();
    if(isBanner || atSentenceStart) {
        return lowered.charAt(0).toUpperCase() + lowered.slice(1);
    }
    return lowered;
}
