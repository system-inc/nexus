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

describe('stringFlag', function() {
    it('reads a flag given a value', function() {
        expect(stringFlag(commandArgumentFlags(['--name=ahra']), 'name', 'fallback')).toBe('ahra');
        expect(stringFlag(commandArgumentFlags(['--name', 'ahra']), 'name', 'fallback')).toBe('ahra');
    });

    it('falls back when the flag is missing', function() {
        expect(stringFlag(commandArgumentFlags([]), 'name', 'fallback')).toBe('fallback');
        expect(stringFlag(commandArgumentFlags([]), 'name')).toBeUndefined();
    });

    it('falls back when the flag is given empty, since an empty flag is no flag', function() {
        expect(stringFlag(commandArgumentFlags(['--name=']), 'name', 'fallback')).toBe('fallback');
        expect(stringFlag(commandArgumentFlags(['--name=']), 'name')).toBeUndefined();
    });

    it('agrees with requiredStringFlag, which refuses an empty flag', function() {
        expect(function() {
            requiredStringFlag(commandArgumentFlags(['--name=']), 'name');
        }).toThrow('Missing required --name <value>');
    });
});

describe('optionalStringFlag', function() {
    it('reads a flag given a value, in either form', function() {
        expect(optionalStringFlag(commandArgumentFlags(['--cpc', '2.50']), 'cpc')).toBe('2.50');
        expect(optionalStringFlag(commandArgumentFlags(['--cpc=2.50']), 'cpc')).toBe('2.50');
    });

    it('returns undefined when the flag is left out', function() {
        expect(optionalStringFlag(commandArgumentFlags(['--status', 'ENABLED']), 'cpc')).toBeUndefined();
    });

    it('refuses a bare flag rather than reading it as true or as absent', function() {
        expect(function() {
            optionalStringFlag(commandArgumentFlags(['--cpc']), 'cpc');
        }).toThrow('--cpc was given without a value, pass --cpc <value>');
        expect(function() {
            optionalStringFlag(commandArgumentFlags(['--cpc', '--status', 'ENABLED']), 'cpc');
        }).toThrow('--cpc was given without a value, pass --cpc <value>');
    });

    it('refuses an empty flag the same way', function() {
        expect(function() {
            optionalStringFlag(commandArgumentFlags(['--cpc=']), 'cpc');
        }).toThrow('--cpc was given without a value, pass --cpc <value>');
    });

    it('reads a flag named like an object prototype member as left out', function() {
        expect(optionalStringFlag(commandArgumentFlags([]), 'constructor')).toBeUndefined();
    });
});

describe('commandArgumentChoice', function() {
    const qualities = ['Low', 'Medium', 'High'] as const;

    it('returns the valid value as listed, matching without regard to case', function() {
        expect(commandArgumentChoice('--quality', 'Medium', qualities, 'High')).toBe('Medium');
        expect(commandArgumentChoice('--quality', 'low', qualities, 'High')).toBe('Low');
    });

    it('takes the fallback when the value is absent or empty, and undefined when there is none', function() {
        expect(commandArgumentChoice('--quality', undefined, qualities, 'High')).toBe('High');
        expect(commandArgumentChoice('--quality', '', qualities, 'High')).toBe('High');
        expect(commandArgumentChoice('--quality', undefined, qualities)).toBeUndefined();
    });

    it('exits naming the valid values when the value is not one of them', function() {
        const exit = jest.spyOn(process, 'exit').mockImplementation(function(code) {
            throw new Error(`exit ${String(code)}`);
        });
        const error = jest.spyOn(console, 'error').mockReturnValue(undefined);
        expect(function() {
            commandArgumentChoice('--quality', 'Ultra', qualities, 'High');
        }).toThrow('exit 1');
        expect(error).toHaveBeenCalledWith('Unknown --quality Ultra. Valid values: Low, Medium, High');
        exit.mockRestore();
        error.mockRestore();
    });
});

describe('unknownCommandArgumentFlag', function() {
    const knownFlags = ['--json', '--task'];

    it('answers null when every flag is known, a word that is no flag passed over', function() {
        expect(unknownCommandArgumentFlag(['proof', '--task', 'b8hgwg6', '--json'], knownFlags)).toBeNull();
        expect(unknownCommandArgumentFlag([], knownFlags)).toBeNull();
    });

    it('matches a --flag=value by its flag', function() {
        expect(unknownCommandArgumentFlag(['--task=b8hgwg6'], knownFlags)).toBeNull();
        expect(unknownCommandArgumentFlag(['--stat=Queued'], knownFlags)).toBe('--stat');
    });

    it('answers the first unknown flag, whether first or later', function() {
        expect(unknownCommandArgumentFlag(['--stat', 'Queued', '--json'], knownFlags)).toBe('--stat');
        expect(unknownCommandArgumentFlag(['--json', '--task', 'x', '--folow', '--quite'], knownFlags)).toBe('--folow');
    });

    it('reads nothing after a bare --, which is body', function() {
        expect(unknownCommandArgumentFlag(['--json', '--', 'go', 'test', '--count=1'], knownFlags)).toBeNull();
        expect(unknownCommandArgumentFlag(['--stat', '--', '--json'], knownFlags)).toBe('--stat');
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

describe('readCommandArguments', function() {
    it('reads each declared flag as its kind, in either form', function() {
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
        expect(read.flags).toEqual({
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
        expect(read.positionals).toEqual({ account: 'kirk', words: [] });
        expect(read.passThrough).toEqual([]);
    });

    it('reads a flag left out as false, empty or undefined by its kind', function() {
        const read = postRead(['kirk']);
        expect(read.flags['dry-run']).toBe(false);
        expect(read.flags.tag).toEqual([]);
        expect(read.flags.note).toBeUndefined();
    });

    it('types the read from the declarations, and gives flags only to a run that read', function() {
        const read = readCommandArguments(['kirk', '--limit', '5'], postArguments);
        // @ts-expect-error a run's flags are reached only once its outcome says it read
        expect(read.flags).toBeDefined();
        if(read.outcome === 'Refused') throw new Error(read.problem);
        expect<number | undefined>(read.flags.limit).toBe(5);
        // @ts-expect-error a flag the declarations don't name isn't on the read
        expect(read.flags.typo).toBeUndefined();
    });

    it('answers a refusal with its problem alone, never with flags beside it', function() {
        const read = readCommandArguments(['kirk', '--fast', '--note', 'kept'], postArguments);
        expect(read.outcome).toBe('Refused');
        expect(Object.keys(read)).toEqual(['outcome', 'problem']);
    });

    it('refuses a flag it does not declare, naming the closest one and every flag it takes', function() {
        expect(postProblem(['kirk', '--dryrun'])).toBe(
            `post doesn't take the flag "--dryrun". Did you mean --dry-run? ${postUsage}`,
        );
        expect(postProblem(['kirk', '--fast'])).toBe(`post doesn't take the flag "--fast". ${postUsage}`);
    });

    it('quotes an unknown flag by its name, never by the value given with it', function() {
        expect(postProblem(['kirk', '--tokn=sk_live_1234'])).toBe(`post doesn't take the flag "--tokn". ${postUsage}`);
    });

    it('refuses a bare -- when nothing is handed on', function() {
        expect(postProblem(['kirk', '--', 'more'])).toBe(
            `post doesn't take "--", since it hands nothing on to another command. ${postUsage}`,
        );
    });

    it('refuses an argument with a dash where no positional takes one, naming a flag it may mean', function() {
        expect(postProblem(['-dry-run'])).toBe(
            `post doesn't take the argument "-dry-run". Did you mean --dry-run? ${postUsage}`,
        );
    });

    it('refuses a flag given twice, and a repeatable one given the same value twice', function() {
        expect(postProblem(['kirk', '--note', 'a', '--note', 'b'])).toBe(`--note was given twice. ${postUsage}`);
        expect(postProblem(['kirk', '--dry-run', '--dry-run'])).toBe(`--dry-run was given twice. ${postUsage}`);
        expect(postProblem(['kirk', '--tag', 'a', '--tag=a'])).toBe(`--tag "a" was given twice. ${postUsage}`);
    });

    it('refuses a switch given a value', function() {
        expect(postProblem(['kirk', '--dry-run=yes'])).toBe(
            `--dry-run takes no value, and was given "yes". ${postUsage}`,
        );
    });

    it('names the first problem in argument order', function() {
        expect(postProblem(['kirk', '--limit', 'many', '--fast'])).toBe(
            `--limit takes a whole number, and was given "many". ${postUsage}`,
        );
    });
});

describe('readCommandArguments values', function() {
    it('refuses a value flag given none, or an empty one', function() {
        expect(postProblem(['kirk', '--note'])).toBe(`--note needs a value. ${postUsage}`);
        expect(postProblem(['kirk', '--note', ''])).toBe(`--note was given an empty value. ${postUsage}`);
        expect(postProblem(['kirk', '--note='])).toBe(`--note was given an empty value. ${postUsage}`);
    });

    it('reads an empty value where the flag allows one, so it can clear what it names', function() {
        expect(postRead(['kirk', '--title', '']).flags.title).toBe('');
        expect(postRead(['kirk', '--title=']).flags.title).toBe('');
    });

    it('never takes a flag as the value before it, so a forgotten value cannot swallow a switch', function() {
        expect(postProblem(['kirk', '--note', '--dry-run'])).toBe(
            `--note needs a value, and the next argument is the flag "--dry-run"; ` +
                `a value spelled like a flag is given as --note=<value>. ${postUsage}`,
        );
        expect(postProblem(['kirk', '--reason', '--dry-run'])).toBe(
            `--reason needs a value, and the next argument is the flag "--dry-run"; ` +
                `a value spelled like a flag is given as --reason=<value>. ${postUsage}`,
        );
        expect(postProblem(['kirk', '--note', '--drty-run'])).toBe(
            `--note needs a value, and the next argument is the flag "--drty-run"; ` +
                `a value spelled like a flag is given as --note=<value>. ${postUsage}`,
        );
        expect(postProblem(['kirk', '--note', '--tag=sk_live_1234'])).toBe(
            `--note needs a value, and the next argument is the flag "--tag"; ` +
                `a value spelled like a flag is given as --note=<value>. ${postUsage}`,
        );
        expect(postRead(['kirk', '--note=--dry-run']).flags).toMatchObject({ note: '--dry-run', 'dry-run': false });
    });

    it('takes a value starting with a dash in the = form, or after a flag whose value is free text', function() {
        expect(postProblem(['kirk', '--note', '-11'])).toBe(
            `--note needs a value, and the next argument "-11" starts with a dash; give it as --note=-11. ${postUsage}`,
        );
        expect(postRead(['kirk', '--note=-11']).flags.note).toBe('-11');
        expect(postRead(['kirk', '--reason', '-11 re-cut on main']).flags.reason).toBe('-11 re-cut on main');
    });

    it('takes a negative number after a flag that takes a number', function() {
        expect(postRead(['kirk', '--limit', '-2', '--ratio', '-0.25']).flags).toMatchObject({
            limit: -2,
            ratio: -0.25,
        });
    });

    it('refuses a value that is not its kind, naming the kind, and never falls back', function() {
        expect(postProblem(['kirk', '--limit', '2.5'])).toBe(
            `--limit takes a whole number, and was given "2.5". ${postUsage}`,
        );
        expect(postProblem(['kirk', '--ratio', '1e3'])).toBe(
            `--ratio takes a number, and was given "1e3". ${postUsage}`,
        );
        expect(postProblem(['kirk', '--ratio', 'half'])).toBe(
            `--ratio takes a number, and was given "half". ${postUsage}`,
        );
        expect(postProblem(['kirk', '--quality', 'Ultra'])).toBe(
            `--quality takes one of Low, Medium, High, and was given "Ultra". ${postUsage}`,
        );
    });

    it('reads a flag whose value is optional alone, or given its value in the = form', function() {
        expect(postRead(['kirk', '--out']).flags.out).toBe(true);
        expect(postRead(['kirk', '--out=post.json']).flags.out).toBe('post.json');
        expect(postRead(['kirk', '--out', '--dry-run']).flags).toMatchObject({ out: true, 'dry-run': true });
    });

    it('never takes the word after a flag whose value is optional, so that word reads as what it is', function() {
        const read = postRead(['kirk', '--out', 'hello']);
        expect(read.flags.out).toBe(true);
        expect(read.positionals.words).toEqual(['hello']);
    });
});

describe('readCommandArguments positionals', function() {
    it('reads named positionals, a variadic last one taking the rest', function() {
        expect(postRead(['kirk', 'hello', '-5', 'degrees']).positionals).toEqual({
            account: 'kirk',
            words: ['hello', '-5', 'degrees'],
        });
    });

    it('takes positionals among the flags', function() {
        expect(postRead(['--dry-run', 'kirk', '--note', 'n', 'hi']).positionals).toEqual({
            account: 'kirk',
            words: ['hi'],
        });
    });

    it('refuses a required positional left out', function() {
        expect(postProblem(['--dry-run'])).toBe(`post needs <account>. ${postUsage}`);
    });

    it('refuses an empty positional, and one with a dash where it takes none', function() {
        expect(postProblem([''])).toBe(`post was given an empty argument. ${postUsage}`);
        expect(postProblem(['-kirk'])).toBe(`post doesn't take the argument "-kirk". ${postUsage}`);
    });

    it('reads a flag-shaped argument as a flag even where a positional takes text with a dash', function() {
        expect(postProblem(['kirk', 'hello', '--world'])).toBe(`post doesn't take the flag "--world". ${postUsage}`);
    });

    it('refuses positionals past the most it takes, and short of the fewest', function() {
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
        expect(readCommandArguments(['a'], copyArguments)).toEqual({
            outcome: 'Read',
            flags: {},
            positionals: { from: 'a', to: undefined },
            passThrough: [],
        });
        expect(readCommandArguments(['a', 'b', 'c'], copyArguments)).toEqual({
            outcome: 'Refused',
            problem: 'copy doesn\'t take the argument "c". Usage: copy <from> [<to>]',
        });
        expect(readCommandArguments(['a'], filesArguments)).toEqual({
            outcome: 'Refused',
            problem: 'send needs at least 2 <file>. Usage: send <file>...',
        });
        expect(readCommandArguments(['a', 'b', 'c', 'd'], filesArguments)).toEqual({
            outcome: 'Refused',
            problem: 'send doesn\'t take the argument "d". Usage: send <file>...',
        });
    });
});

describe('readCommandArguments required flags and pass-through', function() {
    const jobArguments = declareCommandArguments({
        subject: 'job',
        flags: [{ name: 'box', help: 'the box it runs on', takes: 'Text', required: true }],
        passThrough: { name: 'command', help: 'the command the box runs', required: true },
    });

    it('hands everything after -- on, unread, as its own list', function() {
        const read = readCommandArguments(['--box', 'Sun1', '--', 'df', '-h', '--box', 'x', '--'], jobArguments);
        expect(read).toEqual({
            outcome: 'Read',
            flags: { box: 'Sun1' },
            positionals: {},
            passThrough: ['df', '-h', '--box', 'x', '--'],
        });
    });

    it('refuses a required flag or a required pass-through left out', function() {
        expect(readCommandArguments(['--', 'df'], jobArguments)).toEqual({
            outcome: 'Refused',
            problem: 'job needs --box <text>. Usage: job --box <text> -- <command>...',
        });
        expect(readCommandArguments(['--box', 'Sun1', '--'], jobArguments)).toEqual({
            outcome: 'Refused',
            problem: 'job needs <command>, given after --. Usage: job --box <text> -- <command>...',
        });
    });
});

describe('readCommandArguments secrets', function() {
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

    it('never quotes a secret value in a refusal', function() {
        expect(readCommandArguments(['k', 'v', '--pin', 'sk_123'], setArguments)).toEqual({
            outcome: 'Refused',
            problem: `--pin takes a whole number. ${setUsage}`,
        });
        expect(readCommandArguments(['k', 'v', '--token', 'sk_1', '--token', 'sk_1'], setArguments)).toEqual({
            outcome: 'Refused',
            problem: `--token was given the same value twice. ${setUsage}`,
        });
        expect(readCommandArguments(['k', 'v', '--pin', '-sk_1'], setArguments)).toEqual({
            outcome: 'Refused',
            problem: `--pin needs a value, and the next argument starts with a dash; give it as --pin=<value>. ${setUsage}`,
        });
    });

    it('names an argument it refuses by its place, where the command keeps a secret', function() {
        expect(readCommandArguments(['KEY', 'sk_live_1234', 'extra'], setArguments)).toEqual({
            outcome: 'Refused',
            problem: `set doesn't take its 3rd argument. ${setUsage}`,
        });
        expect(readCommandArguments(['KEY', '--sk_live_1234'], setArguments)).toEqual({
            outcome: 'Refused',
            problem: `set doesn't take its 2nd argument, a flag it doesn't declare. ${setUsage}`,
        });
    });

    it('quotes nothing typed, where the command keeps a secret, even for a flag that is not secret', function() {
        const noteArguments = declareCommandArguments({
            subject: 'note',
            flags: [
                { name: 'limit', help: 'at most', takes: 'Integer' },
                { name: 'dry-run', help: 'nothing kept', takes: 'Nothing' },
            ],
            positionals: [{ name: 'value', help: 'what it keeps', secret: true }],
        });
        const noteUsage = 'Usage: note <value> [--limit <integer>] [--dry-run]';
        expect(readCommandArguments(['v', '--limit', 'sk_1'], noteArguments)).toEqual({
            outcome: 'Refused',
            problem: `--limit takes a whole number. ${noteUsage}`,
        });
        expect(readCommandArguments(['v', '--dry-run=sk_1'], noteArguments)).toEqual({
            outcome: 'Refused',
            problem: `--dry-run takes no value, and was given one. ${noteUsage}`,
        });
        expect(readCommandArguments(['v', '--limit', '--sk_1'], noteArguments)).toEqual({
            outcome: 'Refused',
            problem: `--limit needs a value, and the next argument is a flag; a value spelled like a flag is given as --limit=<value>. ${noteUsage}`,
        });
    });

    it('keeps a secret whether a flag or a positional declares it', function() {
        const unlockArguments = declareCommandArguments({
            subject: 'unlock',
            flags: [{ name: 'pin', help: 'the pin it unlocks with', takes: 'Integer', secret: true }],
        });
        expect(readCommandArguments(['--pin', 'sk_1'], unlockArguments)).toEqual({
            outcome: 'Refused',
            problem: '--pin takes a whole number. Usage: unlock [--pin <integer>]',
        });
        expect(readCommandArguments(['sk_1'], unlockArguments)).toEqual({
            outcome: 'Refused',
            problem: "unlock doesn't take its 1st argument. Usage: unlock [--pin <integer>]",
        });
    });

    it('says a secret in the help by its name alone, since the help reads only the declaration', function() {
        expect(commandArgumentsHelp(setArguments)).toBe(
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

describe('declareCommandArguments', function() {
    it('refuses a declaration a person could not call', function() {
        expect(function() {
            declareCommandArguments({ subject: 'post', flags: [{ name: '', help: 'nothing', takes: 'Nothing' }] });
        }).toThrow('post declares a flag named "", and a flag\'s name is small letters and digits joined by dashes');
        expect(function() {
            declareCommandArguments({ subject: 'post', flags: [{ name: '--note', help: 'a note', takes: 'Text' }] });
        }).toThrow('post declares a flag named "--note"');
        expect(function() {
            declareCommandArguments({
                subject: 'post',
                flags: [
                    { name: 'note', help: 'a note', takes: 'Text' },
                    { name: 'note', help: 'a note again', takes: 'Nothing' },
                ],
            });
        }).toThrow('post declares --note twice');
        expect(function() {
            declareCommandArguments({
                subject: 'post',
                flags: [{ name: 'quality', help: 'how fine', takes: 'Choice', choices: [] }],
            });
        }).toThrow('post declares --quality a choice with no choices');
        expect(function() {
            declareCommandArguments({
                subject: 'post',
                flags: [{ name: 'dry-run', help: 'nothing posted', takes: 'Nothing', required: true }],
            });
        }).toThrow('post declares --dry-run a switch with required, which only a flag taking a value has');
        expect(function() {
            declareCommandArguments({
                subject: 'post',
                flags: [{ name: 'limit', help: 'at most', takes: 'Integer', emptyAllowed: true }],
            });
        }).toThrow('post declares --limit empty allowed, which only a flag taking text has');
    });

    it('refuses positionals that could not be told apart', function() {
        expect(function() {
            declareCommandArguments({
                subject: 'send',
                flags: [],
                positionals: [
                    { name: 'files', help: 'the files', variadic: true },
                    { name: 'to', help: 'who to' },
                ],
            });
        }).toThrow('send declares <files> variadic, and only its last positional may be');
        expect(function() {
            declareCommandArguments({
                subject: 'send',
                flags: [],
                positionals: [
                    { name: 'from', help: 'who from', optional: true },
                    { name: 'to', help: 'who to' },
                ],
            });
        }).toThrow('send declares <to> required after an optional positional');
    });
});

describe('commandArgumentsHelp', function() {
    it('says the usage and what each argument does, from the declarations', function() {
        expect(commandArgumentsUsage(postArguments)).toBe(postUsage.slice('Usage: post '.length));
        expect(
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
        ).toBe(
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

describe('readCommandArguments typed positionals', function() {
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

    it('reads each positional as its kind, a variadic one as a list of it', function() {
        const read = readCommandArguments(['79.99', '3', 'month', 'kept', '5', '-1'], priceArguments);
        if(read.outcome === 'Refused') throw new Error(read.problem);
        expect(read.positionals).toEqual({
            amount: 79.99,
            count: 3,
            interval: 'Month',
            note: 'kept',
            ratings: [5, -1],
        });
        expect<number>(read.positionals.amount).toBe(79.99);
        expect<'Month' | 'Year'>(read.positionals.interval).toBe('Month');
        expect<readonly number[]>(read.positionals.ratings).toEqual([5, -1]);
    });

    it('takes a negative number where a positional takes a number', function() {
        const read = readCommandArguments(['-2.5', '-4', 'Year', 'n'], priceArguments);
        expect(read).toMatchObject({ outcome: 'Read', positionals: { amount: -2.5, count: -4 } });
    });

    it('refuses a positional that is not its kind, naming the kind, and never falls back', function() {
        expect(readCommandArguments(['$120', '3', 'Month', 'n'], priceArguments)).toEqual({
            outcome: 'Refused',
            problem: `<amount> takes a number, and was given "$120". ${priceUsage}`,
        });
        expect(readCommandArguments(['12abc', '3', 'Month', 'n'], priceArguments)).toEqual({
            outcome: 'Refused',
            problem: `<amount> takes a number, and was given "12abc". ${priceUsage}`,
        });
        expect(readCommandArguments(['1', '2.5', 'Month', 'n'], priceArguments)).toEqual({
            outcome: 'Refused',
            problem: `<count> takes a whole number, and was given "2.5". ${priceUsage}`,
        });
        expect(readCommandArguments(['1', '2', 'Week', 'n'], priceArguments)).toEqual({
            outcome: 'Refused',
            problem: `<interval> takes one of Month, Year, and was given "Week". ${priceUsage}`,
        });
        expect(readCommandArguments(['1', '2', 'Year', 'n', 'five'], priceArguments)).toEqual({
            outcome: 'Refused',
            problem: `<ratings> takes a whole number, and was given "five". ${priceUsage}`,
        });
    });

    it('reads an empty positional where it allows one, and refuses one anywhere else', function() {
        expect(readCommandArguments(['1', '2', 'Year', ''], priceArguments)).toMatchObject({
            outcome: 'Read',
            positionals: { note: '' },
        });
        expect(readCommandArguments(['', '2', 'Year', 'n'], priceArguments)).toEqual({
            outcome: 'Refused',
            problem: `price was given an empty argument. ${priceUsage}`,
        });
    });

    it('refuses a positional declaration whose kind could not be read', function() {
        expect(function() {
            declareCommandArguments({
                subject: 'price',
                flags: [],
                positionals: [{ name: 'interval', help: 'how often', takes: 'Choice', choices: [] }],
            });
        }).toThrow('price declares <interval> a choice with no choices');
        expect(function() {
            declareCommandArguments({
                subject: 'price',
                flags: [],
                positionals: [{ name: 'amount', help: 'how much', takes: 'Number', emptyAllowed: true }],
            });
        }).toThrow('price declares <amount> empty allowed, which only a positional taking text has');
        expect(function() {
            declareCommandArguments({
                subject: 'price',
                flags: [],
                positionals: [{ name: 'note', help: 'a note', choices: ['A'] }],
            });
        }).toThrow('price declares <note> choices, which only a positional taking a choice has');
    });
});

describe('refuseCommandArguments', function() {
    it("refuses after the read in the reader's own words, ending with the usage line", function() {
        expect(refuseCommandArguments(postArguments, '--title needs --note beside it')).toEqual({
            outcome: 'Refused',
            problem: `--title needs --note beside it. ${postUsage}`,
        });
    });
});
