/*
 * Holds the Process doors to this process's own answers, and to a stand-in's under runWithProcess. exitProcessWithError
 * is held to what it prints and where, run in a child so its exit ends the child alone.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import {
    changeProcessWorkingDirectory,
    currentProcess,
    isProcessEntryPoint,
    isProcessRunning,
    processEnvironmentVariable,
    processEnvironmentVariables,
    type ProcessInterface,
    processWorkingDirectory,
    runWithProcess,
    setProcessEnvironmentVariable,
} from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { NativeProcess } from '@nexus/source/system/process/NativeProcess';
import { Test, type TestContext } from '@nexus/source/testing/Test';

/*
 * The module each child's script imports first, to enter Node's environment as every program does as it starts. It is
 * imported by the script, not preloaded with --import, since a script in a temporary directory loads as CommonJS, and
 * a preload would enter the ES module instance of nexus while the script's doors answer from the CommonJS one.
 */
const enterNodeEnvironment = Path.join(import.meta.dirname, '..', 'environment', 'EnterNodeEnvironment.ts');

// What a child that refuses wrote: its exit code, and each stream's text.
interface RefusalRunInterface {
    readonly exitCode: number | null;
    readonly joined: string;
    readonly output: string;
    readonly error: string;
}

// Writes a script that refuses with a two-line message, in the case's temporary directory.
function refusingScript(directory: string): string {
    const script = Path.join(directory, 'Refuse.ts');
    const processModule = Path.join(import.meta.dirname, 'Process.ts');
    Assert.succeeded(
        File.write(
            script,
            `import ${encodeJson(enterNodeEnvironment)};\n` +
                `import { exitProcessWithError } from ${encodeJson(processModule)};\n` +
                "exitProcessWithError('the command was refused\\nUsage: refuse <name>');\n",
        ),
    );
    return script;
}

// Runs the refusing script with stdout and stderr joined to one file, as `2>&1` and an agent's shell join them.
function runJoined(testContext: TestContext): RefusalRunInterface {
    const directory = testContext.temporaryDirectory();
    const joinedPath = Path.join(directory, 'joined.txt');
    const script = refusingScript(directory);
    const output = { file: joinedPath };
    const result = Program.run(process.execPath, ['--import', 'tsx', script], {
        standardOutput: output,
        standardError: output,
        acceptedExitCodes: [1],
    });
    Assert.succeeded(result);
    const joined = File.readText(joinedPath);
    Assert.succeeded(joined);
    return { exitCode: result.exitCode, joined: joined.text, output: '', error: '' };
}

// Runs the refusing script with stdout and stderr to separate pipes, as `| tail` leaves stderr on the terminal.
function runSeparate(testContext: TestContext): RefusalRunInterface {
    const directory = testContext.temporaryDirectory();
    const result = Program.run(process.execPath, ['--import', 'tsx', refusingScript(directory)], {
        acceptedExitCodes: [1],
    });
    Assert.succeeded(result);
    return { exitCode: result.exitCode, joined: '', output: result.standardOutput, error: result.standardError };
}

// Writes a module that prints whether it is the entry point, and a script that only imports it.
function entryPointScripts(directory: string): { readonly answer: string; readonly importer: string } {
    const answer = Path.join(directory, 'Answer.ts');
    const importer = Path.join(directory, 'Importer.ts');
    const processModule = Path.join(import.meta.dirname, 'Process.ts');
    Assert.succeeded(
        File.write(
            answer,
            `import ${encodeJson(enterNodeEnvironment)};\n` +
                `import { isProcessEntryPoint } from ${encodeJson(processModule)};\n` +
                "console.log('entry: ' + String(isProcessEntryPoint(import.meta.url)));\n",
        ),
    );
    Assert.succeeded(File.write(importer, "import './Answer.ts';\n"));
    return { answer, importer };
}

// Runs node with tsx and the given arguments, answering what it printed.
function runNode(nodeArguments: readonly string[]): string {
    const result = Program.run(process.execPath, ['--import', 'tsx', ...nodeArguments]);
    Assert.equal(result.standardError, '');
    Assert.succeeded(result);
    return result.standardOutput;
}

Test.group('isProcessEntryPoint', function() {
    Test.case('answers true in the script node was started to run', function(testContext) {
        const scripts = entryPointScripts(testContext.temporaryDirectory());
        Assert.equal(runNode([scripts.answer]), 'entry: true\n');
    });

    Test.case('answers false in a module another script imported', function(testContext) {
        const scripts = entryPointScripts(testContext.temporaryDirectory());
        Assert.equal(runNode([scripts.importer]), 'entry: false\n');
    });

    Test.case('answers true when the script was given by a relative path', function(testContext) {
        const scripts = entryPointScripts(testContext.temporaryDirectory());
        Assert.equal(runNode([Path.relative(scripts.answer, processWorkingDirectory())]), 'entry: true\n');
    });

    Test.case('answers true when the script was given through a symbolic link to it', function(testContext) {
        const directory = testContext.temporaryDirectory();
        const scripts = entryPointScripts(directory);
        const link = Path.join(directory, 'Linked.ts');
        Assert.succeeded(File.createSymbolicLink(scripts.answer, link));
        Assert.equal(runNode([link]), 'entry: true\n');
    });

    Test.case('answers false when node was given no script at all', function(testContext) {
        const scripts = entryPointScripts(testContext.temporaryDirectory());
        Assert.equal(
            runNode(['--input-type=module', '--eval', `await import(${encodeJson(scripts.answer)});`]),
            'entry: false\n',
        );
    });
});

Test.group('isProcessRunning', function() {
    Test.case('answers true for this process', function() {
        Assert.true(isProcessRunning(process.pid));
    });

    Test.case("answers true for a process that is running but isn't this user's", function() {
        // Process 1 is the system's own, so asking about it answers `EPERM` unless this runs as root, and true either way.
        Assert.true(isProcessRunning(1));
    });

    Test.case('answers false for a process that has exited', function() {
        const child = Program.run(process.execPath, ['--eval', '0']);
        Assert.succeeded(child);
        Assert.false(isProcessRunning(child.processIdentifier));
    });

    Test.case(
        'answers false without asking for zero, a negative number, or a number that is no process id',
        function() {
            Assert.false(isProcessRunning(0));
            Assert.false(isProcessRunning(-1));
            Assert.false(isProcessRunning(1.5));
            Assert.false(isProcessRunning(Number.NaN));
            Assert.false(isProcessRunning(Number.MAX_SAFE_INTEGER + 1));
        },
    );
});

Test.group('runWithProcess', function() {
    // A process of the case's own making: one module its entry, two processes running, and variables of its own.
    function standInProcess(): ProcessInterface & { readonly variables: Map<string, string> } {
        const variables = new Map([['HOME', '/home/stand-in']]);
        let workingDirectory = '/stand-in';
        return {
            variables,
            workingDirectory: function() {
                return workingDirectory;
            },
            changeWorkingDirectory: function(directory) {
                workingDirectory = directory;
            },
            exit: function(exitCode) {
                throw new Error(`the stand-in would exit with ${String(exitCode)}`);
            },
            isEntryPoint: function(moduleUrl) {
                return moduleUrl === 'file:///stand-in/Entry.ts';
            },
            isRunning: function(processIdentifier) {
                return processIdentifier === 41 || processIdentifier === 42;
            },
            environmentVariables: function() {
                return Object.fromEntries(variables);
            },
            setEnvironmentVariable: function(name, value) {
                if(value === undefined) {
                    variables.delete(name);
                }
                else {
                    variables.set(name, value);
                }
            },
        };
    }

    Test.case('the doors ask the process the work was handed, and this one outside the run', async function() {
        const standIn = standInProcess();

        const answered = await runWithProcess(standIn, async function() {
            await Promise.resolve();
            return {
                entry: isProcessEntryPoint('file:///stand-in/Entry.ts'),
                imported: isProcessEntryPoint(import.meta.url),
                running: [41, 42, 43].map(isProcessRunning),
                home: currentProcess().environmentVariables().HOME,
            };
        });

        Assert.equal(answered, {
            entry: true,
            imported: false,
            running: [true, true, false],
            home: '/home/stand-in',
        });
        Assert.equal(currentProcess(), NativeProcess);
        Assert.true(isProcessRunning(process.pid));
    });

    Test.case('reads and sets the environment variables of the process in effect, and only that one', function() {
        const standIn = standInProcess();
        const before = processEnvironmentVariable('HOME');

        const answered = runWithProcess(standIn, function() {
            const home = processEnvironmentVariable('HOME');
            setProcessEnvironmentVariable('STAND_IN_ONLY', 'set');
            setProcessEnvironmentVariable('HOME', undefined);
            return { home, after: { ...processEnvironmentVariables() } };
        });

        Assert.equal(answered, { home: '/home/stand-in', after: { STAND_IN_ONLY: 'set' } });
        Assert.equal(processEnvironmentVariable('HOME'), before);
    });

    Test.case('reads and moves the working directory of the process in effect, and only that one', function() {
        const standIn = standInProcess();
        const before = processWorkingDirectory();

        const answered = runWithProcess(standIn, function() {
            const first = processWorkingDirectory();
            changeProcessWorkingDirectory('/stand-in/elsewhere');
            return { first, moved: processWorkingDirectory() };
        });

        Assert.equal(answered, { first: '/stand-in', moved: '/stand-in/elsewhere' });
        Assert.equal(processWorkingDirectory(), before);
    });

    Test.case('a case sets a variable on the process in effect, and puts it back there', function(testContext) {
        const standIn = standInProcess();
        const before = processEnvironmentVariable('HOME');
        // Registered before the changes, so it runs after they are put back, the latest undone first.
        testContext.afterTest(function() {
            Assert.equal(Object.fromEntries(standIn.variables), { HOME: '/home/stand-in' });
        });

        runWithProcess(standIn, function() {
            testContext.setEnvironmentVariable('HOME', '/home/elsewhere');
            testContext.setEnvironmentVariable('STAND_IN_ONLY', 'set');
        });

        Assert.equal(Object.fromEntries(standIn.variables), { HOME: '/home/elsewhere', STAND_IN_ONLY: 'set' });
        Assert.equal(processEnvironmentVariable('HOME'), before);
    });
});

Test.group('exitProcessWithError', function() {
    Test.case('prints the refusal once where stdout and stderr reach the same file', function(testContext) {
        const run = runJoined(testContext);
        Assert.equal(run.exitCode, 1);
        Assert.equal(run.joined, 'the command was refused\nUsage: refuse <name>\n');
    });

    Test.case('mirrors its first line to stdout when stdout is piped apart from stderr', function(testContext) {
        const run = runSeparate(testContext);
        Assert.equal(run.exitCode, 1);
        Assert.equal(run.error, 'the command was refused\nUsage: refuse <name>\n');
        Assert.equal(run.output, 'the command was refused\n');
    });
});
