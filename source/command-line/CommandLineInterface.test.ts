// Dependencies - Nexus
import {
    CommandLineInterface,
    type CommandLineInterfaceCommandInterface,
    type CommandLineInterfaceSystemInterface,
    declaredCommand,
    type DeclaredCommandInterface,
    ProcessCommandLineInterfaceSystem,
} from '@nexus/source/command-line/CommandLineInterface';
import { noOperation } from '@nexus/source/coordination/Function';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { currentProcess, Process, runWithProcess } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';
import type { TestFakeType } from '@nexus/source/testing/TestFake';

// A CLI with one command, run through the system it is handed.
class TestCommandLineInterface extends CommandLineInterface {
    title = 'Test';
    commands: Record<string, CommandLineInterfaceCommandInterface>;

    constructor(command: CommandLineInterfaceCommandInterface, system: CommandLineInterfaceSystemInterface) {
        super(system);
        this.commands = { check: command };
    }
}

// What a CLI run through a test system wrote, a line to each entry.
interface TestSystemWrittenInterface {
    readonly printed: string[];
    readonly refused: string[];
}

// The error a test system's exit throws, so an exit ends the run where a test sees it.
const exitedMessage = 'exit 1';

/*
 * The module each child's command line imports first, to enter Node's environment as every program does as it starts.
 * It is imported by the script, not preloaded with --import, since a script in a temporary directory loads as
 * CommonJS, and a preload would enter the ES module instance of nexus while the script's capabilities answer from the
 * CommonJS one.
 */
const enterNodeEnvironment = Path.join(import.meta.dirname, '..', 'environment', 'EnterNodeEnvironment.ts');

/*
 * A system for a CLI run as though typed at a shell with the given arguments: it keeps what the CLI writes in written,
 * and its exit throws rather than ending the process.
 */
function testSystem(commandLineArguments: string[]): {
    system: CommandLineInterfaceSystemInterface;
    written: TestSystemWrittenInterface;
} {
    const written: TestSystemWrittenInterface = { printed: [], refused: [] };
    return {
        system: {
            commandLineArguments: function() {
                return [...commandLineArguments];
            },
            writeOutput: function(text) {
                written.printed.push(text);
            },
            writeError: function(text) {
                written.refused.push(text);
            },
            exit: function(code) {
                throw new Error(`exit ${String(code)}`);
            },
        },
        written,
    };
}

// A command's run, typed as a command's run is, that does nothing: a fake, so a test can see what it was handed.
type FakeRunType = TestFakeType<[string[]], void | Promise<void>>;

function fakeRun(testContext: TestContext): FakeRunType {
    return testContext.fake<[string[]], void | Promise<void>>(noOperation);
}

// The exit listeners a run added, removed again so no footer prints when the test process exits. The
// command must have run, so a count of zero is a footer left out rather than a dispatch that never
// reached the command.
async function exitListenersAddedBy(
    command: CommandLineInterfaceCommandInterface & { run: FakeRunType },
    commandLineArguments: string[],
): Promise<number> {
    const listenersBefore = process.listeners('exit');
    const runsBefore = command.run.calls.length;
    await new TestCommandLineInterface(command, testSystem(commandLineArguments).system).run();
    Assert.count(command.run.calls, runsBefore + 1);
    const added = process.listeners('exit').filter(function(listener) {
        return !listenersBefore.includes(listener);
    });
    for(const listener of added) {
        process.removeListener('exit', listener);
    }
    return added.length;
}

Test.group('CommandLineInterface exit footer', function() {
    Test.case('arms the footer for a command that declares a glyph', async function(testContext) {
        const command = { description: 'check', successGlyph: '💎', run: fakeRun(testContext) };
        Assert.equal(await exitListenersAddedBy(command, ['check']), 1);
    });

    Test.case('leaves the footer out when the run prints its own', async function(testContext) {
        const command = {
            description: 'check',
            successGlyph: '💎',
            run: fakeRun(testContext),
            printsItsOwnFooter() {
                return true;
            },
        };
        Assert.equal(await exitListenersAddedBy(command, ['check']), 0);
    });
});

// What a command's run was handed, or null when the dispatcher printed help instead of running it.
async function runArgumentsOrHelp(testContext: TestContext, commandLineArguments: string[]): Promise<string[] | null> {
    const run = fakeRun(testContext);
    await new TestCommandLineInterface({ description: 'check', run }, testSystem(commandLineArguments).system).run();
    const [handed] = run.calls;
    return handed === undefined ? null : handed[0];
}

Test.group('CommandLineInterface help', function() {
    Test.case('prints help for --help or -h given among the arguments', async function(testContext) {
        Assert.equal(await runArgumentsOrHelp(testContext, ['check', '--help']), null);
        Assert.equal(await runArgumentsOrHelp(testContext, ['check', 'a', '-h']), null);
    });

    Test.case('hands on a -h or --help after --, which belongs to the command after it', async function(testContext) {
        Assert.equal(await runArgumentsOrHelp(testContext, ['check', '--', 'df', '-h', '/']), ['--', 'df', '-h', '/']);
        Assert.equal(await runArgumentsOrHelp(testContext, ['check', '--', 'tool', '--help']), [
            '--',
            'tool',
            '--help',
        ]);
    });
});

Test.group('ProcessCommandLineInterfaceSystem', function() {
    Test.case(
        'reads the arguments of the process in effect, a stand-in under runWithProcess',
        async function(testContext) {
            const run = fakeRun(testContext);
            const standIn = {
                ...currentProcess(),
                arguments: function() {
                    return ['check', 'one', '--two'];
                },
            };

            await runWithProcess(standIn, function() {
                return new TestCommandLineInterface(
                    { description: 'check', run },
                    ProcessCommandLineInterfaceSystem,
                ).run();
            });

            Assert.equal(run.calls, [[['one', '--two']]]);
        },
    );
});

// What `check` takes, as a command carrying its declaration declares it.
const checkArguments = {
    subject: 'test check',
    flags: [{ name: 'limit', help: 'at most this many', takes: 'Integer' }],
    positionals: [{ name: 'name', help: 'who is checked' }],
} as const;

/*
 * Runs `check` as though typed at a shell. A refusal, which prints and exits 1 outside a test, is kept in refused and
 * thrown, so it ends the run where a test sees it.
 */
async function runDeclared(
    commandLineArguments: string[],
    run: DeclaredCommandInterface<typeof checkArguments>['run'],
): Promise<TestSystemWrittenInterface> {
    const { system, written } = testSystem(commandLineArguments);
    const exitWithError = function(message: string): never {
        written.refused.push(message);
        throw new Error(exitedMessage);
    };
    try {
        await new TestCommandLineInterface(
            declaredCommand({ description: 'check', arguments: checkArguments, run }, exitWithError),
            system,
        ).run();
    }
    catch(caught) {
        if(!(caught instanceof Error) || caught.message !== exitedMessage) throw caught;
    }
    return written;
}

// A run for a test where the run must never be reached.
function unreachableRun(): void {
    throw new Error('the run was reached');
}

const checkUsage = 'Usage: test check <name> [--limit <integer>]';

Test.group('declaredCommand', function() {
    Test.case('hands its run the read, typed from the declaration', async function() {
        const reads: { name: string; limit: number | undefined }[] = [];
        await runDeclared(['check', 'kirk', '--limit', '5'], function(read) {
            reads.push({ name: read.positionals.name, limit: read.flags.limit });
        });
        Assert.equal(reads, [{ name: 'kirk', limit: 5 }]);
    });

    Test.case("refuses what the declaration does not take, in the reader's words, and never runs", async function() {
        const { refused } = await runDeclared(['check', 'kirk', '--limt', '5'], unreachableRun);
        Assert.equal(refused, [`test check doesn't take the flag "--limt". Did you mean --limit? ${checkUsage}`]);
    });

    Test.case('lets its run refuse after the read, in the same words and with the same usage line', async function() {
        const { refused } = await runDeclared(['check', 'kirk', '--limit', '0'], function(read, refuse) {
            if(read.flags.limit !== undefined && read.flags.limit < 1) refuse('--limit is 1 or more');
        });
        Assert.equal(refused, [`--limit is 1 or more. ${checkUsage}`]);
    });

    Test.case('writes its usage line and its help from the declaration', async function() {
        const command = declaredCommand({ description: 'check', arguments: checkArguments, run: unreachableRun });
        Assert.equal(command.usage, '<name> [--limit <integer>]');
        const { printed } = await runDeclared(['check', '--help'], unreachableRun);
        Assert.equal(printed, [
            '',
            'check: check',
            [checkUsage, '', '  <name>               who is checked', '  --limit <integer>    at most this many'].join(
                '\n',
            ),
            '',
        ]);
    });
});

/*
 * Writes a command line's file, as every ahra integration is written: a class whose command check prints that it ran,
 * fail fails as the world says no, break hits a bug, and refuse refuses with exit code 2 after printing a line,
 * handed to runCommandLineInterface as the file loads. Its
 * stopped commands start a stop first, by a signal of their own handed to the stop signals, whose one hook takes a
 * tenth of a second: stopped-check then prints that it ran, and stopped-fail fails as the work answering the stop
 * would. Beside it, a script that only imports it.
 */
function commandLineScripts(directory: string): { readonly commandLine: string; readonly importer: string } {
    const commandLine = Path.join(directory, 'ProbeCommandLineInterface.ts');
    const importer = Path.join(directory, 'Importer.ts');
    const commandLineInterfaceModule = Path.join(import.meta.dirname, 'CommandLineInterface.ts');
    const processModule = Path.join(import.meta.dirname, '..', 'system', 'Process.ts');
    const processStopSignalsModule = Path.join(import.meta.dirname, '..', 'system', 'process', 'ProcessStopSignals.ts');
    Assert.succeeded(
        File.write(
            commandLine,
            `import ${encodeJson(enterNodeEnvironment)};\n` +
                `import { CommandLineInterface, runCommandLineInterface } from ${encodeJson(commandLineInterfaceModule)};\n` +
                `import { Process } from ${encodeJson(processModule)};\n` +
                `import { installProcessStopSignals } from ${encodeJson(processStopSignalsModule)};\n` +
                'function startStop() {\n' +
                '    let heard;\n' +
                '    installProcessStopSignals({\n' +
                "        signals: { on(signal, listener) { if(signal === 'SIGINT') heard = listener; }, off() {} },\n" +
                '    });\n' +
                '    Process.onStop(function() { return new Promise(function(resolve) { setTimeout(resolve, 100); }); }, {\n' +
                '        installOnce() {},\n' +
                '        installed() { return true; },\n' +
                '    });\n' +
                "    heard('SIGINT');\n" +
                '}\n' +
                'class ProbeCommandLineInterface extends CommandLineInterface {\n' +
                "    title = 'Probe';\n" +
                '    commands = {\n' +
                "        check: { description: 'prints that it ran', run() { console.log('ran'); } },\n" +
                "        fail: { description: 'fails', async run() { throw new Error('the server did not answer'); } },\n" +
                "        break: { description: 'hits a bug', async run() { throw new TypeError('no name on undefined'); } },\n" +
                "        refuse: { description: 'refuses', run() { console.log('checked'); Process.exitWithError('refused: --days takes a number', 2); console.log('ran past'); } },\n" +
                "        'stopped-check': { description: 'prints that it ran as it stops', run() { startStop(); console.log('ran'); } },\n" +
                "        'stopped-fail': { description: 'fails as it stops', async run() { startStop(); throw new Error('interrupted, and every hub let go'); } },\n" +
                '    };\n' +
                '}\n' +
                'runCommandLineInterface(new ProbeCommandLineInterface(), import.meta.url);\n',
        ),
    );
    Assert.succeeded(File.write(importer, "import './ProbeCommandLineInterface.ts';\nconsole.log('imported');\n"));
    return { commandLine, importer };
}

// Runs node with tsx and the given arguments, answering what it printed and how it ended.
function runNode(nodeArguments: readonly string[]): {
    readonly output: string;
    readonly error: string;
    readonly exitCode: number | null;
} {
    /*
     * A failure exits 1, a refusal 2, a bug 70 and an interrupt 130, each a way the command line is meant to end. The
     * probe names itself from its title, so a COMMAND_LINE_INTERFACE_IDENTIFIER the run inherits (ahra's commit gate
     * sets one) is taken away from it.
     */
    const result = Program.run(Process.runtimePath(), ['--import', 'tsx', ...nodeArguments], {
        acceptedExitCodes: [0, 1, 2, 70, 130],
        environmentChanges: { COMMAND_LINE_INTERFACE_IDENTIFIER: undefined },
    });
    Assert.succeeded(result);
    return { output: result.standardOutput, error: result.standardError, exitCode: result.exitCode };
}

Test.group('runCommandLineInterface', function() {
    Test.case('runs the command line in the file node was started to run', function(testContext) {
        const scripts = commandLineScripts(testContext.temporaryDirectory());
        Assert.equal(runNode([scripts.commandLine, 'check']), { output: 'ran\n', error: '', exitCode: 0 });
    });

    Test.case(
        "runs nothing in a file another script imported, whatever the importer's arguments",
        function(testContext) {
            const scripts = commandLineScripts(testContext.temporaryDirectory());
            Assert.equal(runNode([scripts.importer, 'check']), { output: 'imported\n', error: '', exitCode: 0 });
            Assert.equal(runNode([scripts.importer, 'no-such-command']), {
                output: 'imported\n',
                error: '',
                exitCode: 0,
            });
        },
    );

    Test.case('ends a failing command with its message and exit code 1', function(testContext) {
        const scripts = commandLineScripts(testContext.temporaryDirectory());

        Assert.equal(runNode([scripts.commandLine, 'fail']), {
            output: '',
            error: 'Error: the server did not answer\n',
            exitCode: 1,
        });
    });

    Test.case(
        'ends a command that refuses with its code, its message printed once and nothing after it run',
        function(testContext) {
            const scripts = commandLineScripts(testContext.temporaryDirectory());

            Assert.equal(runNode([scripts.commandLine, 'refuse']), {
                output: 'checked\nrefused: --days takes a number\n',
                error: 'refused: --days takes a number\n',
                exitCode: 2,
            });
        },
    );

    Test.case('ends an unknown command with exit code 1, after naming it and printing the help', function(testContext) {
        const scripts = commandLineScripts(testContext.temporaryDirectory());

        const ran = runNode([scripts.commandLine, 'no-such-command']);

        Assert.equal(ran.exitCode, 1);
        Assert.equal(ran.error, 'Unknown command: no-such-command\n');
        Assert.contains(ran.output, 'Usage: probe <command> [...arguments]');
    });

    Test.case('ends a command that hits a bug with its stack and exit code 70', function(testContext) {
        const scripts = commandLineScripts(testContext.temporaryDirectory());

        const ran = runNode([scripts.commandLine, 'break']);

        Assert.equal(ran.exitCode, 70);
        Assert.matches(ran.error, /^bug: TypeError: no name on undefined\n {4}at .*ProbeCommandLineInterface\.ts/u);
    });

    Test.case('leaves the ending to a stop under way when the command finishes', function(testContext) {
        const scripts = commandLineScripts(testContext.temporaryDirectory());

        Assert.equal(runNode([scripts.commandLine, 'stopped-check']), { output: 'ran\n', error: '', exitCode: 130 });
    });

    Test.case(
        'leaves the ending to a stop under way when the command fails, its failure in plain words',
        function(testContext) {
            const scripts = commandLineScripts(testContext.temporaryDirectory());

            Assert.equal(runNode([scripts.commandLine, 'stopped-fail']), {
                output: '',
                error: 'interrupted, and every hub let go\n',
                exitCode: 130,
            });
        },
    );
});
