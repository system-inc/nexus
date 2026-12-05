// Dependencies - Nexus
import {
    CommandLineInterface,
    type CommandLineInterfaceCommandInterface,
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
