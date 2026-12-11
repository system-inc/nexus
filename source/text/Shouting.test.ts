// Dependencies - Third-party
import shoutingPolicy from '@system-inc/cohere/policy/Shouting.json' with { type: 'json' };

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import {
    findDefinedAcronyms,
    findShoutedPassages,
    isShoutedToken,
    maskCodeAndCommands,
} from '@nexus/source/text/Shouting';

Test.group("cohere's shouting list", function() {
    // The judgment reads cohere's list as this program installs it: every token it allows passes.
    Test.case("passes every token cohere's installed list allows", function() {
        for(const group of shoutingPolicy.allowed) {
            for(const token of group.tokens) {
                Assert.equal(isShoutedToken(token), false, `${token} is on cohere's list`);
            }
        }
    });

    // The two-letter words are the list's too, and one the list allows is never overruled by them.
    Test.case("reads the two-letter words cohere's installed list names as shouted", function() {
        const allowedTokens = new Set(
            shoutingPolicy.allowed.flatMap(function(group) {
                return group.tokens;
            }),
        );
        Assert.equal(shoutingPolicy.shoutedTwoLetterWords.words.includes('IS'), true);
        for(const word of shoutingPolicy.shoutedTwoLetterWords.words) {
            Assert.equal(isShoutedToken(word), !allowedTokens.has(word), `${word} is a two-letter word`);
        }
        Assert.equal(isShoutedToken('IP'), false);
    });
});

Test.group('isShoutedToken', function() {
    // The acronyms cohere's Go port learned on 2026-10-01 (a4c636e) that the list still keeps. The two
    // engines read one list, so a name missing here is a finding ESLint makes and cohere does not.
    Test.case('reads the acronyms cohere learned as names', function() {
        for(const acronym of ['FHIR', 'TUI']) {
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

    // A line wrap inside a quoted phrase keeps that phrase masked.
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

    // Masking an indented code block preserves character offsets for diagnostics in the surrounding prose.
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

Test.group('masking parentheses and quotes', function() {
    // An aside in parentheses is never a raised voice, whatever it holds.
    Test.case('passes capitals inside parentheses', function() {
        Assert.equal(findShoutedPassages('The bill came from the gas company (PACIFIC GAS AND ELECTRIC) today.'), []);
    });

    // Every pair blanks, so a nested pair inside an outer one that never closes still blanks.
    Test.case('passes capitals in nested parentheses, and in a closed pair inside an unclosed one', function() {
        Assert.equal(findShoutedPassages('Done (see the (FINAL) draft) here.'), []);
        Assert.equal(findShoutedPassages('Done (see the (FINAL) draft here.'), []);
    });

    // A parenthesis with no partner on its line blanks nothing.
    Test.case('still reads capitals after an unmatched parenthesis', function() {
        Assert.equal(findShoutedPassages('1) We NEVER skip this.')[0]?.tokens, ['NEVER']);
        Assert.equal(findShoutedPassages('We (NEVER skip\nthis) one.')[0]?.tokens, ['NEVER']);
    });

    // A quoted span of any length is a literal on one line, for each quote mark.
    Test.case('passes capitals inside double, single and typographic quotes of any length', function() {
        for(const quoted of [
            '"DO NOT DISTURB THE SLEEPING WORKERS"',
            "'DO NOT DISTURB the sleeping WORKERS'",
            '\u201cDO NOT DISTURB THE SLEEPING WORKERS\u201d',
            '\u2018DO NOT DISTURB the sleeping WORKERS\u2019',
        ]) {
            Assert.equal(findShoutedPassages(`The sign read ${quoted} all week.`), []);
        }
    });

    // Backticks are the oldest mask, the control beside the new ones.
    Test.case('passes capitals inside backticks', function() {
        Assert.equal(findShoutedPassages('Run `NEVER_SKIP=1 DO IT` first.'), []);
    });

    // An apostrophe inside a word opens nothing, so a contraction cannot hide a later shout.
    Test.case('still reads a shout after an apostrophe in a word', function() {
        Assert.equal(findShoutedPassages("It's the caller's job and you must NEVER skip it'")[0]?.tokens, ['NEVER']);
    });
});

Test.group('findDefinedAcronyms', function() {
    // The definition counts for the whole text, so a use before it passes as well as one after.
    Test.case('passes a defined acronym before and after its definition', function() {
        const text = 'RAG answers from notes.\nRetrieval Augmented Generation (RAG) is the method.\nRAG cites them.';
        Assert.equal([...findDefinedAcronyms(text)], ['RAG']);
        Assert.equal(findShoutedPassages(text), []);
    });

    // Small words may be skipped, and each part of a hyphenated word gives its own letter.
    Test.case('reads a definition with skipped small words and a hyphenated word', function() {
        const text = 'The Bureau of Labor Statistics (BLS) and a ground-fault circuit interrupter (GFCI).';
        Assert.equal([...findDefinedAcronyms(text)], ['BLS', 'GFCI']);
        Assert.equal(findShoutedPassages(`${text} The BLS said a GFCI trips.`), []);
    });

    // A small word may give a letter too, and the comparison ignores case.
    Test.case('reads a small word that gives a letter, and lowercase words', function() {
        Assert.equal([...findDefinedAcronyms('the department of energy (DOE)')], ['DOE']);
    });

    // A definition wrapped across a comment's lines still counts.
    Test.case('reads a definition wrapped across a comment gutter', function() {
        Assert.equal([...findDefinedAcronyms(' * Retrieval Augmented\n * Generation (RAG) here')], ['RAG']);
    });

    // The letters must be the initials, so a near miss defines nothing and the bare use still shouts.
    Test.case('refuses an acronym whose letters do not match the words', function() {
        const text = 'Retrieval Augmented Search (RAG) is the method, and RAG cites them.';
        Assert.equal([...findDefinedAcronyms(text)], []);
        Assert.equal(findShoutedPassages(text)[0]?.tokens, ['RAG']);
    });

    // A plural already passes by its lowercase `s`, defined or not.
    Test.case('passes a plural without a definition', function() {
        Assert.equal(findShoutedPassages('Two RAGs answered.'), []);
    });

    // A possessive reads as the acronym itself, so it passes once defined and shouts before.
    Test.case('passes a possessive once the acronym is defined', function() {
        Assert.equal(findShoutedPassages("The RAG's answer was wrong.")[0]?.tokens, ['RAG']);
        Assert.equal(findShoutedPassages("Retrieval Augmented Generation (RAG). The RAG's answer was wrong."), []);
    });

    // Code is not the writer's prose, so a definition inside backticks defines nothing.
    Test.case('ignores a definition inside backticks', function() {
        const text = 'See `Retrieval Augmented Generation (RAG)`, then RAG cites them.';
        Assert.equal([...findDefinedAcronyms(text)], []);
        Assert.equal(findShoutedPassages(text)[0]?.tokens, ['RAG']);
    });

    // A companion text's definitions count, the way a task's body defines for its title.
    Test.case('passes an acronym a companion text defines', function() {
        const companionDefinitions = findDefinedAcronyms('Retrieval Augmented Generation (RAG) does it.');
        Assert.equal(findShoutedPassages('Ship the RAG index', companionDefinitions), []);
        Assert.equal(findShoutedPassages('Ship the RAG index')[0]?.tokens, ['RAG']);
    });
});
