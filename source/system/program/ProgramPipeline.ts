/*
 * Run a pipeline over the adapter in effect's startProcess, including its input, output and individual stage failures.
 * The world joins each stage to the next (an input of { outputOf }), so on a machine the operating system's own pipes
 * carry the bytes between stages, and none pass through this process.
 */

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { waitForChildProcessOutputToClose } from '@nexus/source/system/ChildProcessOutput';
import type { ProgramAdapterInterface } from '@nexus/source/system/Program';
import {
    HeldOutputBoundMilliseconds,
    type ProgramPipelineOptionsInterface,
    type ProgramPipelineResultType,
    type ProgramProcessInputType,
    type ProgramProcessInterface,
    type ProgramProcessOutputType,
    type ProgramResultType,
    type ProgramStageInterface,
} from '@nexus/source/system/ProgramTypes';
import {
    DefaultMaximumOutputBytes,
    programResult,
    refuseInvalidExitCodes,
    refuseInvalidOptions,
    startFailure,
} from '@nexus/source/system/program/ProgramResult';
import {
    holdUntilExit,
    inputBytes,
    outputDestination,
    processInput,
    processStopper,
    programEnvironment,
    readEach,
    streamsClosed,
    withOutputs,
    writeInputAndEnd,
} from '@nexus/source/system/program/ProgramStart';
import { Clock } from '@nexus/source/time/Clock';

// One stage as a pipeline runs it: its process, what it wrote to the streams the pipeline captures, and how it is ending.
interface PipelineStageRunInterface {
    readonly stage: ProgramStageInterface;
    readonly child: ProgramProcessInterface;
    // Stops the stage as the pipeline's stopping says.
    readonly stop: ReturnType<typeof processStopper>;
    readonly captured: { readonly standardOutput: Uint8Array[]; readonly standardError: Uint8Array[] };
    // The streams the pipeline captures of this stage, each read here.
    readonly capturedStreams: readonly ('standardOutput' | 'standardError')[];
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

// The streams of one stage as the pipeline asks the world for them.
interface PipelineStageStreamsInterface {
    readonly input: ProgramProcessInputType;
    readonly standardOutput: ProgramProcessOutputType;
    readonly standardError: ProgramProcessOutputType;
}

/*
 * Starts one stage on the streams given, and keeps what it writes to each the pipeline captures, up to
 * maximumOutputBytes a stream. Past the bound, the stage is marked OutputTooLarge and passedBound is called to stop the
 * pipeline.
 */
function startStage(
    program: ProgramAdapterInterface,
    stage: ProgramStageInterface,
    streams: PipelineStageStreamsInterface,
    environment: DictionaryType<string | undefined>,
    options: ProgramPipelineOptionsInterface,
    captures: { readonly standardOutput: boolean; readonly standardError: boolean },
    passedBound: () => void,
): PipelineStageRunInterface {
    const child = program.startProcess({
        command: stage.command,
        commandArguments: stage.commandArguments,
        environment,
        directory: options.directory,
        input: streams.input,
        standardOutput: streams.standardOutput,
        standardError: streams.standardError,
        startNewSession: false,
    });
    const capturedStreams = (['standardOutput', 'standardError'] as const).filter(function(name) {
        return captures[name];
    });
    const run: PipelineStageRunInterface = {
        stage,
        child,
        stop: processStopper(child, options.stopping, true),
        captured: { standardOutput: [], standardError: [] },
        capturedStreams,
        timedOut: false,
        outputTooLarge: false,
        stopped: false,
        stoppedForAnother: false,
    };
    const maximumOutputBytes = options.maximumOutputBytes ?? DefaultMaximumOutputBytes;
    for(const name of capturedStreams) {
        let size = 0;
        void readEach(child[name], function(bytes) {
            size += bytes.byteLength;
            if(size <= maximumOutputBytes) {
                run.captured[name].push(bytes);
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
    const started = await run.child.started;
    if(started.outcome === 'Failure') {
        return { result: startFailure(run.stage.command, started, options.directory), followed: false };
    }
    holdUntilExit(run.child, run.stop, true);
    const ending = await run.child.exited;
    const capturedStreams = run.capturedStreams.map(function(name) {
        return run.child[name];
    });
    await waitForChildProcessOutputToClose(
        streamsClosed(capturedStreams),
        function() {
            for(const stream of capturedStreams) {
                stream?.stopReading();
            }
        },
        HeldOutputBoundMilliseconds,
    );
    const result = programResult(
        run.stage.command,
        {
            error: undefined,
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
    program: ProgramAdapterInterface,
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
     * Stops every stage still running, as stopping says, through the handle each start gave. A stage that has exited,
     * or never started, is sent nothing and keeps its own end.
     */
    const stopRunning = function(reason: 'TimedOut' | 'ForAnother' | 'ByCaller'): void {
        for(const run of runs) {
            if(!run.child.isRunning()) {
                continue;
            }
            run.timedOut ||= reason === 'TimedOut';
            run.stoppedForAnother ||= reason === 'ForAnother';
            run.stopped ||= reason === 'ByCaller';
            run.stop();
        }
    };

    /*
     * Every stage is started before any is awaited, so no stage can exit and have its output read away before the next
     * is given it. A stage that can't start says so at once, by having no process id, and the stages after it are never
     * started, since they would read from nothing. The pipeline's files are open while its stages are started, each
     * stage taking its own copy, so stages that write one file share one opening and never write over each other.
     */
    const startedStages = withOutputs(
        outputDestination(options.standardOutput),
        outputDestination(options.standardError),
        function(lastOutput, standardError) {
            let previous: ProgramProcessInterface | undefined;
            for(const [index, stage] of stages.entries()) {
                const last = index === stages.length - 1;
                const run = startStage(
                    program,
                    stage,
                    {
                        input: previous === undefined ? processInput(options.input) : { outputOf: previous },
                        standardOutput: last ? lastOutput : 'Pipe',
                        standardError,
                    },
                    environment,
                    options,
                    { standardOutput: last && lastOutput === 'Pipe', standardError: standardError === 'Pipe' },
                    function() {
                        stopRunning('ForAnother');
                    },
                );
                runs.push(run);
                if(run.child.processIdentifier === undefined) {
                    stopRunning('ForAnother');
                    break;
                }
                previous = run.child;
            }
        },
    );
    if(startedStages.outcome === 'Failure') {
        const commands = stages.map(function(stage) {
            return stage.command;
        });
        return {
            outcome: 'Failure',
            failure: 'FileNotOpened',
            message: `cannot run ${commands.join(' | ')}: ${startedStages.message}`,
            standardOutput: '',
            stages: [],
        };
    }

    const input = inputBytes(options.input);
    if(input !== undefined) {
        writeInputAndEnd(runs[0]?.child.input, input);
    }

    // Timed on the clock in effect.
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : Clock.schedule(function() {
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
