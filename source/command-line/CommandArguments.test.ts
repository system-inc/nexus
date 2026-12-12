// Dependencies - Nexus
import type {
    CommandArgumentFlagDeclarationInterface,
    CommandArgumentsDeclarationInterface,
} from '@nexus/source/command-line/CommandArguments';
import {
    commandArgumentsHelp,
    commandArgumentsUsage,
    declareCommandArguments,
    readCommandArguments,
    refuseCommandArguments,
} from '@nexus/source/command-line/CommandArguments';
import { Assert } from '@nexus/source/errors/Assert';
import { Json } from '@nexus/source/serialization/Json';
import { Test } from '@nexus/source/testing/Test';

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
        throw new Error(`post read ${Json.encode(commandArguments)} when it should have refused it`);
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

// What a declaration that can't be called throws as it is declared, or a failed test when it is declared.
function declarationProblem(declaration: CommandArgumentsDeclarationInterface): string {
    try {
        declareCommandArguments(declaration);
    }
    catch(caught) {
        if(caught instanceof Error) return caught.message;
        throw caught;
    }
    throw new Error(`${declaration.subject} was declared when it should have been refused`);
}

// A command that deploys, declaring short names in both cases beside a flag with none, and taking free text.
const deployArguments = declareCommandArguments({
    subject: 'deploy',
    flags: [
        {
            name: 'environment',
            shortName: 'e',
            help: 'the environment to run against',
            takes: 'Text',
            valueName: 'name',
        },
        { name: 'include', shortName: 'i', help: 'print the status and response headers too', takes: 'Nothing' },
        { name: 'header', shortName: 'H', help: 'an extra header, as "Name: value"', takes: 'Text', repeatable: true },
        { name: 'dry-run', help: 'say what would be done, and do nothing', takes: 'Nothing' },
    ],
    positionals: [{ name: 'words', help: 'a note kept with it', variadic: true, optional: true, dashAllowed: true }],
});
const deployUsage = 'Usage: deploy [<words>...] [--environment <name>] [--include] [--header <text>]... [--dry-run]';

// What a run of deploy read, or a failed test naming its refusal.
function deployRead(commandArguments: string[]) {
    const read = readCommandArguments(commandArguments, deployArguments);
    if(read.outcome === 'Refused') throw new Error(read.problem);
    return read;
}

// A command that takes no free text, so an argument with a dash has nowhere to go.
const statusArguments = declareCommandArguments({
    subject: 'status',
    flags: [{ name: 'environment', shortName: 'e', help: 'the environment', takes: 'Text' }],
});

Test.group('readCommandArguments short names', function() {
    Test.case('reads a declared short as its long form, in either form', function() {
        Assert.equal(deployRead(['-e', 'Production', '-i', '-H', 'A: 1', '-H=B: 2']).flags, {
            environment: 'Production',
            include: true,
            header: ['A: 1', 'B: 2'],
            'dry-run': false,
        });
        Assert.equal(deployRead(['-e=Production']).flags.environment, 'Production');
        Assert.equal(deployRead(['-e=-5']).flags.environment, '-5');
    });

    Test.case('matches a short with case, so -i and -I are different flags', function() {
        const read = deployRead(['-I']);
        Assert.equal(read.flags.include, false);
        Assert.equal(read.positionals.words, ['-I']);
    });

    Test.case('reads a dash and a letter no flag declares as any argument starting with a dash', function() {
        Assert.equal(readCommandArguments(['-x'], statusArguments), {
            outcome: 'Refused',
            problem: 'status doesn\'t take the argument "-x". Usage: status [--environment <text>]',
        });
        Assert.equal(deployRead(['-x']).positionals.words, ['-x']);
    });

    Test.case('reads a declared short as a flag wherever it stands before a bare --, even among free text', function() {
        const read = deployRead(['hello', '-i', 'world', '--', '-e']);
        Assert.equal(read.flags.include, true);
        Assert.missing(read.flags.environment);
        Assert.equal(read.positionals.words, ['hello', 'world', '-e']);
    });

    Test.case('never reads letters run together as shorts, since each could be read several ways', function() {
        const read = deployRead(['-ei', '-eProduction']);
        Assert.equal(read.flags.include, false);
        Assert.missing(read.flags.environment);
        Assert.equal(read.positionals.words, ['-ei', '-eProduction']);
        Assert.equal(readCommandArguments(['-eProduction'], statusArguments), {
            outcome: 'Refused',
            problem: 'status doesn\'t take the argument "-eProduction". Usage: status [--environment <text>]',
        });
    });

    Test.case('names the flag by its long name in every refusal, even where its short was typed', function() {
        const problem = function(commandArguments: string[]): string {
            const read = readCommandArguments(commandArguments, deployArguments);
            return read.outcome === 'Refused' ? read.problem : 'read';
        };
        Assert.equal(problem(['-e']), `--environment needs a value. ${deployUsage}`);
        Assert.equal(problem(['-e', 'a', '--environment', 'b']), `--environment was given twice. ${deployUsage}`);
        Assert.equal(problem(['-i=yes']), `--include takes no value, and was given "yes". ${deployUsage}`);
        Assert.equal(
            problem(['--environment', '-i']),
            `--environment needs a value, and the next argument is the flag "-i"; ` +
                `a value spelled like a flag is given as --environment=<value>. ${deployUsage}`,
        );
        Assert.equal(
            problem(['-e', '-x']),
            `--environment needs a value, and the next argument "-x" starts with a dash; give it as --environment=-x. ${deployUsage}`,
        );
    });

    Test.case(
        'writes each flag row with its short, indents a row without one, and keeps long names in usage',
        function() {
            Assert.equal(
                commandArgumentsHelp(deployArguments),
                [
                    deployUsage,
                    '',
                    '  <words>...                  a note kept with it',
                    '  -e, --environment <name>    the environment to run against',
                    '  -i, --include               print the status and response headers too',
                    '  -H, --header <text>...      an extra header, as "Name: value"',
                    '      --dry-run               say what would be done, and do nothing',
                ].join('\n'),
            );
        },
    );

    Test.case('refuses a short that is not one letter, is h, or is declared twice', function() {
        const flag = { name: 'environment', help: 'the environment', takes: 'Text' } as const;
        Assert.equal(
            declarationProblem({ subject: 'deploy', flags: [{ ...flag, shortName: 'en' }] }),
            'deploy declares --environment the short name "en", and a short name is one letter',
        );
        Assert.equal(
            declarationProblem({ subject: 'deploy', flags: [{ ...flag, shortName: '1' }] }),
            'deploy declares --environment the short name "1", and a short name is one letter',
        );
        Assert.equal(
            declarationProblem({ subject: 'deploy', flags: [{ ...flag, shortName: 'h' }] }),
            'deploy declares --environment the short name "h", which the command line keeps for help',
        );
        Assert.equal(
            declarationProblem({
                subject: 'deploy',
                flags: [
                    { ...flag, shortName: 'e' },
                    { name: 'everything', shortName: 'e', help: 'all of it', takes: 'Nothing' },
                ],
            }),
            'deploy declares -e twice',
        );
    });
});

// A command that serves a studio, each flag declaring what it reads as when left out.
const studioArguments = declareCommandArguments({
    subject: 'studio',
    flags: [
        { name: 'port', shortName: 'p', help: 'the port the studio listens on', takes: 'Integer', default: 4983 },
        { name: 'host', help: 'the host it listens on', takes: 'Text', default: 'localhost' },
        { name: 'format', help: 'how the key is written', takes: 'Choice', choices: ['Json', 'Toml'], default: 'Json' },
        { name: 'label', help: 'a label, or empty for none', takes: 'Text', emptyAllowed: true, default: '' },
    ],
});

Test.group('readCommandArguments defaults', function() {
    Test.case('reads a flag left out as its default, typed as its kind and never undefined', function() {
        const read = readCommandArguments([], studioArguments);
        if(read.outcome === 'Refused') throw new Error(read.problem);
        Assert.equal(read.flags.port satisfies number, 4983);
        Assert.equal(read.flags.format satisfies 'Json' | 'Toml', 'Json');
        Assert.equal(read.flags, { port: 4983, host: 'localhost', format: 'Json', label: '' });
    });

    Test.case('reads a flag given as what was given, the default left aside', function() {
        Assert.equal(readCommandArguments(['-p', '3000', '--host=0.0.0.0', '--format', 'toml'], studioArguments), {
            outcome: 'Read',
            flags: { port: 3000, host: '0.0.0.0', format: 'Toml', label: '' },
            positionals: {},
            passThrough: [],
        });
    });

    Test.case('says each default in the help, and leaves the usage line as it is', function() {
        Assert.equal(
            commandArgumentsHelp(studioArguments),
            [
                'Usage: studio [--port <integer>] [--host <text>] [--format Json|Toml] [--label <text>]',
                '',
                '  -p, --port <integer>      the port the studio listens on (4983 when left out)',
                '      --host <text>         the host it listens on (localhost when left out)',
                '      --format Json|Toml    how the key is written (Json when left out)',
                '      --label <text>        a label, or empty for none ("" when left out)',
            ].join('\n'),
        );
    });

    Test.case('refuses a default the flag could never read as, or one it could never be read for', function() {
        const declared = function(flag: CommandArgumentFlagDeclarationInterface): string {
            return declarationProblem({ subject: 'studio', flags: [flag] });
        };
        Assert.equal(
            declared({ name: 'open', help: 'open it', takes: 'Nothing', default: 'yes' }),
            'studio declares --open a switch with default, which only a flag taking a value has',
        );
        Assert.equal(
            declared({ name: 'port', help: 'the port', takes: 'Integer', required: true, default: 1 }),
            'studio declares --port a default and required, so its default could never be read',
        );
        Assert.equal(
            declared({ name: 'tag', help: 'a tag', takes: 'Text', repeatable: true, default: 'a' }),
            "studio declares --tag a default, which a repeatable flag can't have, since left out it reads as none",
        );
        Assert.equal(
            declared({ name: 'out', help: 'a file', takes: 'Text', valueOptional: true, default: 'a' }),
            "studio declares --out a default, which a flag whose value may be left off can't have, since left out and given alone would be two absences",
        );
        Assert.equal(
            declared({ name: 'token', help: 'a token', takes: 'Text', secret: true, default: 'sk_1' }),
            "studio declares --token a default, which a secret flag can't have, since its help would print it",
        );
        Assert.equal(
            declared({ name: 'port', help: 'the port', takes: 'Integer', default: 2.5 }),
            "studio declares --port a default that isn't a whole number",
        );
        Assert.equal(
            declared({ name: 'ratio', help: 'the ratio', takes: 'Number', default: '0.5' }),
            "studio declares --ratio a default that isn't a number",
        );
        Assert.equal(
            declared({ name: 'format', help: 'the format', takes: 'Choice', choices: ['Json'], default: 'json' }),
            "studio declares --format a default that isn't one of its choices as spelled",
        );
        Assert.equal(
            declared({ name: 'host', help: 'the host', takes: 'Text', default: 80 }),
            "studio declares --host a default that isn't text",
        );
        Assert.equal(
            declared({ name: 'host', help: 'the host', takes: 'Text', default: '' }),
            'studio declares --host an empty default, which only a flag allowing an empty value has',
        );
    });
});

// A command whose required flag and positional each say why they are required.
const logsArguments = declareCommandArguments({
    subject: 'logs live',
    flags: [
        {
            name: 'environment',
            help: 'the environment',
            takes: 'Text',
            valueName: 'name',
            required: true,
            requiredBecause: 'logs from the wrong environment look exactly like logs from the right one',
        },
    ],
    positionals: [
        { name: 'worker', help: 'the worker whose logs are read', requiredBecause: 'a workspace has many workers' },
    ],
});
const logsUsage = 'Usage: logs live <worker> --environment <name>';

Test.group('readCommandArguments reasons a flag is required', function() {
    Test.case('ends the refusal of a required flag or positional left out with why it is required', function() {
        Assert.equal(readCommandArguments(['api'], logsArguments), {
            outcome: 'Refused',
            problem: `logs live needs --environment <name>, since logs from the wrong environment look exactly like logs from the right one. ${logsUsage}`,
        });
        Assert.equal(readCommandArguments(['--environment', 'Production'], logsArguments), {
            outcome: 'Refused',
            problem: `logs live needs <worker>, since a workspace has many workers. ${logsUsage}`,
        });
    });

    Test.case('leaves the help as it is, since the reason is said where it is needed', function() {
        Assert.equal(
            commandArgumentsHelp(logsArguments),
            [
                logsUsage,
                '',
                '  <worker>                the worker whose logs are read',
                '  --environment <name>    the environment',
            ].join('\n'),
        );
    });

    Test.case('refuses a reason on what is not required', function() {
        Assert.equal(
            declarationProblem({
                subject: 'logs',
                flags: [{ name: 'environment', help: 'the environment', takes: 'Text', requiredBecause: 'it matters' }],
            }),
            "logs declares --environment a reason it is required, and it isn't required",
        );
        Assert.equal(
            declarationProblem({
                subject: 'logs',
                flags: [{ name: 'follow', help: 'keep reading', takes: 'Nothing', requiredBecause: 'it matters' }],
            }),
            'logs declares --follow a switch with requiredBecause, which only a flag taking a value has',
        );
        Assert.equal(
            declarationProblem({
                subject: 'logs',
                flags: [
                    {
                        name: 'environment',
                        help: 'the environment',
                        takes: 'Text',
                        required: true,
                        requiredBecause: '',
                    },
                ],
            }),
            'logs declares --environment an empty reason it is required',
        );
        Assert.equal(
            declarationProblem({
                subject: 'logs',
                flags: [],
                positionals: [{ name: 'worker', help: 'the worker', optional: true, requiredBecause: 'it matters' }],
            }),
            'logs declares <worker> a reason it is required, and it may be left out',
        );
    });
});

// A command whose flags need each other, one of them defaulted.
const buildArguments = declareCommandArguments({
    subject: 'build',
    flags: [
        { name: 'analyze', help: 'analyze the output', takes: 'Nothing' },
        { name: 'expand', help: 'show every file', takes: 'Nothing', needs: ['analyze'] },
        { name: 'meta', help: 'its meta information', takes: 'Nothing', needs: ['analyze', 'out'] },
        { name: 'out', help: 'where it is written', takes: 'Text', valueName: 'path', default: 'dist' },
    ],
});
const buildUsage = 'Usage: build [--analyze] [--expand] [--meta] [--out <path>]';

// A command that takes exactly one of two flags.
const importArguments = declareCommandArguments({
    subject: 'secrets import',
    flags: [
        { name: 'env', help: 'the variable holding the secrets', takes: 'Text', valueName: 'name', excludes: ['file'] },
        { name: 'file', help: 'the file holding the secrets', takes: 'Text', valueName: 'path' },
        { name: 'dry-run', help: 'say what would be imported', takes: 'Nothing' },
    ],
    needsOneOf: [['env', 'file']],
});
const importUsage = 'Usage: secrets import [--env <name>] [--file <path>] [--dry-run]';

Test.group('readCommandArguments relations', function() {
    Test.case('reads flags whose relations hold', function() {
        Assert.same(readCommandArguments(['--analyze', '--expand'], buildArguments).outcome, 'Read');
        Assert.same(readCommandArguments(['--analyze', '--meta', '--out', 'build'], buildArguments).outcome, 'Read');
        Assert.same(readCommandArguments(['--env', 'SECRETS'], importArguments).outcome, 'Read');
        Assert.same(readCommandArguments(['--file', 'secrets.env', '--dry-run'], importArguments).outcome, 'Read');
    });

    Test.case('refuses a flag given without one it needs, where a default never counts as given', function() {
        Assert.equal(readCommandArguments(['--expand'], buildArguments), {
            outcome: 'Refused',
            problem: `--expand needs --analyze beside it. ${buildUsage}`,
        });
        Assert.equal(readCommandArguments(['--analyze', '--meta'], buildArguments), {
            outcome: 'Refused',
            problem: `--meta needs --out beside it. ${buildUsage}`,
        });
    });

    Test.case('refuses flags that exclude each other given together, and a group given none of', function() {
        Assert.equal(readCommandArguments(['--file', 'secrets.env', '--env', 'SECRETS'], importArguments), {
            outcome: 'Refused',
            problem: `--env and --file can't be given together. ${importUsage}`,
        });
        Assert.equal(readCommandArguments(['--dry-run'], importArguments), {
            outcome: 'Refused',
            problem: `secrets import needs --env or --file. ${importUsage}`,
        });
    });

    Test.case('refuses what is wrong with an argument on its own before how the flags relate', function() {
        Assert.equal(readCommandArguments(['--env', 'SECRETS', '--file'], importArguments), {
            outcome: 'Refused',
            problem: `--file needs a value. ${importUsage}`,
        });
        Assert.equal(readCommandArguments(['--expand', '--fast'], buildArguments), {
            outcome: 'Refused',
            problem: `build doesn't take the flag "--fast". ${buildUsage}`,
        });
    });

    Test.case('says what each flag needs and is not given with on its row, and each group after the rows', function() {
        Assert.equal(
            commandArgumentsHelp(buildArguments),
            [
                buildUsage,
                '',
                '  --analyze       analyze the output',
                '  --expand        show every file (needs --analyze)',
                '  --meta          its meta information (needs --analyze and --out)',
                '  --out <path>    where it is written (dist when left out)',
            ].join('\n'),
        );
        Assert.equal(
            commandArgumentsHelp(importArguments),
            [
                importUsage,
                '',
                '  --env <name>     the variable holding the secrets (not with --file)',
                '  --file <path>    the file holding the secrets (not with --env)',
                '  --dry-run        say what would be imported',
                '',
                'Needs --env or --file.',
            ].join('\n'),
        );
    });

    Test.case('refuses a relation no person could satisfy or that names what the command does not take', function() {
        const analyze = { name: 'analyze', help: 'analyze it', takes: 'Nothing' } as const;
        const related = function(
            flag: CommandArgumentFlagDeclarationInterface,
            needsOneOf?: readonly (readonly string[])[],
        ): string {
            return declarationProblem({ subject: 'build', flags: [analyze, flag], needsOneOf });
        };
        Assert.equal(
            related({ name: 'expand', help: 'every file', takes: 'Nothing', needs: ['analyse'] }),
            'build declares --expand needing "analyse", a flag it doesn\'t take',
        );
        Assert.equal(
            related({ name: 'expand', help: 'every file', takes: 'Nothing', excludes: ['expand'] }),
            'build declares --expand excluding itself',
        );
        Assert.equal(
            related({ name: 'expand', help: 'every file', takes: 'Nothing', needs: ['analyze', 'analyze'] }),
            'build declares --expand needing --analyze twice',
        );
        Assert.equal(
            related({
                name: 'expand',
                help: 'every file',
                takes: 'Nothing',
                needs: ['analyze'],
                excludes: ['analyze'],
            }),
            'build declares --expand needing --analyze and excluding it, so it could never be given',
        );
        Assert.equal(
            declarationProblem({
                subject: 'build',
                flags: [
                    { ...analyze, excludes: ['expand'] },
                    { name: 'expand', help: 'every file', takes: 'Nothing', excludes: ['analyze'] },
                ],
            }),
            'build declares --expand and --analyze excluding each other twice',
        );
        Assert.equal(
            related({ name: 'out', help: 'where', takes: 'Text', required: true, excludes: ['analyze'] }),
            'build declares --out excluding --analyze, and one of them is required, so the other could never be given',
        );
        Assert.equal(
            related({ name: 'expand', help: 'every file', takes: 'Nothing' }, [['expand']]),
            'build declares needsOneOf ["expand"], and a group holds two flags or more',
        );
        Assert.equal(
            related({ name: 'expand', help: 'every file', takes: 'Nothing' }, [['expand', 'meta']]),
            'build declares needsOneOf ["expand","meta"], naming "meta", a flag it doesn\'t take',
        );
        Assert.equal(
            related({ name: 'expand', help: 'every file', takes: 'Nothing' }, [['expand', 'expand']]),
            'build declares needsOneOf ["expand","expand"], naming --expand twice',
        );
        Assert.equal(
            related({ name: 'out', help: 'where', takes: 'Text', required: true }, [['analyze', 'out']]),
            'build declares needsOneOf ["analyze","out"], naming --out, which is required, so the group always holds',
        );
    });
});

// A command whose relations say why, with a flag needing either of two and switches of which at most one may be given.
const heardArguments = declareCommandArguments({
    subject: 'heard',
    flags: [
        {
            name: 'all',
            help: 'hear every chat',
            takes: 'Nothing',
            excludes: ['chat'],
            excludesBecause: '--all hears every chat',
        },
        { name: 'chat', help: 'the chat heard', takes: 'Text', valueName: 'name' },
        {
            name: 'thread',
            help: 'the thread heard',
            takes: 'Text',
            needs: ['chat'],
            needsBecause: 'a thread lives in one chat',
        },
        {
            name: 'ids-from',
            help: 'read the ids from a file',
            takes: 'Text',
            valueName: 'path',
            needsOneOf: ['before', 'after'],
            needsOneOfBecause: 'the ids are cut to a window',
        },
        { name: 'before', help: 'only before a time', takes: 'Text', valueName: 'time' },
        { name: 'after', help: 'only after a time', takes: 'Text', valueName: 'time' },
        { name: 'open', help: 'only the open ones', takes: 'Nothing' },
        { name: 'settled', help: 'only the settled ones', takes: 'Nothing' },
        { name: 'every', help: 'every one', takes: 'Nothing' },
    ],
    atMostOneOf: [['open', 'settled', 'every']],
});
const heardUsage =
    'Usage: heard [--all] [--chat <name>] [--thread <text>] [--ids-from <path>] [--before <time>] [--after <time>] ' +
    '[--open] [--settled] [--every]';

// A command that takes exactly one of three flags, its two groups naming them in different orders.
const sourceArguments = declareCommandArguments({
    subject: 'source',
    flags: [
        { name: 'url', help: 'read from a link', takes: 'Text' },
        { name: 'path', help: 'read from a file', takes: 'Text' },
        { name: 'stdin', help: 'read what is piped in', takes: 'Nothing' },
        { name: 'from', help: 'start here', takes: 'Text', needsOneOf: ['url', 'path'] },
    ],
    needsOneOf: [['url', 'path', 'stdin']],
    atMostOneOf: [['stdin', 'url', 'path']],
});
const sourceUsage = 'Usage: source [--url <text>] [--path <text>] [--stdin] [--from <text>]';

Test.group('readCommandArguments relations that say why, need one of, or take at most one', function() {
    Test.case('reads flags whose relations hold', function() {
        Assert.same(readCommandArguments(['--chat', 'family', '--thread', 'trip'], heardArguments).outcome, 'Read');
        Assert.same(readCommandArguments(['--ids-from', 'ids.txt', '--after', 'noon'], heardArguments).outcome, 'Read');
        Assert.same(
            readCommandArguments(['--ids-from', 'ids.txt', '--before', 'noon', '--after', 'dawn'], heardArguments)
                .outcome,
            'Read',
        );
        Assert.same(readCommandArguments(['--all', '--settled'], heardArguments).outcome, 'Read');
        Assert.same(readCommandArguments([], heardArguments).outcome, 'Read');
        Assert.same(readCommandArguments(['--stdin'], sourceArguments).outcome, 'Read');
    });

    Test.case('ends the refusal of a flag needing another with why it needs it', function() {
        Assert.equal(readCommandArguments(['--thread', 'trip'], heardArguments), {
            outcome: 'Refused',
            problem: `--thread needs --chat beside it, since a thread lives in one chat. ${heardUsage}`,
        });
    });

    Test.case(
        'ends the refusal of flags that exclude each other with why, in whichever order they were given',
        function() {
            const refused = {
                outcome: 'Refused' as const,
                problem: `--all and --chat can't be given together, since --all hears every chat. ${heardUsage}`,
            };
            Assert.equal(readCommandArguments(['--all', '--chat', 'family'], heardArguments), refused);
            Assert.equal(readCommandArguments(['--chat', 'family', '--all'], heardArguments), refused);
        },
    );

    Test.case(
        'refuses a flag given without any of the flags it needs one of, saying why where it declares why',
        function() {
            Assert.equal(readCommandArguments(['--ids-from', 'ids.txt'], heardArguments), {
                outcome: 'Refused',
                problem: `--ids-from needs --before or --after beside it, since the ids are cut to a window. ${heardUsage}`,
            });
            Assert.equal(readCommandArguments(['--stdin', '--from', 'a'], sourceArguments), {
                outcome: 'Refused',
                problem: `--from needs --url or --path beside it. ${sourceUsage}`,
            });
        },
    );

    Test.case('refuses more than one of a group of at most one, naming each one given', function() {
        Assert.equal(readCommandArguments(['--settled', '--open'], heardArguments), {
            outcome: 'Refused',
            problem: `--open and --settled can't be given together. ${heardUsage}`,
        });
        Assert.equal(readCommandArguments(['--every', '--open', '--settled'], heardArguments), {
            outcome: 'Refused',
            problem: `--open, --settled and --every can't be given together. ${heardUsage}`,
        });
    });

    Test.case('takes exactly one of a group both needed one of and taken at most one of', function() {
        Assert.equal(readCommandArguments(['--url', 'a', '--path', 'b'], sourceArguments), {
            outcome: 'Refused',
            problem: `--url and --path can't be given together. ${sourceUsage}`,
        });
        Assert.equal(readCommandArguments([], sourceArguments), {
            outcome: 'Refused',
            problem: `source needs --url, --path or --stdin. ${sourceUsage}`,
        });
    });

    Test.case(
        'says on its row what a flag needs one of, and each group of at most one once after the rows',
        function() {
            Assert.equal(
                commandArgumentsHelp(heardArguments),
                [
                    heardUsage,
                    '',
                    '  --all                hear every chat (not with --chat)',
                    '  --chat <name>        the chat heard (not with --all)',
                    '  --thread <text>      the thread heard (needs --chat)',
                    '  --ids-from <path>    read the ids from a file (needs --before or --after)',
                    '  --before <time>      only before a time',
                    '  --after <time>       only after a time',
                    '  --open               only the open ones',
                    '  --settled            only the settled ones',
                    '  --every              every one',
                    '',
                    'At most one of --open, --settled or --every.',
                ].join('\n'),
            );
        },
    );

    Test.case('says a group both needed one of and taken at most one of as exactly one, in a single line', function() {
        Assert.equal(
            commandArgumentsHelp(sourceArguments),
            [
                sourceUsage,
                '',
                '  --url <text>     read from a link',
                '  --path <text>    read from a file',
                '  --stdin          read what is piped in',
                '  --from <text>    start here (needs --url or --path)',
                '',
                'Needs exactly one of --url, --path or --stdin.',
            ].join('\n'),
        );
    });

    Test.case('refuses a reason for a relation the flag does not declare, and an empty reason', function() {
        const declared = function(flag: CommandArgumentFlagDeclarationInterface): string {
            return declarationProblem({
                subject: 'heard',
                flags: [{ name: 'chat', help: 'the chat', takes: 'Text' }, flag],
            });
        };
        const all = { name: 'all', help: 'every chat', takes: 'Nothing' } as const;
        Assert.equal(
            declared({ ...all, needsBecause: 'it matters' }),
            'heard declares --all a reason it needs flags beside it, and it needs none',
        );
        Assert.equal(
            declared({ ...all, needs: [], needsBecause: 'it matters' }),
            'heard declares --all a reason it needs flags beside it, and it needs none',
        );
        Assert.equal(
            declared({ ...all, needsOneOfBecause: 'it matters' }),
            'heard declares --all a reason it needs one of several flags beside it, and it names none',
        );
        Assert.equal(
            declared({ ...all, excludesBecause: 'it matters' }),
            "heard declares --all a reason it can't be given with flags, and it excludes none",
        );
        Assert.equal(
            declared({ ...all, needs: ['chat'], needsBecause: '' }),
            'heard declares --all an empty reason it needs flags beside it',
        );
        Assert.equal(
            declared({ ...all, excludes: ['chat'], excludesBecause: '' }),
            "heard declares --all an empty reason it can't be given with flags",
        );
    });

    Test.case(
        'refuses flags a flag needs one of that are too few, unknown, itself, repeated or always given',
        function() {
            const flags = [
                { name: 'before', help: 'before', takes: 'Text' },
                { name: 'after', help: 'after', takes: 'Text' },
            ] as const;
            const declared = function(flag: CommandArgumentFlagDeclarationInterface): string {
                return declarationProblem({ subject: 'heard', flags: [...flags, flag] });
            };
            const idsFrom = { name: 'ids-from', help: 'the ids', takes: 'Text' } as const;
            Assert.equal(
                declared({ ...idsFrom, needsOneOf: ['before'] }),
                'heard declares --ids-from needing one of ["before"], and a group holds two flags or more',
            );
            Assert.equal(
                declared({ ...idsFrom, needsOneOf: ['before', 'since'] }),
                'heard declares --ids-from needing one of "since", a flag it doesn\'t take',
            );
            Assert.equal(
                declared({ ...idsFrom, needsOneOf: ['before', 'ids-from'] }),
                'heard declares --ids-from needing one of itself',
            );
            Assert.equal(
                declared({ ...idsFrom, needsOneOf: ['before', 'before'] }),
                'heard declares --ids-from needing one of --before twice',
            );
            Assert.equal(
                declared({ ...idsFrom, needs: ['after'], needsOneOf: ['before', 'after'] }),
                'heard declares --ids-from needing one of ["before","after"] and needing --after, so the group always holds',
            );
            Assert.equal(
                declared({ ...idsFrom, needsOneOf: ['before', 'after'], excludes: ['after'] }),
                'heard declares --ids-from needing one of --after and excluding it, so --after could never be the one beside it',
            );
        },
    );

    Test.case(
        'refuses a group of at most one that is too small, unknown, repeated, required or said twice',
        function() {
            const flags = [
                { name: 'open', help: 'open', takes: 'Nothing' },
                { name: 'settled', help: 'settled', takes: 'Nothing' },
                { name: 'every', help: 'every', takes: 'Nothing' },
            ] as const;
            const grouped = function(
                atMostOneOf: readonly (readonly string[])[],
                extraFlags: readonly CommandArgumentFlagDeclarationInterface[] = [],
            ): string {
                return declarationProblem({ subject: 'wagers', flags: [...flags, ...extraFlags], atMostOneOf });
            };
            Assert.equal(
                grouped([['open']]),
                'wagers declares atMostOneOf ["open"], and a group holds two flags or more',
            );
            Assert.equal(
                grouped([['open', 'closed']]),
                'wagers declares atMostOneOf ["open","closed"], naming "closed", a flag it doesn\'t take',
            );
            Assert.equal(
                grouped([['open', 'open']]),
                'wagers declares atMostOneOf ["open","open"], naming --open twice',
            );
            Assert.equal(
                grouped([['open', 'status']], [{ name: 'status', help: 'status', takes: 'Text', required: true }]),
                'wagers declares atMostOneOf ["open","status"], naming --status, which is required, so the others could never be given',
            );
            Assert.equal(
                grouped([['open', 'all']], [{ name: 'all', help: 'all', takes: 'Nothing', excludes: ['open'] }]),
                'wagers declares atMostOneOf ["open","all"], holding --open and --all, which already exclude each other',
            );
            Assert.equal(
                grouped([
                    ['open', 'settled'],
                    ['settled', 'every', 'open'],
                ]),
                'wagers declares atMostOneOf ["settled","every","open"], holding --settled and --open, which already exclude each other',
            );
        },
    );

    Test.case('refuses a flag that needs another in its own group of at most one', function() {
        const flags = [
            { name: 'open', help: 'open', takes: 'Nothing' },
            { name: 'settled', help: 'settled', takes: 'Nothing' },
        ] as const;
        Assert.equal(
            declarationProblem({
                subject: 'wagers',
                flags: [...flags, { name: 'mine', help: 'mine', takes: 'Nothing', needs: ['open'] }],
                atMostOneOf: [['open', 'mine']],
            }),
            'wagers declares --mine needing --open, and atMostOneOf ["open","mine"] holds both, so it could never be given',
        );
        Assert.equal(
            declarationProblem({
                subject: 'wagers',
                flags: [...flags, { name: 'mine', help: 'mine', takes: 'Nothing', needsOneOf: ['open', 'settled'] }],
                atMostOneOf: [['mine', 'open']],
            }),
            'wagers declares --mine needing one of --open, and atMostOneOf ["mine","open"] holds both, so --open could never be the one beside it',
        );
    });
});

// A command whose groups each say why they hold.
const positionArguments = declareCommandArguments({
    subject: 'position set',
    flags: [
        { name: 'liquid', help: 'readily sold', takes: 'Nothing' },
        { name: 'semi', help: 'sold in time', takes: 'Nothing' },
        { name: 'illiquid', help: 'hard to sell', takes: 'Nothing' },
        { name: 'account', help: 'the account it is in', takes: 'Text' },
        { name: 'symbol', help: 'the symbol it holds', takes: 'Text' },
    ],
    needsOneOf: [{ flags: ['account', 'symbol'], because: 'a position is found by its account or its symbol' }],
    atMostOneOf: [{ flags: ['liquid', 'semi', 'illiquid'], because: 'each picks one liquidity' }],
});
const positionUsage = 'Usage: position set [--liquid] [--semi] [--illiquid] [--account <text>] [--symbol <text>]';

Test.group('readCommandArguments groups that say why', function() {
    Test.case('reads flags whose groups hold', function() {
        Assert.same(readCommandArguments(['--symbol', 'VTI', '--semi'], positionArguments).outcome, 'Read');
    });

    Test.case('ends the refusal of more than one of a group of at most one with why the group holds', function() {
        Assert.equal(readCommandArguments(['--symbol', 'VTI', '--illiquid', '--liquid'], positionArguments), {
            outcome: 'Refused',
            problem: `--liquid and --illiquid can't be given together, since each picks one liquidity. ${positionUsage}`,
        });
    });

    Test.case('ends the refusal of a group given none of with why the group holds', function() {
        Assert.equal(readCommandArguments(['--semi'], positionArguments), {
            outcome: 'Refused',
            problem: `position set needs --account or --symbol, since a position is found by its account or its symbol. ${positionUsage}`,
        });
    });

    Test.case(
        'says each group in the help by its names alone, since the reason is said where it is needed',
        function() {
            Assert.equal(
                commandArgumentsHelp(positionArguments),
                [
                    positionUsage,
                    '',
                    '  --liquid            readily sold',
                    '  --semi              sold in time',
                    '  --illiquid          hard to sell',
                    '  --account <text>    the account it is in',
                    '  --symbol <text>     the symbol it holds',
                    '',
                    'Needs --account or --symbol.',
                    'At most one of --liquid, --semi or --illiquid.',
                ].join('\n'),
            );
        },
    );

    Test.case('says exactly one where a group with a reason and a bare group hold the same names', function() {
        const sourceWithReason = declareCommandArguments({
            subject: 'source',
            flags: [
                { name: 'url', help: 'read from a link', takes: 'Text' },
                { name: 'path', help: 'read from a file', takes: 'Text' },
            ],
            needsOneOf: [['url', 'path']],
            atMostOneOf: [{ flags: ['path', 'url'], because: 'a source is read from one place' }],
        });
        Assert.equal(
            commandArgumentsHelp(sourceWithReason).split('\n').at(-1),
            'Needs exactly one of --url or --path.',
        );
        Assert.equal(readCommandArguments(['--url', 'a', '--path', 'b'], sourceWithReason), {
            outcome: 'Refused',
            problem:
                "--path and --url can't be given together, since a source is read from one place. Usage: source [--url <text>] [--path <text>]",
        });
    });

    Test.case('refuses a group with a reason as it would a bare one, and one whose reason is empty', function() {
        const flags = [
            { name: 'liquid', help: 'readily sold', takes: 'Nothing' },
            { name: 'semi', help: 'sold in time', takes: 'Nothing' },
        ] as const;
        Assert.equal(
            declarationProblem({ subject: 'position', flags, atMostOneOf: [{ flags: ['liquid'], because: 'one' }] }),
            'position declares atMostOneOf ["liquid"], and a group holds two flags or more',
        );
        Assert.equal(
            declarationProblem({
                subject: 'position',
                flags,
                needsOneOf: [{ flags: ['liquid', 'fluid'], because: 'one' }],
            }),
            'position declares needsOneOf ["liquid","fluid"], naming "fluid", a flag it doesn\'t take',
        );
        Assert.equal(
            declarationProblem({
                subject: 'position',
                flags,
                atMostOneOf: [{ flags: ['liquid', 'semi'], because: '' }],
            }),
            'position declares atMostOneOf ["liquid","semi"], and an empty reason the group holds',
        );
        Assert.equal(
            declarationProblem({
                subject: 'position',
                flags,
                needsOneOf: [{ flags: ['liquid', 'semi'], because: '' }],
            }),
            'position declares needsOneOf ["liquid","semi"], and an empty reason the group holds',
        );
    });
});
