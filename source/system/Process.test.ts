/*
 * Holds the Process capability to this process's own answers, and to a stand-in's under runWithProcess.
 * Process.arguments and Process.scriptPath are held to what a child was started with, Process.exitWithError to what it
 * prints, where, and how the process ends, and Process.replaceWith to the program the process becomes, each run in a
 * child, so an exit or a replacement ends the child alone; a refusal under test is thrown to the test.
 */

// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import type { EnvironmentVariablesType } from '@nexus/source/environment/EnvironmentVariables';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { runWithLog } from '@nexus/source/log/Log';
import { logRecordingAdapter } from '@nexus/source/log/LogRecordingAdapter';
import { decodeJsonOrThrow, encodeJson } from '@nexus/source/serialization/Json';
import { currentProcess, Process, type ProcessAdapterInterface, runWithProcess } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { runWithStandardOutput } from '@nexus/source/system/StandardOutput';
import { ProcessBugBoundaryInstallation } from '@nexus/source/system/process/ProcessBugBoundary';
import { isProcessRefusal } from '@nexus/source/system/process/ProcessRefusal';
import { standardOutputRecordingAdapter } from '@nexus/source/system/standard-output/StandardOutputRecordingAdapter';
import { Test, type TestContext } from '@nexus/source/testing/Test';

/*
 * The module each child's script imports first, to enter Node's environment as every program does as it starts. It is
 * imported by the script, not preloaded with --import, since a script in a temporary directory loads as CommonJS, and
 * a preload would enter the ES module instance of nexus while the script's capabilities answer from the CommonJS one.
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
                `import { Process } from ${encodeJson(processModule)};\n` +
                "Process.exitWithError('the command was refused\\nUsage: refuse <name>');\n",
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
    const result = Program.run(Process.runtimePath(), ['--import', 'tsx', script], {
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
    const result = Program.run(Process.runtimePath(), ['--import', 'tsx', refusingScript(directory)], {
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
                `import { Process } from ${encodeJson(processModule)};\n` +
                "console.log('entry: ' + String(Process.isEntryPoint(import.meta.url)));\n",
        ),
    );
    Assert.succeeded(File.write(importer, "import './Answer.ts';\n"));
    return { answer, importer };
}

// Writes a script that enters Node's environment and runs body with Process imported, in the directory.
function processScript(directory: string, body: string): string {
    const script = Path.join(directory, 'Replace.ts');
    const processModule = Path.join(import.meta.dirname, 'Process.ts');
    Assert.succeeded(
        File.write(
            script,
            `import ${encodeJson(enterNodeEnvironment)};\nimport { Process } from ${encodeJson(processModule)};\n${body}`,
        ),
    );
    return script;
}

// Writes a script that prints the arguments and the script the process answers, as one line of JSON.
function startedWithScript(directory: string): string {
    return processScript(
        directory,
        'console.log(JSON.stringify({ arguments: Process.arguments(), scriptPath: Process.scriptPath() ?? null }));\n',
    );
}

// Runs node with tsx and the given arguments, answering what it printed.
function runNode(nodeArguments: readonly string[]): string {
    const result = Program.run(Process.runtimePath(), ['--import', 'tsx', ...nodeArguments]);
    Assert.equal(result.standardError, '');
    Assert.succeeded(result);
    return result.standardOutput;
}

Test.group('Process.isEntryPoint', function() {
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
        Assert.equal(runNode([Path.relative(scripts.answer, Process.workingDirectory())]), 'entry: true\n');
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

Test.group('Process.arguments and Process.scriptPath', function() {
    Test.case(
        'answer what the process was started with after its runtime, and the script it runs',
        function(testContext) {
            const script = startedWithScript(testContext.temporaryDirectory());

            Assert.equal(decodeJsonOrThrow(runNode([script, 'one', '--two', '--', 'three'])), {
                arguments: ['one', '--two', '--', 'three'],
                scriptPath: script,
            });
        },
    );

    Test.case(
        'answer every argument and no script when node was handed code to run in place of one',
        function(testContext) {
            const script = startedWithScript(testContext.temporaryDirectory());
            const evaluated = `await import(${encodeJson(script)});`;

            Assert.equal(decodeJsonOrThrow(runNode(['--input-type=module', '--eval', evaluated, 'one', 'two'])), {
                arguments: ['one', 'two'],
                scriptPath: null,
            });
            Assert.equal(decodeJsonOrThrow(runNode(['--input-type=module', `--eval=${evaluated}`, 'one'])), {
                arguments: ['one'],
                scriptPath: null,
            });
        },
    );
});

Test.group('Process.replaceWith', function() {
    Test.case(
        'becomes the program in place, handed the arguments after its own name and only the variables with a value',
        function(testContext) {
            // The child says its process id, then becomes this runtime again, running a program that says its own id,
            // the name it was started by, its arguments and its variables.
            const replacedProgram =
                "console.log(['replaced', process.pid, process.argv0, ...process.argv.slice(1), " +
                'process.env.GREETING, String(process.env.UNSET)].join(" "))';
            const script = processScript(
                testContext.temporaryDirectory(),
                'console.log("node " + String(process.pid));\n' +
                    'const replacement = Process.replaceWith(\n' +
                    '    Process.runtimePath(),\n' +
                    `    ['--eval', ${encodeJson(replacedProgram)}, 'handed'],\n` +
                    "    { GREETING: 'hello', UNSET: undefined },\n" +
                    ');\n' +
                    'console.log("not replaced: " + replacement.message);\n',
            );

            const result = Program.run(Process.runtimePath(), ['--import', 'tsx', script]);

            Assert.succeeded(result);
            const [nodeLine, replacedLine] = result.standardOutput.trimEnd().split('\n');
            const nodeProcess = nodeLine?.split(' ')[1];
            Assert.equal(
                replacedLine,
                `replaced ${String(nodeProcess)} ${Process.runtimePath()} handed hello undefined`,
            );
        },
    );

    Test.case(
        "answers Unavailable where the runtime can't replace a process, and the process goes on",
        function(testContext) {
            // Node before 22.15 and Node on Windows have no process.execve; the child takes it away to be one of them.
            const script = processScript(
                testContext.temporaryDirectory(),
                "Reflect.deleteProperty(process, 'execve');\n" +
                    "const replacement = Process.replaceWith('/bin/sh', ['-c', 'echo replaced'], {});\n" +
                    'console.log(JSON.stringify({ ...replacement, message: replacement.message.split(":")[0] }));\n',
            );

            const result = Program.run(Process.runtimePath(), ['--import', 'tsx', script]);

            Assert.succeeded(result);
            Assert.equal(decodeJsonOrThrow(result.standardOutput), {
                outcome: 'Failure',
                failure: 'Unavailable',
                message: "this runtime can't replace a process with another program",
            });
        },
    );

    Test.case(
        'answers the failure the system names where a runtime throws it, and the process goes on',
        function(testContext) {
            // A Node after 24 throws the system's refusal rather than ending the process, so the child's execve
            // throws one.
            const script = processScript(
                testContext.temporaryDirectory(),
                'process.execve = function() {\n' +
                    "    throw Object.assign(new Error('process.execve failed with error code ENOENT'), {\n" +
                    "        code: 'ENOENT',\n" +
                    "        syscall: 'execve',\n" +
                    '    });\n' +
                    '};\n' +
                    "const replacement = Process.replaceWith('/stand-in/missing', [], {});\n" +
                    'console.log(JSON.stringify(replacement));\n',
            );

            const result = Program.run(Process.runtimePath(), ['--import', 'tsx', script]);

            Assert.succeeded(result);
            Assert.equal(decodeJsonOrThrow(result.standardOutput), {
                outcome: 'Failure',
                failure: 'NotFound',
                code: 'ENOENT',
                message:
                    "/stand-in/missing couldn't replace this process: process.execve failed with error code ENOENT",
            });
        },
    );
});

Test.group('Process.runtimePath', function() {
    Test.case('answers the runtime running this process, which starts it again', function() {
        const result = Program.run(Process.runtimePath(), ['--print', 'process.execPath']);

        Assert.succeeded(result);
        Assert.equal(result.standardOutput, `${Process.runtimePath()}\n`);
    });
});

Test.group('isProcessRunning', function() {
    Test.case('answers true for this process', function() {
        Assert.true(Process.isRunning(process.pid));
    });

    Test.case("answers true for a process that is running but isn't this user's", function() {
        // Process 1 is the system's own, so asking about it answers `EPERM` unless this runs as root, and true either way.
        Assert.true(Process.isRunning(1));
    });

    Test.case('answers false for a process that has exited', function() {
        const child = Program.run(Process.runtimePath(), ['--eval', '0']);
        Assert.succeeded(child);
        Assert.false(Process.isRunning(child.processIdentifier));
    });

    Test.case(
        'answers false without asking for zero, a negative number, or a number that is no process id',
        function() {
            Assert.false(Process.isRunning(0));
            Assert.false(Process.isRunning(-1));
            Assert.false(Process.isRunning(1.5));
            Assert.false(Process.isRunning(Number.NaN));
            Assert.false(Process.isRunning(Number.MAX_SAFE_INTEGER + 1));
        },
    );
});

// What a stand-in records of a replacement: the program, its arguments and its variables.
interface ProcessReplacementRecordInterface {
    readonly path: string;
    readonly programArguments: readonly string[];
    readonly environmentVariables: EnvironmentVariablesType;
}

Test.group('runWithProcess', function() {
    /*
     * A process of the case's own making: started with a script and arguments of its own, that script its entry, two
     * processes running, a runtime and a working directory of its own, and a replacement it never makes. A replacement
     * that succeeds never returns, so the stand-in's throws, and the work stops there as it would have.
     */
    function standInProcess(): ProcessAdapterInterface {
        let workingDirectory = '/stand-in';
        return {
            workingDirectory: function() {
                return workingDirectory;
            },
            changeWorkingDirectory: function(directory) {
                workingDirectory = directory;
            },
            exit: function(exitCode) {
                throw new Error(`the stand-in would exit with ${String(exitCode)}`);
            },
            arguments: function() {
                return ['report', '--days', '7'];
            },
            scriptPath: function() {
                return '/stand-in/Entry.ts';
            },
            isEntryPoint: function(moduleUrl) {
                return moduleUrl === 'file:///stand-in/Entry.ts';
            },
            isRunning: function(processIdentifier) {
                return processIdentifier === 41 || processIdentifier === 42;
            },
            runtimePath: function() {
                return '/stand-in/bin/node';
            },
            replaceWith: function(path) {
                throw new Error(`the stand-in would become ${path}`);
            },
        };
    }

    Test.case('the Process calls ask the process the work was handed, and this one outside the run', async function() {
        const standIn = standInProcess();

        const answered = await runWithProcess(standIn, async function() {
            await Promise.resolve();
            return {
                entry: Process.isEntryPoint('file:///stand-in/Entry.ts'),
                imported: Process.isEntryPoint(import.meta.url),
                running: [41, 42, 43].map(Process.isRunning),
            };
        });

        Assert.equal(answered, {
            entry: true,
            imported: false,
            running: [true, true, false],
        });
        Assert.notSame(currentProcess(), standIn);
        Assert.true(Process.isRunning(process.pid));
    });

    Test.case("answers the stand-in's arguments and script, and this one's outside the run", async function() {
        const standIn = standInProcess();

        const answered = await runWithProcess(standIn, async function() {
            await Promise.resolve();
            return { arguments: Process.arguments(), scriptPath: Process.scriptPath() };
        });

        Assert.equal(answered, { arguments: ['report', '--days', '7'], scriptPath: '/stand-in/Entry.ts' });
        Assert.notEqual(Process.scriptPath(), '/stand-in/Entry.ts');
    });

    Test.case('reads and moves the working directory of the process in effect, and only that one', function() {
        const standIn = standInProcess();
        const before = Process.workingDirectory();

        const answered = runWithProcess(standIn, function() {
            const first = Process.workingDirectory();
            Process.changeWorkingDirectory('/stand-in/elsewhere');
            return { first, moved: Process.workingDirectory() };
        });

        Assert.equal(answered, { first: '/stand-in', moved: '/stand-in/elsewhere' });
        Assert.equal(Process.workingDirectory(), before);
    });

    Test.case("answers the stand-in's runtime, and this one's outside the run", function() {
        const runtimePath = runWithProcess(standInProcess(), function() {
            return Process.runtimePath();
        });

        Assert.equal(runtimePath, '/stand-in/bin/node');
        Assert.notEqual(Process.runtimePath(), '/stand-in/bin/node');
    });

    Test.case('records the program a stand-in would have become, and this process goes on', function() {
        // A stand-in that records each replacement before it stops the work.
        const replacements: ProcessReplacementRecordInterface[] = [];
        const recording: ProcessAdapterInterface = {
            ...standInProcess(),
            replaceWith: function(path, programArguments, environmentVariables) {
                replacements.push({ path, programArguments, environmentVariables });
                throw new Error(`the stand-in would become ${path}`);
            },
        };

        Assert.throws(
            function() {
                return runWithProcess(recording, function() {
                    return Process.replaceWith('/bin/bash', ['-c', 'echo "$GREETING"'], { GREETING: 'hello' });
                });
            },
            { message: 'the stand-in would become /bin/bash' },
        );

        Assert.equal(replacements, [
            {
                path: '/bin/bash',
                programArguments: ['-c', 'echo "$GREETING"'],
                environmentVariables: { GREETING: 'hello' },
            },
        ]);
    });
});

Test.group('Process.exitWithError', function() {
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

    Test.case(
        'ends a script outside a command line with the code given, after everything it wrote reaches the pipe',
        function(testContext) {
            const script = processScript(
                testContext.temporaryDirectory(),
                "for(let line = 0; line < 10_000; line += 1) console.log('line ' + String(line) + ' ' + 'x'.repeat(60));\n" +
                    "Process.exitWithError('the script was refused', 3);\n" +
                    "console.log('ran past the refusal');\n",
            );

            const result = Program.run(Process.runtimePath(), ['--import', 'tsx', script], { acceptedExitCodes: [3] });

            Assert.succeeded(result);
            Assert.equal(result.exitCode, 3);
            Assert.equal(result.standardError, 'the script was refused\n');
            const lines = result.standardOutput.split('\n');
            Assert.equal(lines.length, 10_002);
            Assert.equal(lines.at(-3), `line 9999 ${'x'.repeat(60)}`);
            Assert.equal(lines.at(-2), 'the script was refused');
        },
    );

    Test.case('ends a script that refuses in a callback, with nothing written but the refusal', function(testContext) {
        const script = processScript(
            testContext.temporaryDirectory(),
            "setTimeout(function() { Process.exitWithError('refused in a timer', 4); }, 10);\n" +
                "setTimeout(function() { console.log('a later timer ran'); }, 5_000);\n",
        );

        const result = Program.run(Process.runtimePath(), ['--import', 'tsx', script], { acceptedExitCodes: [4] });

        Assert.succeeded(result);
        Assert.equal(result.exitCode, 4);
        Assert.equal(result.standardError, 'refused in a timer\n');
        Assert.equal(result.standardOutput, 'refused in a timer\n');
    });

    Test.case('throws the refusal to a test, which owns what goes uncaught', function() {
        const logged: unknown[] = [];
        const log = logRecordingAdapter(function(level, values) {
            logged.push(level, ...values);
        });
        const quiet = standardOutputRecordingAdapter(noOperation);

        const thrown = Assert.throws(function() {
            runWithLog(log, function() {
                runWithStandardOutput(quiet, function() {
                    Process.exitWithError('refused under test', 2);
                });
            });
        });

        Assert.equal(logged, ['Error', 'refused under test']);
        Assert.true(isProcessRefusal(thrown));
        Assert.equal(thrown.exitCode, 2);
        Assert.false(ProcessBugBoundaryInstallation.installed());
    });
});
