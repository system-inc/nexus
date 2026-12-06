// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { findShoutedPassages, isShoutedToken, maskCodeAndCommands } from '@nexus/source/text/Shouting';

Test.group('isShoutedToken', function() {
    // The five acronyms cohere's Go port learned on 2026-10-01 (a4c636e). The two engines read one
    // list, so a name missing here is a finding ESLint makes and cohere does not.
    Test.case('reads the acronyms cohere learned as names', function() {
        for(const acronym of ['ARP', 'CAF', 'CDATA', 'FHIR', 'TUI']) {
            Assert.equal(isShoutedToken(acronym), false);
        }
    });

    // The control: an ordinary raised word is still shouting, so the case above can fail.
    Test.case('still reads a raised word as shouting', function() {
        Assert.equal(isShoutedToken('NEVER'), true);
    });

    // A hyphenated run passed whole is judged by the run rule, so the verdict matches the passage reader.
    Test.case('reads a hyphenated run with a digit or a one-letter segment as an identifier', function() {
        for(const identifier of ['F-PROMISE-13', 'F-RULES', 'F-HW', 'X-RAY', 'BEN-UNG-00-001']) {
            Assert.equal(isShoutedToken(identifier), false);
        }
        Assert.equal(isShoutedToken('MUST-HAVE'), true);
    });

    // An ampersand joins a run the way a hyphen does, so a company's initials read whole as a name.
    Test.case('reads an ampersand run with a one-letter segment as a name', function() {
        for(const name of ['AT&T', 'R&D', 'Q&A', 'P&G']) {
            Assert.equal(isShoutedToken(name), false);
        }
        Assert.equal(isShoutedToken('ROCK&ROLL'), true);
    });
});

Test.group('findShoutedPassages', function() {
    // A fact id cited in prose is an identifier, not a raised voice: a digit or a one-letter segment marks it.
    Test.case('reads hyphenated identifiers in a sentence as names', function() {
        for(const identifier of ['F-PROMISE-13', 'F-RULES', 'F-HW', 'F-STORY-07', 'BEN-UNG-00-001']) {
            Assert.equal(findShoutedPassages(`This rests on ${identifier} and nothing else.`), []);
        }
    });

    // A hyphenated compound with neither mark is still a word, split and read a segment at a time.
    Test.case('still reads a hyphenated compound as shouting', function() {
        Assert.equal(findShoutedPassages('That is a LOAD-BEARING wall.')[0]?.tokens, ['LOAD', 'BEARING']);
        Assert.equal(findShoutedPassages('This one is MUST-HAVE for launch.')[0]?.tokens, ['MUST', 'HAVE']);
    });

    // Both on one line: only the compound is reported, and the identifier's segments never appear.
    Test.case('reports only the shouted compound beside an identifier', function() {
        const passages = findShoutedPassages('Per F-PROMISE-13 this is LOAD-BEARING.');
        Assert.count(passages, 1);
        Assert.equal(passages[0]?.tokens, ['LOAD', 'BEARING']);
        Assert.equal(passages[0]?.kind, 'Inline');
    });

    // A company named in a task title is a name, not a raised voice.
    Test.case('reads an ampersand name in a sentence as a name', function() {
        Assert.equal(findShoutedPassages('Cancel the unused AT&T lines, then file the R&D notes.'), []);
    });

    // The control: words joined with no single letter are still split, and still shout.
    Test.case('still reads ampersand-joined words as shouting', function() {
        Assert.equal(findShoutedPassages('That was pure ROCK&ROLL tonight.')[0]?.tokens, ['ROCK', 'ROLL']);
        Assert.equal(findShoutedPassages('Meet me AT the door.')[0]?.tokens, ['AT']);
    });

    // The control: with no hyphen the word stands alone and is judged as it always was.
    Test.case('still reads a bare word as shouting', function() {
        Assert.equal(findShoutedPassages('We PROMISE it works.')[0]?.tokens, ['PROMISE']);
    });
});

Test.group('maskCodeAndCommands', function() {
    // A quoted all-caps phrase names a literal (an SQL clause, a status), so it is masked like code.
    Test.case('masks a quoted all-caps phrase, spaces and all', function() {
        Assert.doesNotContain(maskCodeAndCommands("use 'RENAME COLUMN' here"), 'RENAME');
    });

    // A double-quoted phrase a comment wrapped onto the next line is still a quote, as cohere reads it (#dhaawhz)
    Test.case('masks a double-quoted phrase that wraps onto the next line', function() {
        const body = '"the caller\'s job\n * and you must NOT" still cannot pair';
        const masked = maskCodeAndCommands(body);
        Assert.doesNotContain(masked, 'NOT');
        Assert.count(masked, body.length);
    });

    // Only a leftover quote on the very next line pairs, so a stray inch mark opens nothing
    Test.case('leaves capitals after a stray inch mark visible', function() {
        Assert.contains(maskCodeAndCommands('a 5" board, and then we SHOUT here\nno quote on this line'), 'SHOUT');
        Assert.contains(maskCodeAndCommands('a 5" board\nnothing here\nand you must NOT" twice'), 'NOT');
    });

    // The same words unquoted are still visible to the shouting check.
    Test.case('leaves bare capitals visible', function() {
        Assert.contains(maskCodeAndCommands('RENAME COLUMN here'), 'RENAME');
    });

    // An indented code block is code, like a fence: a sandbox command's environment variables
    // survive byte for byte (#vy055vj). Masking is by position, so the check is that they vanish.
    Test.case('masks an indented code block after a blank line', function() {
        const body =
            'Run it sandboxed:\n\n    TMPDIR=$HOME/tmp sandbox-exec -f profile.sb node run.mjs\n\tHOME=/x TMPDIR=/y\n';
        const masked = maskCodeAndCommands(body);
        Assert.doesNotContain(masked, 'TMPDIR');
        Assert.doesNotContain(masked, 'HOME');
        Assert.count(masked, body.length);
    });

    // A fence still masks, the control for the indented case.
    Test.case('still masks a fenced block', function() {
        Assert.doesNotContain(maskCodeAndCommands('Run:\n```\nTMPDIR=$HOME/tmp node run.mjs\n```\n'), 'TMPDIR');
    });

    // An indented line straight after prose continues the paragraph in CommonMark, so it is still read.
    Test.case('reads an indented line with no blank line before it as prose', function() {
        Assert.contains(maskCodeAndCommands('This is prose\n    and you must NEVER do it\n'), 'NEVER');
    });

    // Bare capitals in prose around an indented block are still read.
    Test.case('leaves prose around an indented block visible', function() {
        Assert.contains(maskCodeAndCommands('NEVER skip it:\n\n    HOME=/x run\n\nThen ALWAYS check.\n'), 'ALWAYS');
    });

    // A block comment's own indentation is not a code block: the gutter is set aside first.
    Test.case('reads an indented block comment line as prose, and an indented block inside it as code', function() {
        const comment = '*\n     * You must NEVER do this.\n     *\n     *     TMPDIR=/x run\n     ';
        const masked = maskCodeAndCommands(comment);
        Assert.contains(masked, 'NEVER');
        Assert.doesNotContain(masked, 'TMPDIR');
    });

    // An apostrophe in prose must not pair with a later quote and hide the shouting between them.
    Test.case('does not pair prose apostrophes across words', function() {
        Assert.contains(maskCodeAndCommands("the caller's job and you must NOT do it'"), 'NOT');
    });
});
