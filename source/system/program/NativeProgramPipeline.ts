// Run a pipeline, including its input, output and individual stage failures.

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { waitForChildProcessOutputToClose } from '@nexus/source/system/ChildProcessOutput';
import {
    HeldOutputBoundMilliseconds,
    type ProgramPipelineOptionsInterface,
    type ProgramPipelineResultType,
    type ProgramResultType,
    type ProgramStageInterface,
} from '@nexus/source/system/ProgramTypes';
import {
    childExited,
    childStarted,
    childStopper,
    inputBytes,
    inputStdio,
    isRunning,
    outputDestination,
    programEnvironment,
    spawnWithOutputs,
    streamsClosed,
} from '@nexus/source/system/program/NativeProgramSpawn';
import {
    DefaultMaximumOutputBytes,
    programResult,
    refuseInvalidExitCodes,
    refuseInvalidOptions,
    startFailure,
} from '@nexus/source/system/program/ProgramResult';
import { currentClock } from '@nexus/source/time/Clock';

// One stage as a pipeline runs it: its child, what it wrote to the streams the pipeline captures, and how it is ending.
interface PipelineStageRunInterface {
    readonly stage: ProgramStageInterface;
    readonly child: NodeChildProcess.ChildProcess;
    readonly started: ReturnType<typeof childStarted>;
    readonly exit: ReturnType<typeof childExited>;
    // Stops the stage as the pipeline's stopping says.
    readonly stop: ReturnType<typeof childStopper>;
    readonly captured: { readonly standardOutput: Uint8Array[]; readonly standardError: Uint8Array[] };
    // Settles once every stream the pipeline captures of this stage has closed.
    readonly capturedClosed: Promise<void>;
    timedOut: boolean;
    outputTooLarge: boolean;
    // Stopped by the caller.
    stopped: boolean;
    // Stopped by the pipeline because another stage failed, so a signal that ended it only follows from that one's.
    stoppedForAnother: boolean;
}

// What a stage answers: its result, and whether its failure only follows from another stage's.
interface PipelineStageEndingInterface {
    readonly result: ProgramResultType;
    readonly followed: boolean;
}

/*
 * Spawns one stage on the streams given, and keeps what it writes to each the pipeline captures, up to
 * maximumOutputBytes a stream. Past the bound, the stage is marked OutputTooLarge and passedBound is called to stop the
 * pipeline.
 */
function spawnStage(
    stage: ProgramStageInterface,
    stdio: NodeChildProcess.StdioOptions,
    environment: DictionaryType<string | undefined>,
    options: ProgramPipelineOptionsInterface,
    captures: { readonly standardOutput: boolean; readonly standardError: boolean },
    passedBound: () => void,
): PipelineStageRunInterface {
    const child = NodeChildProcess.spawn(stage.command, [...stage.commandArguments], {
        // Narrowed only here, where it crosses into Node's typings, as for run.
        env: environment as NodeJS.ProcessEnv,
        cwd: options.directory,
        stdio,
        detached: false,
    });
    const streams = [
        { name: 'standardOutput', stream: captures.standardOutput ? child.stdout : null },
        { name: 'standardError', stream: captures.standardError ? child.stderr : null },
    ] as const;
    const exit = childExited(child);
    const run: PipelineStageRunInterface = {
        stage,
        child,
        started: childStarted(child),
        exit,
        stop: childStopper(child, options.stopping, exit, true),
        captured: { standardOutput: [], standardError: [] },
        capturedClosed: streamsClosed(
            streams.map(function(entry) {
                return entry.stream;
            }),
        ),
        timedOut: false,
        outputTooLarge: false,
        stopped: false,
        stoppedForAnother: false,
    };
    const maximumOutputBytes = options.maximumOutputBytes ?? DefaultMaximumOutputBytes;
    for(const entry of streams) {
        let size = 0;
        entry.stream?.on('data', function(bytes: Uint8Array) {
            size += bytes.byteLength;
            if(size <= maximumOutputBytes) {
                run.captured[entry.name].push(bytes);
                return;
            }
            if(!run.outputTooLarge) {
                run.outputTooLarge = true;
                passedBound();
            }
        });
    }
    return run;
}

// How one stage ended, once it has exited and its captured streams have closed, or once it couldn't start.
async function stageEnding(
    run: PipelineStageRunInterface,
    options: ProgramPipelineOptionsInterface,
): Promise<PipelineStageEndingInterface> {
    const started = await run.started;
    if(started.outcome === 'Failure') {
        return { result: startFailure(run.stage.command, started.code, options.directory), followed: false };
    }
    const ending = await run.exit;
    await waitForChildProcessOutputToClose(
        run.capturedClosed,
        function() {
            run.child.stdout?.destroy();
            run.child.stderr?.destroy();
        },
        HeldOutputBoundMilliseconds,
    );
    const result = programResult(
        run.stage.command,
        {
            code: undefined,
            processIdentifier: started.processIdentifier,
            exitCode: ending.exitCode,
            signal: ending.signal,
            timedOut: run.timedOut,
            outputTooLarge: run.outputTooLarge,
            stopped: run.stopped,
        },
        { ...options, acceptedExitCodes: run.stage.acceptedExitCodes },
        {
            standardOutput: bytesToUtf8(concatenateBytes(run.captured.standardOutput)),
            standardError: bytesToUtf8(concatenateBytes(run.captured.standardError)),
        },
    );
    // A stage the pipeline stopped for another's failure, or one ended writing to a stage that had already gone, only
    // follows from another's failure.
    const followed =
        result.outcome === 'Failure' &&
        result.failure === 'EndedBySignal' &&
        (run.stoppedForAnother || result.signal === 'SIGPIPE');
    return { result, followed };
}

// A pipeline's answer from how each stage ended: Success when every stage succeeded, else the cause first.
function pipelineResult(endings: readonly PipelineStageEndingInterface[]): ProgramPipelineResultType {
    const stages = endings.map(function(ending) {
        return ending.result;
    });
    // cohere-disable-next-line nexus/correctness-require-used-outcome -- the last stage's output is the pipeline's whether that stage succeeded or not, and its outcome is read below with every other stage's
    const standardOutput = stages.at(-1)?.standardOutput ?? '';
    const failures = endings.flatMap(function(ending) {
        return ending.result.outcome === 'Failure' ? [{ failure: ending.result, followed: ending.followed }] : [];
    });
    const cause =
        failures.find(function(entry) {
            return !entry.followed;
        }) ?? failures[0];
    if(cause === undefined) {
        return { outcome: 'Success', standardOutput, stages };
    }
    const messages = [
        cause.failure.message,
        ...failures
            .filter(function(entry) {
                return entry !== cause;
            })
            .map(function(entry) {
                return entry.failure.message;
            }),
    ];
    return { outcome: 'Failure', failure: cause.failure.failure, message: messages.join('; '), standardOutput, stages };
}

// Runs the stages each reading the one before it, and answers every stage's result.
export async function runPipeline(
    stages: readonly ProgramStageInterface[],
    options: ProgramPipelineOptionsInterface,
): Promise<ProgramPipelineResultType> {
    if(stages.length === 0) {
        throw new RangeError('a pipeline needs at least one stage');
    }
    refuseInvalidOptions({ ...options, acceptedExitCodes: undefined });
    for(const stage of stages) {
        refuseInvalidExitCodes(stage.acceptedExitCodes);
    }
    const environment = programEnvironment(options);
    const runs: PipelineStageRunInterface[] = [];

    /*
     * Stops every stage still running, as stopping says, to the child each spawn started. A stage that has exited, or
     * never started, is sent nothing and keeps its own end.
     */
    const stopRunning = function(reason: 'TimedOut' | 'ForAnother' | 'ByCaller'): void {
        for(const run of runs) {
            if(!isRunning(run.child)) {
                continue;
            }
            run.timedOut ||= reason === 'TimedOut';
            run.stoppedForAnother ||= reason === 'ForAnother';
            run.stopped ||= reason === 'ByCaller';
            run.stop();
        }
    };

    /*
     * Every stage is spawned before any is awaited, so no stage can exit and have its output read away before the next
     * is given it. A stage that can't start says so at once, by having no process id, and the stages after it are never
     * spawned, since they would read from nothing. The pipeline's files are open while its stages are spawned, each
     * stage taking its own copy.
     */
    const spawned = spawnWithOutputs(
        outputDestination(options.standardOutput),
        outputDestination(options.standardError),
        function(lastOutputStdio, standardErrorStdio) {
            let previousOutput: NodeStream.Readable | null = null;
            for(const [index, stage] of stages.entries()) {
                const last = index === stages.length - 1;
                const run = spawnStage(
                    stage,
                    [previousOutput ?? inputStdio(options.input), last ? lastOutputStdio : 'pipe', standardErrorStdio],
                    environment,
                    options,
                    {
                        standardOutput: last && lastOutputStdio === 'pipe',
                        standardError: standardErrorStdio === 'pipe',
                    },
                    function() {
                        stopRunning('ForAnother');
                    },
                );
                /*
                 * The stage now holds its own copy of the pipe from the stage before, so this process's copy is let go.
                 * Were it kept, a stage whose reader ended would wait on a full pipe forever, rather than meet `SIGPIPE`
                 * as it does under a shell.
                 */
                previousOutput?.destroy();
                runs.push(run);
                if(run.child.pid === undefined) {
                    stopRunning('ForAnother');
                    break;
                }
                previousOutput = last ? null : run.child.stdout;
            }
        },
    );
    if(spawned.outcome === 'Failure') {
        const commands = stages.map(function(stage) {
            return stage.command;
        });
        return {
            outcome: 'Failure',
            failure: 'FileNotOpened',
            message: `cannot run ${commands.join(' | ')}: ${spawned.message}`,
            standardOutput: '',
            stages: [],
        };
    }

    const input = inputBytes(options.input);
    const firstStandardInput = runs[0]?.child.stdin;
    if(input !== undefined && firstStandardInput !== null && firstStandardInput !== undefined) {
        // A first stage that exits without reading all of its input ends this write with a broken pipe, which is no
        // failure of the stage's.
        firstStandardInput.on('error', function() {
            // Heard so that it does not crash this process, and otherwise let go.
        });
        firstStandardInput.end(input);
    }

    // Timed on the clock in effect.
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : currentClock().schedule(function() {
                  stopRunning('TimedOut');
              }, options.timeoutInMilliseconds);
    const stopByCaller = function(): void {
        stopRunning('ByCaller');
    };
    options.stop?.addEventListener('abort', stopByCaller, { once: true });
    if(options.stop?.aborted === true) {
        stopRunning('ByCaller');
    }

    try {
        return pipelineResult(
            await Promise.all(
                runs.map(function(run) {
                    return stageEnding(run, options);
                }),
            ),
        );
    }
    finally {
        timer?.cancel();
        options.stop?.removeEventListener('abort', stopByCaller);
    }
}
