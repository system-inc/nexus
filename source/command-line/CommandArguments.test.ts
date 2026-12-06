// Dependencies - Nexus
import {
    commandArgumentChoice,
    commandArgumentFlags,
    commandArgumentsHelp,
    commandArgumentsUsage,
    declareCommandArguments,
    optionalStringFlag,
    readCommandArguments,
    refuseCommandArguments,
    requiredStringFlag,
    stringFlag,
    unknownCommandArgumentFlag,
} from '@nexus/source/command-line/CommandArguments';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('stringFlag', function() {
    Test.case('reads a flag given a value', function() {
        Assert.equal(stringFlag(commandArgumentFlags(['--name=ahra']), 'name', 'fallback'), 'ahra');
        Assert.equal(stringFlag(commandArgumentFlags(['--name', 'ahra']), 'name', 'fallback'), 'ahra');
    });

    Test.case('falls back when the flag is missing', function() {
        Assert.equal(stringFlag(commandArgumentFlags([]), 'name', 'fallback'), 'fallback');
        Assert.missing(stringFlag(commandArgumentFlags([]), 'name'));
    });

    Test.case('falls back when the flag is given empty, since an empty flag is no flag', function() {
        Assert.equal(stringFlag(commandArgumentFlags(['--name=']), 'name', 'fallback'), 'fallback');
        Assert.missing(stringFlag(commandArgumentFlags(['--name=']), 'name'));
    });

    Test.case('agrees with requiredStringFlag, which refuses an empty flag', function() {
        Assert.throws(
            function() {
                requiredStringFlag(commandArgumentFlags(['--name=']), 'name');
            },
            { message: /Missing required --name <value>/u },
        );
    });
});

Test.group('optionalStringFlag', function() {
    Test.case('reads a flag given a value, in either form', function() {
        Assert.equal(optionalStringFlag(commandArgumentFlags(['--cpc', '2.50']), 'cpc'), '2.50');
        Assert.equal(optionalStringFlag(commandArgumentFlags(['--cpc=2.50']), 'cpc'), '2.50');
    });

    Test.case('returns undefined when the flag is left out', function() {
        Assert.missing(optionalStringFlag(commandArgumentFlags(['--status', 'ENABLED']), 'cpc'));
    });

    Test.case('refuses a bare flag rather than reading it as true or as absent', function() {
        Assert.throws(
            function() {
                optionalStringFlag(commandArgumentFlags(['--cpc']), 'cpc');
            },
            { message: /--cpc was given without a value, pass --cpc <value>/u },
        );
        Assert.throws(
            function() {
                optionalStringFlag(commandArgumentFlags(['--cpc', '--status', 'ENABLED']), 'cpc');
            },
            { message: /--cpc was given without a value, pass --cpc <value>/u },
        );
    });

    Test.case('refuses an empty flag the same way', function() {
        Assert.throws(
            function() {
                optionalStringFlag(commandArgumentFlags(['--cpc=']), 'cpc');
            },
            { message: /--cpc was given without a value, pass --cpc <value>/u },
        );
    });

    Test.case('reads a flag named like an object prototype member as left out', function() {
        Assert.missing(optionalStringFlag(commandArgumentFlags([]), 'constructor'));
    });
});

const qualities = ['Low', 'Medium', 'High'] as const;

Test.group('commandArgumentChoice', function() {
    Test.case('returns the valid value as listed, matching without regard to case', function() {
        Assert.equal(commandArgumentChoice('--quality', 'Medium', qualities, 'High'), 'Medium');
        Assert.equal(commandArgumentChoice('--quality', 'low', qualities, 'High'), 'Low');
    });

    Test.case('takes the fallback when the value is absent or empty, and undefined when there is none', function() {
        Assert.equal(commandArgumentChoice('--quality', undefined, qualities, 'High'), 'High');
        Assert.equal(commandArgumentChoice('--quality', '', qualities, 'High'), 'High');
        Assert.missing(commandArgumentChoice('--quality', undefined, qualities));
    });

    Test.case('exits naming the valid values when the value is not one of them', function(testContext) {
        // Prints and exits 1 outside a test; here it throws, so the refusal ends the call where the test sees it.
        const exitWithError = testContext.fake<[string], never>(function() {
            throw new Error('exited');
        });
        Assert.throws(
            function() {
                commandArgumentChoice('--quality', 'Ultra', qualities, 'High', exitWithError);
            },
            { message: 'exited' },
        );
        Assert.equal(exitWithError.calls, [['Unknown --quality Ultra. Valid values: Low, Medium, High']]);
    });
});

const knownFlags = ['--json', '--task'];

Test.group('unknownCommandArgumentFlag', function() {
    Test.case('answers null when every flag is known, a word that is no flag passed over', function() {
        Assert.equal(unknownCommandArgumentFlag(['proof', '--task', 'b8hgwg6', '--json'], knownFlags), null);
        Assert.equal(unknownCommandArgumentFlag([], knownFlags), null);
    });

    Test.case('matches a --flag=value by its flag', function() {
        Assert.equal(unknownCommandArgumentFlag(['--task=b8hgwg6'], knownFlags), null);
        Assert.equal(unknownCommandArgumentFlag(['--stat=Queued'], knownFlags), '--stat');
    });

    Test.case('answers the first unknown flag, whether first or later', function() {
        Assert.equal(unknownCommandArgumentFlag(['--stat', 'Queued', '--json'], knownFlags), '--stat');
        Assert.equal(
            unknownCommandArgumentFlag(['--json', '--task', 'x', '--folow', '--quite'], knownFlags),
            '--folow',
        );
    });

    Test.case('reads nothing after a bare --, which is body', function() {
        Assert.equal(unknownCommandArgumentFlag(['--json', '--', 'go', 'test', '--count=1'], knownFlags), null);
        Assert.equal(unknownCommandArgumentFlag(['--stat', '--', '--json'], knownFlags), '--stat');
    });
});

// A command that posts, declaring one flag of each shape the reader reads.
const postArguments = declareCommandArguments({
    subject: 'post',
    flags: [
        { name: 'note', help: 'a note kept with the post', takes: 'Text' },
        { name: 'dry-run', help: 'say what would be posted, and post nothing', takes: 'Nothing' },
        { name: 'limit', help: 'how many to post at most', takes: 'Integer' },
        { name: 'ratio', help: 'the share of followers it reaches', takes: 'Number' },
        { name: 'quality', help: 'how fine its image is', takes: 'Choice', choices: ['Low', 'Medium', 'High'] },
        { name: 'tag', help: 'a tag, given once for each', takes: 'Text', repeatable: true },
        { name: 'out', help: 'also write it to a file', takes: 'Text', valueName: 'path', valueOptional: true },
        { name: 'reason', help: 'why, in free text', takes: 'Text', dashAllowed: true },
        { name: 'title', help: 'its title, or empty to clear it', takes: 'Text', emptyAllowed: true },
    ],
    positionals: [
        { name: 'account', help: 'the account it posts from' },
        { name: 'words', help: 'the post, word by word', variadic: true, optional: true, dashAllowed: true },
    ],
});

// The usage line every refusal of a post ends with.
const postUsage =
    'Usage: post <account> [<words>...] [--note <text>] [--dry-run] [--limit <integer>] [--ratio <number>] ' +
    '[--quality Low|Medium|High] [--tag <text>]... [--out[=<path>]] [--reason <text>] [--title <text>]';

// What a run of post refuses, or a failed test naming what it read instead.
function postProblem(commandArguments: string[]): string {
    const read = readCommandArguments(commandArguments, postArguments);
    if(read.outcome === 'Read') {
        throw new Error(`post read ${JSON.stringify(commandArguments)} when it should have refused it`);
    }
    return read.problem;
}

// What a run of post read, or a failed test naming its refusal.
function postRead(commandArguments: string[]) {
    const read = readCommandArguments(commandArguments, postArguments);
    if(read.outcome === 'Refused') throw new Error(read.problem);
    return read;
}

Test.group('readCommandArguments', function() {
    Test.case('reads each declared flag as its kind, in either form', function() {
        const read = postRead([
            'kirk',
            '--note',
            'hello',
            '--dry-run',
            '--limit=3',
            '--ratio',
            '0.5',
            '--quality',
            'high',
            '--tag',
            'a',
            '--tag=b',
        ]);
        Assert.equal(read.flags, {
            note: 'hello',
            'dry-run': true,
            limit: 3,
            ratio: 0.5,
            quality: 'High',
            tag: ['a', 'b'],
            out: undefined,
            reason: undefined,
            title: undefined,
        });
        Assert.equal(read.positionals, { account: 'kirk', words: [] });
        Assert.equal(read.passThrough, []);
    });

    Test.case('reads a flag left out as false, empty or undefined by its kind', function() {
        const read = postRead(['kirk']);
        Assert.equal(read.flags['dry-run'], false);
        Assert.equal(read.flags.tag, []);
        Assert.missing(read.flags.note);
    });

    Test.case('types the read from the declarations, and gives flags only to a run that read', function() {
        const read = readCommandArguments(['kirk', '--limit', '5'], postArguments);
        // @ts-expect-error a run's flags are reached only once its outcome says it read
        Assert.notEqual(read.flags, undefined);
        if(read.outcome === 'Refused') throw new Error(read.problem);
        Assert.equal(read.flags.limit, 5);
        // @ts-expect-error a flag the declarations don't name isn't on the read
        Assert.equal(read.flags.typo, undefined);
    });

    Test.case('answers a refusal with its problem alone, never with flags beside it', function() {
        const read = readCommandArguments(['kirk', '--fast', '--note', 'kept'], postArguments);
        Assert.equal(read.outcome, 'Refused');
        Assert.equal(Object.keys(read), ['outcome', 'problem']);
    });

    Test.case('refuses a flag it does not declare, naming the closest one and every flag it takes', function() {
        Assert.equal(
            postProblem(['kirk', '--dryrun']),
            `post doesn't take the flag "--dryrun". Did you mean --dry-run? ${postUsage}`,
        );
        Assert.equal(postProblem(['kirk', '--fast']), `post doesn't take the flag "--fast". ${postUsage}`);
    });

    Test.case('quotes an unknown flag by its name, never by the value given with it', function() {
        Assert.equal(postProblem(['kirk', '--tokn=sk_live_1234']), `post doesn't take the flag "--tokn". ${postUsage}`);
    });

    Test.case(
        'ends the flags at a bare -- where the last positional is free text, each word after it text',
        function() {
            const read = postRead(['kirk', '--dry-run', 'hello', '--', '--note', '-x', '--']);
            Assert.equal(read.flags['dry-run'], true);
            Assert.missing(read.flags.note);
            Assert.equal(read.positionals, { account: 'kirk', words: ['hello', '--note', '-x', '--'] });
            Assert.equal(postProblem(['kirk', '--', '']), `post was given an empty argument. ${postUsage}`);
            Assert.equal(read.passThrough, []);
        },
    );

    Test.case('fills the positionals still open after a bare --, in order, before the free text', function() {
        Assert.equal(postRead(['--', '--kirk', 'hello']).positionals, { account: '--kirk', words: ['hello'] });
    });

    Test.case('refuses a bare -- where nothing is handed on and no free text takes the words after it', function() {
        const copyArguments = declareCommandArguments({
            subject: 'copy',
            flags: [],
            positionals: [
                { name: 'from', help: 'the file copied' },
                { name: 'to', help: 'where it goes', optional: true },
            ],
        });
        Assert.equal(readCommandArguments(['a', '--', 'b'], copyArguments), {
            outcome: 'Refused',
            problem:
                'copy doesn\'t take "--", since it hands nothing on to another command and takes no free text. Usage: copy <from> [<to>]',
        });
    });

    Test.case('refuses an argument with a dash where no positional takes one, naming a flag it may mean', function() {
        Assert.equal(
            postProblem(['-dry-run']),
            `post doesn't take the argument "-dry-run". Did you mean --dry-run? ${postUsage}`,
        );
    });

    Test.case('refuses a flag given twice, and a repeatable one given the same value twice', function() {
        Assert.equal(postProblem(['kirk', '--note', 'a', '--note', 'b']), `--note was given twice. ${postUsage}`);
        Assert.equal(postProblem(['kirk', '--dry-run', '--dry-run']), `--dry-run was given twice. ${postUsage}`);
        Assert.equal(postProblem(['kirk', '--tag', 'a', '--tag=a']), `--tag "a" was given twice. ${postUsage}`);
    });

    Test.case('refuses a switch given a value', function() {
        Assert.equal(
            postProblem(['kirk', '--dry-run=yes']),
            `--dry-run takes no value, and was given "yes". ${postUsage}`,
        );
    });

    Test.case('names the first problem in argument order', function() {
        Assert.equal(
            postProblem(['kirk', '--limit', 'many', '--fast']),
            `--limit takes a whole number, and was given "many". ${postUsage}`,
        );
    });
});

Test.group('readCommandArguments values', function() {
    Test.case('refuses a value flag given none, or an empty one', function() {
        Assert.equal(postProblem(['kirk', '--note']), `--note needs a value. ${postUsage}`);
        Assert.equal(postProblem(['kirk', '--note', '']), `--note was given an empty value. ${postUsage}`);
        Assert.equal(postProblem(['kirk', '--note=']), `--note was given an empty value. ${postUsage}`);
    });

    Test.case('reads an empty value where the flag allows one, so it can clear what it names', function() {
        Assert.equal(postRead(['kirk', '--title', '']).flags.title, '');
        Assert.equal(postRead(['kirk', '--title=']).flags.title, '');
    });

    Test.case('never takes a flag as the value before it, so a forgotten value cannot swallow a switch', function() {
        Assert.equal(
            postProblem(['kirk', '--note', '--dry-run']),
            `--note needs a value, and the next argument is the flag "--dry-run"; ` +
                `a value spelled like a flag is given as --note=<value>. ${postUsage}`,
        );
        Assert.equal(
            postProblem(['kirk', '--reason', '--dry-run']),
            `--reason needs a value, and the next argument is the flag "--dry-run"; ` +
                `a value spelled like a flag is given as --reason=<value>. ${postUsage}`,
        );
        Assert.equal(
            postProblem(['kirk', '--note', '--drty-run']),
            `--note needs a value, and the next argument is the flag "--drty-run"; ` +
                `a value spelled like a flag is given as --note=<value>. ${postUsage}`,
        );
        Assert.equal(
            postProblem(['kirk', '--note', '--tag=sk_live_1234']),
            `--note needs a value, and the next argument is the flag "--tag"; ` +
                `a value spelled like a flag is given as --note=<value>. ${postUsage}`,
        );
        const valueLikeAFlag = postRead(['kirk', '--note=--dry-run']);
        Assert.equal(valueLikeAFlag.flags.note, '--dry-run');
        Assert.equal(valueLikeAFlag.flags['dry-run'], false);
    });

    Test.case('takes a value starting with a dash in the = form, or after a flag whose value is free text', function() {
        Assert.equal(
            postProblem(['kirk', '--note', '-11']),
            `--note needs a value, and the next argument "-11" starts with a dash; give it as --note=-11. ${postUsage}`,
        );
        Assert.equal(postRead(['kirk', '--note=-11']).flags.note, '-11');
        Assert.equal(postRead(['kirk', '--reason', '-11 re-cut on main']).flags.reason, '-11 re-cut on main');
    });

    Test.case('takes a negative number after a flag that takes a number', function() {
        const read = postRead(['kirk', '--limit', '-2', '--ratio', '-0.25']);
        Assert.equal(read.flags.limit, -2);
        Assert.equal(read.flags.ratio, -0.25);
    });

    Test.case('refuses a value that is not its kind, naming the kind, and never falls back', function() {
        Assert.equal(
            postProblem(['kirk', '--limit', '2.5']),
            `--limit takes a whole number, and was given "2.5". ${postUsage}`,
        );
        Assert.equal(
            postProblem(['kirk', '--ratio', '1e3']),
            `--ratio takes a number, and was given "1e3". ${postUsage}`,
        );
        Assert.equal(
            postProblem(['kirk', '--ratio', 'half']),
            `--ratio takes a number, and was given "half". ${postUsage}`,
        );
        Assert.equal(
            postProblem(['kirk', '--quality', 'Ultra']),
            `--quality takes one of Low, Medium, High, and was given "Ultra". ${postUsage}`,
        );
    });

    Test.case('reads a flag whose value is optional alone, or given its value in the = form', function() {
        Assert.equal(postRead(['kirk', '--out']).flags.out, true);
        Assert.equal(postRead(['kirk', '--out=post.json']).flags.out, 'post.json');
        const switchAfter = postRead(['kirk', '--out', '--dry-run']);
        Assert.equal(switchAfter.flags.out, true);
        Assert.equal(switchAfter.flags['dry-run'], true);
    });

    Test.case(
        'never takes the word after a flag whose value is optional, so that word reads as what it is',
        function() {
            const read = postRead(['kirk', '--out', 'hello']);
            Assert.equal(read.flags.out, true);
            Assert.equal(read.positionals.words, ['hello']);
        },
    );
});

Test.group('readCommandArguments positionals', function() {
    Test.case('reads named positionals, a variadic last one taking the rest', function() {
        Assert.equal(postRead(['kirk', 'hello', '-5', 'degrees']).positionals, {
            account: 'kirk',
            words: ['hello', '-5', 'degrees'],
        });
    });

    Test.case('takes positionals among the flags', function() {
        Assert.equal(postRead(['--dry-run', 'kirk', '--note', 'n', 'hi']).positionals, {
            account: 'kirk',
            words: ['hi'],
        });
    });

    Test.case('refuses a required positional left out', function() {
        Assert.equal(postProblem(['--dry-run']), `post needs <account>. ${postUsage}`);
    });

    Test.case('refuses an empty positional, and one with a dash where it takes none', function() {
        Assert.equal(postProblem(['']), `post was given an empty argument. ${postUsage}`);
        Assert.equal(postProblem(['-kirk']), `post doesn't take the argument "-kirk". ${postUsage}`);
    });

    Test.case('reads a flag-shaped argument as a flag even where a positional takes text with a dash', function() {
        Assert.equal(postProblem(['kirk', 'hello', '--world']), `post doesn't take the flag "--world". ${postUsage}`);
    });

    Test.case('refuses positionals past the most it takes, and short of the fewest', function() {
        const copyArguments = declareCommandArguments({
            subject: 'copy',
            flags: [],
            positionals: [
                { name: 'from', help: 'the file copied' },
                { name: 'to', help: 'where it goes', optional: true },
            ],
        });
        const filesArguments = declareCommandArguments({
            subject: 'send',
            flags: [],
            positionals: [{ name: 'file', help: 'a file sent', variadic: true, minimum: 2, maximum: 3 }],
        });
        Assert.equal(readCommandArguments(['a'], copyArguments), {
            outcome: 'Read',
            flags: {},
            positionals: { from: 'a', to: undefined },
            passThrough: [],
        });
        Assert.equal(readCommandArguments(['a', 'b', 'c'], copyArguments), {
            outcome: 'Refused',
            problem: 'copy doesn\'t take the argument "c". Usage: copy <from> [<to>]',
        });
        Assert.equal(readCommandArguments(['a'], filesArguments), {
            outcome: 'Refused',
            problem: 'send needs at least 2 <file>. Usage: send <file>...',
        });
        Assert.equal(readCommandArguments(['a', 'b', 'c', 'd'], filesArguments), {
            outcome: 'Refused',
            problem: 'send doesn\'t take the argument "d". Usage: send <file>...',
        });
    });
});

const jobArguments = declareCommandArguments({
    subject: 'job',
    flags: [{ name: 'box', help: 'the box it runs on', takes: 'Text', required: true }],
    passThrough: { name: 'command', help: 'the command the box runs', required: true },
});

Test.group('readCommandArguments required flags and pass-through', function() {
    Test.case('hands everything after -- on, unread, as its own list', function() {
        const read = readCommandArguments(['--box', 'Sun1', '--', 'df', '-h', '--box', 'x', '--'], jobArguments);
        Assert.equal(read, {
            outcome: 'Read',
            flags: { box: 'Sun1' },
            positionals: {},
            passThrough: ['df', '-h', '--box', 'x', '--'],
        });
    });

    Test.case('refuses a required flag or a required pass-through left out', function() {
        Assert.equal(readCommandArguments(['--', 'df'], jobArguments), {
            outcome: 'Refused',
            problem: 'job needs --box <text>. Usage: job --box <text> -- <command>...',
        });
        Assert.equal(readCommandArguments(['--box', 'Sun1', '--'], jobArguments), {
            outcome: 'Refused',
            problem: 'job needs <command>, given after --. Usage: job --box <text> -- <command>...',
        });
    });
});

const setArguments = declareCommandArguments({
    subject: 'set',
    flags: [
        { name: 'pin', help: 'the pin it unlocks with', takes: 'Integer', secret: true },
        { name: 'token', help: 'a token it holds', takes: 'Text', repeatable: true, secret: true },
    ],
    positionals: [
        { name: 'key', help: 'the name it is kept under' },
        { name: 'value', help: 'what it keeps', secret: true },
    ],
});
const setUsage = 'Usage: set <key> <value> [--pin <integer>] [--token <text>]...';

Test.group('readCommandArguments secrets', function() {
    Test.case('never quotes a secret value in a refusal', function() {
        Assert.equal(readCommandArguments(['k', 'v', '--pin', 'sk_123'], setArguments), {
            outcome: 'Refused',
            problem: `--pin takes a whole number. ${setUsage}`,
        });
        Assert.equal(readCommandArguments(['k', 'v', '--token', 'sk_1', '--token', 'sk_1'], setArguments), {
            outcome: 'Refused',
            problem: `--token was given the same value twice. ${setUsage}`,
        });
        Assert.equal(readCommandArguments(['k', 'v', '--pin', '-sk_1'], setArguments), {
            outcome: 'Refused',
            problem: `--pin needs a value, and the next argument starts with a dash; give it as --pin=<value>. ${setUsage}`,
        });
    });

    Test.case('names an argument it refuses by its place, where the command keeps a secret', function() {
        Assert.equal(readCommandArguments(['KEY', 'sk_live_1234', 'extra'], setArguments), {
            outcome: 'Refused',
            problem: `set doesn't take its 3rd argument. ${setUsage}`,
        });
        Assert.equal(readCommandArguments(['KEY', '--sk_live_1234'], setArguments), {
            outcome: 'Refused',
            problem: `set doesn't take its 2nd argument, a flag it doesn't declare. ${setUsage}`,
        });
    });

    Test.case('quotes nothing typed, where the command keeps a secret, even for a flag that is not secret', function() {
        const noteArguments = declareCommandArguments({
            subject: 'note',
            flags: [
                { name: 'limit', help: 'at most', takes: 'Integer' },
                { name: 'dry-run', help: 'nothing kept', takes: 'Nothing' },
            ],
            positionals: [{ name: 'value', help: 'what it keeps', secret: true }],
        });
        const noteUsage = 'Usage: note <value> [--limit <integer>] [--dry-run]';
        Assert.equal(readCommandArguments(['v', '--limit', 'sk_1'], noteArguments), {
            outcome: 'Refused',
            problem: `--limit takes a whole number. ${noteUsage}`,
        });
        Assert.equal(readCommandArguments(['v', '--dry-run=sk_1'], noteArguments), {
            outcome: 'Refused',
            problem: `--dry-run takes no value, and was given one. ${noteUsage}`,
        });
        Assert.equal(readCommandArguments(['v', '--limit', '--sk_1'], noteArguments), {
            outcome: 'Refused',
            problem: `--limit needs a value, and the next argument is a flag; a value spelled like a flag is given as --limit=<value>. ${noteUsage}`,
        });
    });

    Test.case('keeps a secret whether a flag or a positional declares it', function() {
        const unlockArguments = declareCommandArguments({
            subject: 'unlock',
            flags: [{ name: 'pin', help: 'the pin it unlocks with', takes: 'Integer', secret: true }],
        });
        Assert.equal(readCommandArguments(['--pin', 'sk_1'], unlockArguments), {
            outcome: 'Refused',
            problem: '--pin takes a whole number. Usage: unlock [--pin <integer>]',
        });
        Assert.equal(readCommandArguments(['sk_1'], unlockArguments), {
            outcome: 'Refused',
            problem: "unlock doesn't take its 1st argument. Usage: unlock [--pin <integer>]",
        });
    });

    Test.case('says a secret in the help by its name alone, since the help reads only the declaration', function() {
        Assert.equal(
            commandArgumentsHelp(setArguments),
            [
                setUsage,
                '',
                '  <key>                the name it is kept under',
                '  <value>              what it keeps',
                '  --pin <integer>      the pin it unlocks with',
                '  --token <text>...    a token it holds',
            ].join('\n'),
        );
    });
});

Test.group('declareCommandArguments', function() {
    Test.case('refuses a declaration a person could not call', function() {
        Assert.throws(
            function() {
                declareCommandArguments({ subject: 'post', flags: [{ name: '', help: 'nothing', takes: 'Nothing' }] });
            },
            {
                message:
                    /post declares a flag named "", and a flag's name is small letters and digits joined by dashes/u,
            },
        );
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'post',
                    flags: [{ name: '--note', help: 'a note', takes: 'Text' }],
                });
            },
            { message: /post declares a flag named "--note"/u },
        );
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'post',
                    flags: [
                        { name: 'note', help: 'a note', takes: 'Text' },
                        { name: 'note', help: 'a note again', takes: 'Nothing' },
                    ],
                });
            },
            { message: /post declares --note twice/u },
        );
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'post',
                    flags: [{ name: 'quality', help: 'how fine', takes: 'Choice', choices: [] }],
                });
            },
            { message: /post declares --quality a choice with no choices/u },
        );
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'post',
                    flags: [{ name: 'dry-run', help: 'nothing posted', takes: 'Nothing', required: true }],
                });
            },
            { message: /post declares --dry-run a switch with required, which only a flag taking a value has/u },
        );
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'post',
                    flags: [{ name: 'limit', help: 'at most', takes: 'Integer', emptyAllowed: true }],
                });
            },
            { message: /post declares --limit empty allowed, which only a flag taking text has/u },
        );
    });

    Test.case('refuses positionals that could not be told apart', function() {
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'send',
                    flags: [],
                    positionals: [
                        { name: 'files', help: 'the files', variadic: true },
                        { name: 'to', help: 'who to' },
                    ],
                });
            },
            { message: /send declares <files> variadic, and only its last positional may be/u },
        );
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'send',
                    flags: [],
                    positionals: [
                        { name: 'from', help: 'who from', optional: true },
                        { name: 'to', help: 'who to' },
                    ],
                });
            },
            { message: /send declares <to> required after an optional positional/u },
        );
    });
});

Test.group('commandArgumentsHelp', function() {
    Test.case('says the usage and what each argument does, from the declarations', function() {
        Assert.equal(commandArgumentsUsage(postArguments), postUsage.slice('Usage: post '.length));
        Assert.equal(
            commandArgumentsHelp(
                declareCommandArguments({
                    subject: 'job',
                    flags: [
                        { name: 'box', help: 'the box it runs on', takes: 'Text', required: true },
                        { name: 'tag', help: 'a tag, once for each', takes: 'Text', repeatable: true },
                    ],
                    positionals: [{ name: 'name', help: 'what it is called', optional: true }],
                    passThrough: { name: 'command', help: 'the command the box runs' },
                }),
            ),
            [
                'Usage: job [<name>] --box <text> [--tag <text>]... [-- <command>...]',
                '',
                '  <name>             what it is called',
                '  --box <text>       the box it runs on',
                '  --tag <text>...    a tag, once for each',
                '  -- <command>...    the command the box runs',
            ].join('\n'),
        );
    });
});

const priceArguments = declareCommandArguments({
    subject: 'price',
    flags: [],
    positionals: [
        { name: 'amount', help: 'how much', takes: 'Number' },
        { name: 'count', help: 'how many', takes: 'Integer' },
        { name: 'interval', help: 'how often', takes: 'Choice', choices: ['Month', 'Year'] },
        { name: 'note', help: 'a note, or empty for none', emptyAllowed: true },
        { name: 'ratings', help: 'each rating', takes: 'Integer', variadic: true, optional: true },
    ],
});
const priceUsage = 'Usage: price <amount> <count> <interval> <note> [<ratings>...]';

Test.group('readCommandArguments typed positionals', function() {
    Test.case('reads each positional as its kind, a variadic one as a list of it', function() {
        const read = readCommandArguments(['79.99', '3', 'month', 'kept', '5', '-1'], priceArguments);
        if(read.outcome === 'Refused') throw new Error(read.problem);
        Assert.equal(read.positionals, {
            amount: 79.99,
            count: 3,
            interval: 'Month',
            note: 'kept',
            ratings: [5, -1],
        });
        Assert.equal(read.positionals.amount, 79.99);
        Assert.equal(read.positionals.interval, 'Month');
        Assert.equal(read.positionals.ratings, [5, -1]);
    });

    Test.case('takes a negative number where a positional takes a number', function() {
        const read = readCommandArguments(['-2.5', '-4', 'Year', 'n'], priceArguments);
        Assert.same(read.outcome, 'Read');
        Assert.equal(read.positionals.amount, -2.5);
        Assert.equal(read.positionals.count, -4);
    });

    Test.case('refuses a positional that is not its kind, naming the kind, and never falls back', function() {
        Assert.equal(readCommandArguments(['$120', '3', 'Month', 'n'], priceArguments), {
            outcome: 'Refused',
            problem: `<amount> takes a number, and was given "$120". ${priceUsage}`,
        });
        Assert.equal(readCommandArguments(['12abc', '3', 'Month', 'n'], priceArguments), {
            outcome: 'Refused',
            problem: `<amount> takes a number, and was given "12abc". ${priceUsage}`,
        });
        Assert.equal(readCommandArguments(['1', '2.5', 'Month', 'n'], priceArguments), {
            outcome: 'Refused',
            problem: `<count> takes a whole number, and was given "2.5". ${priceUsage}`,
        });
        Assert.equal(readCommandArguments(['1', '2', 'Week', 'n'], priceArguments), {
            outcome: 'Refused',
            problem: `<interval> takes one of Month, Year, and was given "Week". ${priceUsage}`,
        });
        Assert.equal(readCommandArguments(['1', '2', 'Year', 'n', 'five'], priceArguments), {
            outcome: 'Refused',
            problem: `<ratings> takes a whole number, and was given "five". ${priceUsage}`,
        });
    });

    Test.case('reads an empty positional where it allows one, and refuses one anywhere else', function() {
        const read = readCommandArguments(['1', '2', 'Year', ''], priceArguments);
        Assert.same(read.outcome, 'Read');
        Assert.equal(read.positionals.note, '');
        Assert.equal(readCommandArguments(['', '2', 'Year', 'n'], priceArguments), {
            outcome: 'Refused',
            problem: `price was given an empty argument. ${priceUsage}`,
        });
    });

    Test.case('refuses a positional declaration whose kind could not be read', function() {
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'price',
                    flags: [],
                    positionals: [{ name: 'interval', help: 'how often', takes: 'Choice', choices: [] }],
                });
            },
            { message: /price declares <interval> a choice with no choices/u },
        );
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'price',
                    flags: [],
                    positionals: [{ name: 'amount', help: 'how much', takes: 'Number', emptyAllowed: true }],
                });
            },
            { message: /price declares <amount> empty allowed, which only a positional taking text has/u },
        );
        Assert.throws(
            function() {
                declareCommandArguments({
                    subject: 'price',
                    flags: [],
                    positionals: [{ name: 'note', help: 'a note', choices: ['A'] }],
                });
            },
            { message: /price declares <note> choices, which only a positional taking a choice has/u },
        );
    });
});

Test.group('refuseCommandArguments', function() {
    Test.case("refuses after the read in the reader's own words, ending with the usage line", function() {
        Assert.equal(refuseCommandArguments(postArguments, '--title needs --note beside it'), {
            outcome: 'Refused',
            problem: `--title needs --note beside it. ${postUsage}`,
        });
    });
});
