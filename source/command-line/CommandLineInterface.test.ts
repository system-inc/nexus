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

    it('asks with the arguments after the command path, so the answer can turn on them', async function() {
        const printsItsOwnFooter = jest.fn(function(commandArguments: string[]) {
            return !commandArguments.includes('--linter');
        });
        const command = { description: 'check', successGlyph: '💎', run: jest.fn(), printsItsOwnFooter };
        expect(await exitListenersAddedBy(command, ['check'])).toBe(0);
        expect(await exitListenersAddedBy(command, ['check', '--linter', 'eslint'])).toBe(1);
        expect(printsItsOwnFooter.mock.calls).toEqual([[[]], [['--linter', 'eslint']]]);
    });
});
