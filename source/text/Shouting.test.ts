// Dependencies - Nexus
import { isShoutedToken, maskCodeAndCommands } from '@nexus/source/text/Shouting';

describe('isShoutedToken', function() {
    // The five acronyms cohere's Go port learned on 2026-10-01 (a4c636e). The two engines read one
    // list, so a name missing here is a finding ESLint makes and cohere does not.
    it('reads the acronyms cohere learned as names', function() {
        for(const acronym of ['ARP', 'CAF', 'CDATA', 'FHIR', 'TUI']) {
            expect(isShoutedToken(acronym)).toBe(false);
        }
    });

    // The control: an ordinary raised word is still shouting, so the case above can fail.
    it('still reads a raised word as shouting', function() {
        expect(isShoutedToken('NEVER')).toBe(true);
    });
});

describe('maskCodeAndCommands', function() {
    // A quoted all-caps phrase names a literal (an SQL clause, a status), so it is masked like code.
    it('masks a quoted all-caps phrase, spaces and all', function() {
        expect(maskCodeAndCommands("use 'RENAME COLUMN' here")).not.toContain('RENAME');
    });

    // A double-quoted phrase a comment wrapped onto the next line is still a quote, as cohere reads it (#dhaawhz)
    it('masks a double-quoted phrase that wraps onto the next line', function() {
        const body = '"the caller\'s job\n * and you must NOT" still cannot pair';
        const masked = maskCodeAndCommands(body);
        expect(masked).not.toContain('NOT');
        expect(masked.length).toBe(body.length);
    });

    // Only a leftover quote on the very next line pairs, so a stray inch mark opens nothing
    it('leaves capitals after a stray inch mark visible', function() {
        expect(maskCodeAndCommands('a 5" board, and then we SHOUT here\nno quote on this line')).toContain('SHOUT');
        expect(maskCodeAndCommands('a 5" board\nnothing here\nand you must NOT" twice')).toContain('NOT');
    });

    // The same words unquoted are still visible to the shouting check.
    it('leaves bare capitals visible', function() {
        expect(maskCodeAndCommands('RENAME COLUMN here')).toContain('RENAME');
    });

    // An indented code block is code, like a fence: a sandbox command's environment variables
    // survive byte for byte (#vy055vj). Masking is by position, so the check is that they vanish.
    it('masks an indented code block after a blank line', function() {
        const body =
            'Run it sandboxed:\n\n    TMPDIR=$HOME/tmp sandbox-exec -f profile.sb node run.mjs\n\tHOME=/x TMPDIR=/y\n';
        const masked = maskCodeAndCommands(body);
        expect(masked).not.toContain('TMPDIR');
        expect(masked).not.toContain('HOME');
        expect(masked.length).toBe(body.length);
    });

    // A fence still masks, the control for the indented case.
    it('still masks a fenced block', function() {
        expect(maskCodeAndCommands('Run:\n```\nTMPDIR=$HOME/tmp node run.mjs\n```\n')).not.toContain('TMPDIR');
    });

    // An indented line straight after prose continues the paragraph in CommonMark, so it is still read.
    it('reads an indented line with no blank line before it as prose', function() {
        expect(maskCodeAndCommands('This is prose\n    and you must NEVER do it\n')).toContain('NEVER');
    });

    // Bare capitals in prose around an indented block are still read.
    it('leaves prose around an indented block visible', function() {
        expect(maskCodeAndCommands('NEVER skip it:\n\n    HOME=/x run\n\nThen ALWAYS check.\n')).toContain('ALWAYS');
    });

    // A block comment's own indentation is not a code block: the gutter is set aside first.
    it('reads an indented block comment line as prose, and an indented block inside it as code', function() {
        const comment = '*\n     * You must NEVER do this.\n     *\n     *     TMPDIR=/x run\n     ';
        const masked = maskCodeAndCommands(comment);
        expect(masked).toContain('NEVER');
        expect(masked).not.toContain('TMPDIR');
    });

    // An apostrophe in prose must not pair with a later quote and hide the shouting between them.
    it('does not pair prose apostrophes across words', function() {
        expect(maskCodeAndCommands("the caller's job and you must NOT do it'")).toContain('NOT');
    });
});
