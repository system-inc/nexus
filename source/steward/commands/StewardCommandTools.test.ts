// Holds StewardCommandContext.runTool to what a step may count on when it runs an outside program: the variables, input
// and directory it is handed, what it said passed on and kept with the project's root taken out, how a missing tool or
// runner refuses, and how a deadline, a stop or output held open ends it. Every tool here is a fake; none starts.

// Dependencies - Nexus
import type { TrackedPromiseType } from '@nexus/source/coordination/TrackedPromise';
import { createTrackedPromise } from '@nexus/source/coordination/TrackedPromise';
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import { StewardCommandToolStopped } from '@nexus/source/steward/commands/StewardCommandToolStopped';
import type {
    ToolCommandInterface,
    ToolInterface,
    ToolRunnerInterface,
} from '@nexus/source/steward/commands/StewardCommandTools';
import { ToolOutputKept, ToolResult } from '@nexus/source/steward/commands/StewardCommandTools';
import {
    bytesOf,
    fakeToolRunner,
    reportOf,
    runCommand,
    stepOf,
    untilAborted,
    verifyProject,
    within,
} from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import { currentClock } from '@nexus/source/time/Clock';

const scratch = new Scratch('steward-tools-');

Test.afterAll(function() {
    scratch.remove();
});

// A project holding verify with one step, Vet, that runs tool and hands seen what it answered, or what it had said
// when it was stopped.
function toolProject(tool: ToolInterface, seen: TrackedPromiseType<ToolResult>): ProjectInterface {
    return verifyProject(
        stepOf('Vet', 'Check', async function(context: StewardCommandContext) {
            try {
                seen.resolve(await context.runTool(tool));
            }
            catch(error) {
                if(error instanceof StewardCommandToolStopped) {
                    seen.resolve(error.result);
                }
                throw error;
            }
            return undefined;
        }),
    );
}

// A fake tool that exits 0 at once, saying nothing.
const exitsAtOnce: ToolRunnerInterface['run'] = function() {
    return Promise.resolve({ code: 0 });
};

// Whether text holds part, failing with the text when it doesn't.
function expectContains(text: string, part: string): void {
    Assert.contains(text, part, `expected to find ${encodeJson(part)} in:\n${text}`);
}

// Whether text leaves part out, failing with the text when it doesn't.
function expectLacks(text: string, part: string): void {
    Assert.true(!text.includes(part), `expected not to find ${encodeJson(part)} in:\n${text}`);
}

Test.group('a tool that cannot be run', function() {
    // A run whose Environment was handed no ToolRunner refuses a step that asks for one, so no test starts a real
    // program by accident, and nothing was judged.
    Test.case('no runner refuses the run', async function() {
        const ran = await runCommand(
            toolProject({ name: 'go', arguments: ['vet', './...'] }, createTrackedPromise<ToolResult>()),
            {
                arguments: ['verify'],
                directory: scratch.directory(),
            },
        );
        Assert.equal(ran.exit, 2);
        Assert.equal(reportOf(ran), ['Begin Verify', 'Started Vet', 'Ended Vet Skipped', 'End Refused']);
        expectContains(ran.standardError, "no way to run outside tools, so it can't run go");
    });

    // A tool not on the path refuses the run, naming the tool, and runs nothing.
    Test.case('a tool not on the path refuses the run', async function(testContext) {
        const fakeRun = testContext.fake(exitsAtOnce);
        const ran = await runCommand(
            toolProject({ name: 'gofmt', arguments: ['-l', '.'] }, createTrackedPromise<ToolResult>()),
            {
                arguments: ['verify'],
                directory: scratch.directory(),
                tools: fakeToolRunner(fakeRun, ['gofmt']),
            },
        );
        Assert.equal(ran.exit, 2);
        Assert.equal(reportOf(ran), ['Begin Verify', 'Started Vet', 'Ended Vet Skipped', 'End Refused']);
        expectContains(ran.standardError, "gofmt isn't on the path, and this steward needs it");
        Assert.equal(fakeRun.calls, []);
    });

    // A directory that would leave the project's root fails the step and runs nothing.
    Test.table(
        'a directory outside the root fails the step',
        [
            { name: 'the directory ../elsewhere', directory: '../elsewhere' },
            { name: 'the directory /elsewhere', directory: '/elsewhere' },
            { name: 'the directory go/../..', directory: 'go/../..' },
        ],
        async function(testContext, row) {
            const fakeRun = testContext.fake(exitsAtOnce);
            const ran = await runCommand(
                toolProject({ name: 'go', directory: row.directory }, createTrackedPromise<ToolResult>()),
                {
                    arguments: ['verify'],
                    directory: scratch.directory(),
                    tools: fakeToolRunner(fakeRun),
                },
            );
            Assert.equal(ran.exit, 1);
            Assert.equal(fakeRun.calls, []);
        },
    );

    // A program the runner couldn't start fails the step, saying why.
    Test.case('a program that could not be started fails the step', async function(testContext) {
        const fakeRun = testContext.fake(function() {
            return Promise.reject(new Error('exec format error'));
        });
        const seen = createTrackedPromise<ToolResult>();
        const ran = await runCommand(toolProject({ name: 'go' }, seen), {
            arguments: ['verify'],
            directory: scratch.directory(),
            tools: fakeToolRunner(fakeRun),
        });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Vet',
            "Failure Vet: go couldn't be run: exec format error",
            'Ended Vet Failed',
            'End Failed',
        ]);
        Assert.equal(seen.getState(), 'fulfilled');
    });
});

// The standard input one step gives its tool, or undefined when it gives none.
interface StandardInputRowInterface {
    readonly name: string;
    readonly given: string | undefined;
}

Test.group('what a tool is handed', function() {
    // The tool found on the path runs in its directory under the root with its arguments; a step that takes standard
    // output gets the tool's words as written; standard error is kept with the root taken out, its unended last line
    // too, and passed on to the step's standard error; a failing exit is a result, not an error.
    Test.case('runs the tool found on the path in its directory', async function(testContext) {
        const directory = scratch.directory();
        const fakeRun = testContext.fake(function(_: AbortSignal, command: ToolCommandInterface) {
            command.standardOutput.write(bytesOf(`listed ${command.directory}/a.go\n`));
            command.standardError.write(
                bytesOf(`${command.directory}/a.go:3: a value is never read\nand the end, unended`),
            );
            return Promise.resolve({ code: 1 });
        });
        const taken: Uint8Array[] = [];
        const seen = createTrackedPromise<ToolResult>();
        const tool: ToolInterface = {
            name: 'go',
            arguments: ['vet', './...'],
            directory: 'go/steward',
            standardOutput: {
                write: function(bytes: Uint8Array): void {
                    taken.push(bytes.slice());
                },
            },
        };
        const ran = await runCommand(toolProject(tool, seen), {
            arguments: ['verify'],
            directory,
            tools: fakeToolRunner(fakeRun),
        });
        Assert.equal(ran.exit, 0);
        const result = await seen.promise;

        const toolDirectory = Path.join(directory, 'go', 'steward');
        Assert.equal(
            fakeRun.calls.map(function([, command]) {
                return [command.path, command.arguments, command.directory];
            }),
            [['/fake/bin/go', ['vet', './...'], toolDirectory]],
        );
        Assert.equal(bytesToUtf8(concatenateBytes(taken)), `listed ${toolDirectory}/a.go\n`);
        Assert.equal(result.outputText(), 'go/steward/a.go:3: a value is never read\nand the end, unended');
        Assert.equal(result.failed(), true);
        Assert.equal(result.exitCode, 1);
        Assert.equal(result.outputCut, 0);
        Assert.equal(result.lines(), ['go/steward/a.go:3: a value is never read', 'and the end, unended']);
        expectContains(ran.standardError, 'go/steward/a.go:3: a value is never read\n');
        expectLacks(ran.standardError, directory);
    });

    // A step that doesn't take standard output keeps it beside standard error, in the order the tool wrote them, and
    // a tool given no directory runs at the root.
    Test.case('keeps both streams in order, at the root', async function(testContext) {
        const directory = scratch.directory();
        const fakeRun = testContext.fake(function(_: AbortSignal, command: ToolCommandInterface) {
            command.standardOutput.write(bytesOf('first\n'));
            command.standardError.write(bytesOf('second\n'));
            command.standardOutput.write(bytesOf('third\n'));
            return Promise.resolve({ code: 0 });
        });
        const seen = createTrackedPromise<ToolResult>();
        const ran = await runCommand(toolProject({ name: 'go', arguments: ['run', '.'] }, seen), {
            arguments: ['verify'],
            directory,
            tools: fakeToolRunner(fakeRun),
        });
        Assert.equal(ran.exit, 0);
        const result = await seen.promise;
        Assert.equal(result.outputText(), 'first\nsecond\nthird\n');
        Assert.equal(result.failed(), false);
        Assert.equal(
            fakeRun.calls.map(function([, command]) {
                return command.directory;
            }),
            [directory],
        );
    });

    // The root is taken out of a line only once the line is whole, so a root split across two writes still comes out,
    // and so does the root spelled as the path its links resolve to.
    Test.case(
        'takes the root out of a line split across writes, and out of its resolved spelling',
        async function(testContext) {
            const directory = scratch.directory();
            const resolved = requireSuccessOutcome(File.realPath(directory)).realPath;
            const fakeRun = testContext.fake(function(_: AbortSignal, command: ToolCommandInterface) {
                command.standardError.write(bytesOf(command.directory.slice(0, 6)));
                command.standardError.write(bytesOf(`${command.directory.slice(6)}/a.go:1: split\n`));
                command.standardError.write(bytesOf(`${resolved}/b.go:2: resolved\n`));
                return Promise.resolve({ code: 0 });
            });
            const seen = createTrackedPromise<ToolResult>();
            const ran = await runCommand(toolProject({ name: 'go' }, seen), {
                arguments: ['verify'],
                directory,
                tools: fakeToolRunner(fakeRun),
            });
            Assert.equal(ran.exit, 0);
            Assert.equal((await seen.promise).outputText(), 'a.go:1: split\nb.go:2: resolved\n');
            expectLacks(ran.standardError, directory);
            expectLacks(ran.standardError, resolved);
        },
    );

    // A tool runs with the run's own variables, the tool's set over them and its unset taken out, sorted by name and
    // each once; the run's own are left as they were for the next tool.
    Test.case('the variables a tool runs with', async function(testContext) {
        const fakeRun = testContext.fake(exitsAtOnce);
        const runVariables = new Map([
            ['PATH', '/usr/bin'],
            ['HOME', '/home/example'],
            ['TOKEN', 'kept from the tool'],
        ]);
        const project = verifyProject(
            stepOf('Vet', 'Check', async function(context: StewardCommandContext) {
                await context.runTool({
                    name: 'go',
                    variables: new Map([
                        ['HOME', '/elsewhere'],
                        ['GOFLAGS', '-mod=readonly'],
                    ]),
                    unset: ['TOKEN', 'NEVER_SET'],
                });
                await context.runTool({ name: 'gofmt' });
                return undefined;
            }),
        );
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: runVariables,
            tools: fakeToolRunner(fakeRun),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(
            fakeRun.calls.map(function([, command]) {
                return command.variables;
            }),
            [
                ['GOFLAGS=-mod=readonly', 'HOME=/elsewhere', 'PATH=/usr/bin'],
                ['HOME=/home/example', 'PATH=/usr/bin', 'TOKEN=kept from the tool'],
            ],
        );
        Assert.equal(
            [...runVariables],
            [
                ['PATH', '/usr/bin'],
                ['HOME', '/home/example'],
                ['TOKEN', 'kept from the tool'],
            ],
        );
    });

    // A name both set and unset fails the step and runs nothing, since the step asked for two things at once.
    Test.case('a variable both set and unset fails the step', async function(testContext) {
        const fakeRun = testContext.fake(exitsAtOnce);
        const tool: ToolInterface = { name: 'go', variables: new Map([['GOFLAGS', '']]), unset: ['GOFLAGS'] };
        const ran = await runCommand(toolProject(tool, createTrackedPromise<ToolResult>()), {
            arguments: ['verify'],
            directory: scratch.directory(),
            tools: fakeToolRunner(fakeRun),
        });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Vet',
            "Failure Vet: steward: go is given the variable GOFLAGS both to set and to unset, and a tool's variable is one or the other",
            'Ended Vet Failed',
            'End Failed',
        ]);
        Assert.equal(fakeRun.calls, []);
    });

    // A variable's name no program could be handed fails the step and runs nothing.
    Test.case('a variable named with an equals sign fails the step', async function(testContext) {
        const fakeRun = testContext.fake(exitsAtOnce);
        const tool: ToolInterface = { name: 'go', variables: new Map([['A=B', 'value']]) };
        const ran = await runCommand(toolProject(tool, createTrackedPromise<ToolResult>()), {
            arguments: ['verify'],
            directory: scratch.directory(),
            tools: fakeToolRunner(fakeRun),
        });
        Assert.equal(ran.exit, 1);
        expectContains(ran.standardError, 'go is given a variable named "A=B"');
        Assert.equal(fakeRun.calls, []);
    });

    // A tool reads the input its step gives, and an empty one when the step gives none, never the steward's own.
    Test.table<StandardInputRowInterface>(
        'standard input is what the step gives',
        [
            { name: 'the input given', given: 'package main\n' },
            { name: 'an empty input', given: undefined },
        ],
        async function(testContext, row) {
            const fakeRun = testContext.fake(exitsAtOnce);
            const tool: ToolInterface = {
                name: 'gofmt',
                ...(row.given !== undefined ? { standardInput: bytesOf(row.given) } : {}),
            };
            const ran = await runCommand(toolProject(tool, createTrackedPromise<ToolResult>()), {
                arguments: ['verify'],
                directory: scratch.directory(),
                tools: fakeToolRunner(fakeRun),
            });
            Assert.equal(ran.exit, 0);
            Assert.equal(
                fakeRun.calls.map(function([, command]) {
                    return bytesToUtf8(command.standardInput);
                }),
                [row.given ?? ''],
            );
        },
    );
});

Test.group('what a tool said', function() {
    // A tool that talks past ToolOutputKept keeps its last bytes, counts the rest as cut, and its lines hold to a
    // Failure's bounds: the last 30, the first saying how many came before, each at most 400 characters.
    Test.case('keeps the end of a long output', async function(testContext) {
        const lineCount = 200000;
        const lineOf = function(index: number): string {
            return `line ${String(index).padStart(6, '0')} of the tool's long account of itself\n`;
        };
        const fakeRun = testContext.fake(function(_: AbortSignal, command: ToolCommandInterface) {
            let chunk = '';
            for(let index = 1; index <= lineCount; index++) {
                chunk += lineOf(index);
                if(chunk.length > 64 * 1024) {
                    command.standardError.write(bytesOf(chunk));
                    chunk = '';
                }
            }
            chunk += `${'ü'.repeat(500)}\n`;
            command.standardError.write(bytesOf(chunk));
            return Promise.resolve({ code: 2 });
        });
        const seen = createTrackedPromise<ToolResult>();
        const ran = await runCommand(toolProject({ name: 'go', arguments: ['test', './...'] }, seen), {
            arguments: ['verify'],
            directory: scratch.directory(),
            tools: fakeToolRunner(fakeRun),
        });
        Assert.equal(ran.exit, 0);
        const result = await seen.promise;
        Assert.equal(result.output.length, ToolOutputKept);
        Assert.true(result.outputCut > 0, `the output cut is ${String(result.outputCut)}`);
        Assert.equal(
            result.output.length + result.outputCut,
            lineCount * bytesOf(lineOf(1)).length + bytesOf('ü'.repeat(500)).length + 1,
        );
        const lines = result.lines() ?? [];
        Assert.count(lines, 30);
        Assert.matches(lines[0] ?? '', /^\[the first /u);
        Assert.equal(lines[28], "line 200000 of the tool's long account of itself");
        Assert.matches(lines[29] ?? '', / \[cut from 500 characters\]$/u);
    });

    // The lines of an output that was cut leave out its first line, which may be the end of one whose start wasn't
    // kept, and drop a carriage return before each newline.
    Test.case('lines of a cut output', function() {
        const result = new ToolResult('go', 1, bytesOf('of a line\r\nwhole one\r\nwhole two\n\n'), 12, 0, false);
        Assert.equal(result.lines(), ['whole one', 'whole two']);
    });

    // A tool that said nothing has no lines, unless its output was held open, which is said.
    Test.case('lines of an empty output', function() {
        Assert.missing(new ToolResult('go', 0, new Uint8Array(0), 0, 0, false).lines());
        const held = new ToolResult('go', 0, new Uint8Array(0), 0, 0, true);
        Assert.equal(held.lines(), [held.heldOutputMessage()]);
        Assert.equal(new ToolResult('go', 0, new Uint8Array(0), 0, 0, false).heldOutputMessage(), '');
    });

    // Once something the tool started holds its output open past the bound, runTool stops reading, keeps what was
    // said, and says so in the result, its lines and the step's standard error, whatever code the tool exited with.
    Test.case('names output held open past its bound', async function(testContext) {
        let stoppedReading = 0;
        const fakeRun = testContext.fake(function(_: AbortSignal, command: ToolCommandInterface) {
            command.standardError.write(bytesOf('vet: one finding\n'));
            const ending = Promise.withResolvers<void>();
            // The output ends only once the runner stops reading it, as a pipe a program left running holds does.
            return Promise.resolve({
                code: 1,
                outputEnded: ending.promise,
                stopReading: function() {
                    stoppedReading++;
                    ending.resolve();
                },
            });
        });
        const seen = createTrackedPromise<ToolResult>();
        const tool: ToolInterface = { name: 'go', arguments: ['vet', './...'], heldOutputBoundMilliseconds: 5 };
        const ran = await within(
            runCommand(toolProject(tool, seen), {
                arguments: ['verify'],
                directory: scratch.directory(),
                tools: fakeToolRunner(fakeRun),
            }),
            'the run ended',
        );
        Assert.equal(ran.exit, 0);
        const result = await seen.promise;
        const message =
            'go exited, and something it started still held its output open, so the steward stopped waiting and kept what was said until then';
        Assert.equal(result.heldOutput, true);
        Assert.equal(result.exitCode, 1);
        Assert.equal(result.outputText(), 'vet: one finding\n');
        Assert.equal(result.heldOutputMessage(), message);
        Assert.equal(result.lines(), ['vet: one finding', message]);
        expectContains(ran.standardError, `vet: one finding\n${message}\n`);
        Assert.equal(stoppedReading, 1);
    });

    // Output that ends within the bound after the tool exits is kept whole, nothing is said to be held, and reading
    // is never stopped.
    Test.case('waits for output that ends within its bound', async function(testContext) {
        let stoppedReading = 0;
        const fakeRun = testContext.fake(function(_: AbortSignal, command: ToolCommandInterface) {
            const outputEnded = new Promise<void>(function(resolve) {
                currentClock().schedule(function() {
                    command.standardError.write(bytesOf('said after it exited\n'));
                    resolve();
                }, 1);
            });
            return Promise.resolve({
                code: 0,
                outputEnded,
                stopReading: function() {
                    stoppedReading++;
                },
            });
        });
        const seen = createTrackedPromise<ToolResult>();
        const ran = await runCommand(toolProject({ name: 'go' }, seen), {
            arguments: ['verify'],
            directory: scratch.directory(),
            tools: fakeToolRunner(fakeRun),
        });
        Assert.equal(ran.exit, 0);
        const result = await seen.promise;
        Assert.equal(result.heldOutput, false);
        Assert.equal(result.outputText(), 'said after it exited\n');
        Assert.equal(result.heldOutputMessage(), '');
        Assert.equal(result.lines(), ['said after it exited']);
        Assert.equal(stoppedReading, 0);
    });
});

Test.group('a tool that is stopped', function() {
    // The command's deadline aborts a tool still running, the tool answers as a stopped program, and the step that ran
    // it times out. The deadline passes once the tool runs, when the test moves the clock past it, so a busy machine
    // can't spend it before the tool starts.
    Test.case('at the command deadline', async function(testContext) {
        const fakeRun = testContext.fake(async function(signal: AbortSignal) {
            testContext.clock.advance(20);
            await untilAborted(signal);
            return { code: -1 };
        });
        const seen = createTrackedPromise<ToolResult>();
        const project: ProjectInterface = {
            name: 'example',
            verify: {
                steps: toolProject({ name: 'go', arguments: ['test', './...'] }, seen).verify?.steps ?? [],
                deadlineMilliseconds: 20,
            },
        };
        const ran = await within(
            runCommand(project, {
                arguments: ['verify'],
                directory: scratch.directory(),
                tools: fakeToolRunner(fakeRun),
                clock: testContext.clock,
            }),
            'the run ended',
        );
        Assert.equal(ran.exit, 124);
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Vet',
            "Failure Vet: the command's deadline of 20ms passed while this step ran",
            'Ended Vet Failed',
            'End TimedOut',
        ]);
        Assert.equal((await within(seen.promise, 'the stopped tool answered')).exitCode, -1);
    });

    // A tool's own stop aborts that tool alone, which rejects with the stop's reason, while a tool sharing the stop
    // that finished first keeps its result, as a step that fails fast stops its siblings.
    Test.case('by its own stop', async function(testContext) {
        const sibling = new Error('a sibling went red');
        const fakeRun = testContext.fake(async function(signal: AbortSignal, command: ToolCommandInterface) {
            if(command.arguments[0] === 'finishes') {
                return { code: 0 };
            }
            await untilAborted(signal);
            return { code: -1 };
        });
        const finished = createTrackedPromise<ToolResult>();
        const stopped = createTrackedPromise<unknown>();
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                const stop = new AbortController();
                const waiting = context.runTool({ name: 'go', arguments: ['waits'], stop: stop.signal });
                finished.resolve(await context.runTool({ name: 'go', arguments: ['finishes'], stop: stop.signal }));
                stop.abort(sibling);
                try {
                    await waiting;
                }
                catch(error) {
                    stopped.resolve(error);
                    throw error;
                }
                stopped.resolve(undefined);
                return undefined;
            }),
        );
        const ran = await within(
            runCommand(project, {
                arguments: ['verify'],
                directory: scratch.directory(),
                tools: fakeToolRunner(fakeRun),
            }),
            'the run ended',
        );
        Assert.equal(ran.exit, 1);
        Assert.equal((await finished.promise).exitCode, 0);
        const thrown = await stopped.promise;
        if(!(thrown instanceof StewardCommandToolStopped)) {
            throw new Error(`the stopped tool answered ${String(thrown)}, not ToolStopped`);
        }
        Assert.equal(thrown.stopReason, sibling);
        Assert.equal(thrown.message, 'a sibling went red');
        Assert.equal(thrown.result.exitCode, -1);
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Tests',
            'Failure Tests: a sibling went red',
            'Ended Tests Failed',
            'End Failed',
        ]);
    });
});
