// Dependencies - Nexus
import {
    CommandLineInterface,
    type CommandLineInterfaceCommandInterface,
    type DeclaredCommandInterface,
    declaredCommand,
} from '@nexus/source/command-line/CommandLineInterface';

// A CLI with one command, run as though typed at a shell with the given arguments.
class TestCommandLineInterface extends CommandLineInterface {
    title = 'Test';
    commands: Record<string, CommandLineInterfaceCommandInterface>;

    constructor(command: CommandLineInterfaceCommandInterface) {
        super();
        this.commands = { check: command };
    }
}

// The exit listeners a run added, removed again so no footer prints when the test process exits. The
// command must have run, so a count of zero is a footer left out rather than a dispatch that never
// reached the command.
async function exitListenersAddedBy(
    command: CommandLineInterfaceCommandInterface & { run: jest.Mock },
    commandLineArguments: string[],
): Promise<number> {
    const listenersBefore = process.listeners('exit');
    const argumentsBefore = process.argv;
    const runsBefore = command.run.mock.calls.length;
    process.argv = ['node', 'test', ...commandLineArguments];
    try {
        await new TestCommandLineInterface(command).run();
    }
    finally {
        process.argv = argumentsBefore;
    }
    expect(command.run).toHaveBeenCalledTimes(runsBefore + 1);
    const added = process.listeners('exit').filter(function(listener) {
        return !listenersBefore.includes(listener);
    });
    for(const listener of added) {
        process.removeListener('exit', listener);
    }
    return added.length;
}

describe('CommandLineInterface exit footer', function() {
    it('arms the footer for a command that declares a glyph', async function() {
        const command = { description: 'check', successGlyph: '💎', run: jest.fn() };
        expect(await exitListenersAddedBy(command, ['check'])).toBe(1);
    });

    it('leaves the footer out when the run prints its own', async function() {
        const command = {
            description: 'check',
            successGlyph: '💎',
            run: jest.fn(),
            printsItsOwnFooter() {
                return true;
            },
        };
        expect(await exitListenersAddedBy(command, ['check'])).toBe(0);
    });
});

// What a command's run was handed, or null when the dispatcher printed help instead of running it.
async function runArgumentsOrHelp(commandLineArguments: string[]): Promise<string[] | null> {
    const run = jest.fn<undefined, [string[]]>();
    const argumentsBefore = process.argv;
    const log = jest.spyOn(console, 'log').mockReturnValue(undefined);
    process.argv = ['node', 'test', ...commandLineArguments];
    try {
        await new TestCommandLineInterface({ description: 'check', run }).run();
    }
    finally {
        process.argv = argumentsBefore;
        log.mockRestore();
    }
    const [handed] = run.mock.calls;
    return handed === undefined ? null : handed[0];
}

describe('CommandLineInterface help', function() {
    it('prints help for --help or -h given among the arguments', async function() {
        expect(await runArgumentsOrHelp(['check', '--help'])).toBeNull();
        expect(await runArgumentsOrHelp(['check', 'a', '-h'])).toBeNull();
    });

    it('hands on a -h or --help after --, which belongs to the command after it', async function() {
        expect(await runArgumentsOrHelp(['check', '--', 'df', '-h', '/'])).toEqual(['--', 'df', '-h', '/']);
        expect(await runArgumentsOrHelp(['check', '--', 'tool', '--help'])).toEqual(['--', 'tool', '--help']);
    });
});

// What `check` takes, as a command carrying its declaration declares it.
const checkArguments = {
    subject: 'test check',
    flags: [{ name: 'limit', help: 'at most this many', takes: 'Integer' }],
    positionals: [{ name: 'name', help: 'who is checked' }],
} as const;

// Runs `check` as though typed at a shell, its process exit thrown so a refusal ends the run where a test sees it.
async function runDeclared(
    commandLineArguments: string[],
    run: DeclaredCommandInterface<typeof checkArguments>['run'],
): Promise<{ printed: string[]; refused: string[]; exitCodes: string[] }> {
    const printed: string[] = [];
    const refused: string[] = [];
    const exitCodes: string[] = [];
    const log = jest.spyOn(console, 'log').mockImplementation(function(line: unknown) {
        printed.push(String(line));
    });
    const error = jest.spyOn(console, 'error').mockImplementation(function(line: unknown) {
        refused.push(String(line));
    });
    const exit = jest.spyOn(process, 'exit').mockImplementation(function(code) {
        exitCodes.push(String(code));
        throw new Error(`exit ${String(code)}`);
    });
    const argumentsBefore = process.argv;
    process.argv = ['node', 'test', ...commandLineArguments];
    try {
        await new TestCommandLineInterface(
            declaredCommand({ description: 'check', arguments: checkArguments, run }),
        ).run();
    }
    catch(caught) {
        if(!(caught instanceof Error) || caught.message !== 'exit 1') throw caught;
    }
    finally {
        process.argv = argumentsBefore;
        log.mockRestore();
        error.mockRestore();
        exit.mockRestore();
    }
    return { printed, refused, exitCodes };
}

// A run for a test where the run must never be reached.
function unreachableRun(): void {
    throw new Error('the run was reached');
}

describe('declaredCommand', function() {
    const checkUsage = 'Usage: test check <name> [--limit <integer>]';

    it('hands its run the read, typed from the declaration', async function() {
        const reads: { name: string; limit: number | undefined }[] = [];
        await runDeclared(['check', 'kirk', '--limit', '5'], function(read) {
            reads.push({ name: read.positionals.name, limit: read.flags.limit });
        });
        expect(reads).toEqual([{ name: 'kirk', limit: 5 }]);
    });

    it("refuses what the declaration does not take, in the reader's words, and never runs", async function() {
        const { refused, exitCodes } = await runDeclared(['check', 'kirk', '--limt', '5'], unreachableRun);
        expect(exitCodes).toEqual(['1']);
        expect(refused).toEqual([`test check doesn't take the flag "--limt". Did you mean --limit? ${checkUsage}`]);
    });

    it('lets its run refuse after the read, in the same words and with the same usage line', async function() {
        const { refused, exitCodes } = await runDeclared(['check', 'kirk', '--limit', '0'], function(read, refuse) {
            if(read.flags.limit !== undefined && read.flags.limit < 1) refuse('--limit is 1 or more');
        });
        expect(refused).toEqual([`--limit is 1 or more. ${checkUsage}`]);
        expect(exitCodes).toEqual(['1']);
    });

    it('writes its usage line and its help from the declaration', async function() {
        const command = declaredCommand({ description: 'check', arguments: checkArguments, run: unreachableRun });
        expect(command.usage).toBe('<name> [--limit <integer>]');
        const { printed } = await runDeclared(['check', '--help'], unreachableRun);
        expect(printed).toEqual([
            '',
            'check: check',
            [checkUsage, '', '  <name>               who is checked', '  --limit <integer>    at most this many'].join(
                '\n',
            ),
            '',
        ]);
    });
});
