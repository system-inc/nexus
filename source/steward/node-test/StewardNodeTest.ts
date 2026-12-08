/*
 * The steward's test kit for node:test, the house's one test engine: runs a step's test files under `node --test`, one
 * file to a run and a few runs at once, and writes what they did to the step's report. Each file is a unit
 * (Report.md, UnitEnded), each failed test a Failure saying how to rerun its file alone, and the step's tests are
 * counted under the three standard names, TestsPassed, TestsFailed and TestsSkipped (Report.md, Count), once, as the
 * kit ends. It reads each run through its own reporter (StewardNodeTestReporter.ts) rather than the text node:test
 * writes for people, which goes on to the step's standard error as it comes.
 *
 * A file runs alone because node:test names a case by where `test()` was called, which for a file written on nexus's
 * testing API is Test.ts, and runs files at once: a case read from a run of many files can't be told apart by its
 * file, and one read from a run of one file can.
 */

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';
import * as NodeUrl from 'node:url';

// Dependencies - Nexus
import { CountingSemaphore } from '@nexus/source/coordination/CountingSemaphore';
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { ToolResult } from '@nexus/source/steward/commands/StewardCommandTools';
import type { StewardNodeTestLineInterface } from '@nexus/source/steward/node-test/StewardNodeTestReporter';
import { StewardNodeTestLinePrefix } from '@nexus/source/steward/node-test/StewardNodeTestReporter';
import type { StepOutcomeType } from '@nexus/source/steward/report/StewardReportObjects';
import { StewardTestCountNames } from '@nexus/source/steward/report/StewardReportObjects';
import { decodeJson } from '@nexus/source/structured-text/json/Json';
import { isBoolean, isNumber, isObjectRecord, isString } from '@nexus/source/validation/Guard';

// The most Failures one step's tests write, so a run where everything broke still leaves room in its report.
export const NodeTestFailuresMost = 20;

// How to run a step's test files.
export interface NodeTestPlanInterface {
    // The test files, each a path relative to where the tests run, in the order their units are written.
    readonly files: readonly string[];
    // Node's own arguments before `--test`, such as `--import tsx`.
    readonly nodeArguments?: readonly string[];
    // node:test's arguments after `--test`, such as `--test-timeout=60000`.
    readonly testArguments?: readonly string[];
    // Set over the run's own variables for every file's run.
    readonly variables?: ReadonlyMap<string, string>;
    // Where the files run, relative to the tree under test with forward slashes. Absent is its root.
    readonly directory?: string;
    // How many files run at once. Absent is the machine's cores.
    readonly concurrency?: number;
    // Whether the files are the code under test, so built from the base they run in the candidate's tree
    // (StewardCommandContext.treeUnderTest). Absent is true.
    readonly underTest?: boolean;
}

// One test file as its run ended.
export interface NodeTestUnitInterface {
    readonly name: string;
    readonly outcome: StepOutcomeType;
    readonly seconds: number;
    readonly passed: number;
    readonly failed: number;
    readonly skipped: number;
}

// What runNodeTest ran: every file, in the plan's order, and the step's tests counted.
export interface NodeTestRanInterface {
    readonly units: readonly NodeTestUnitInterface[];
    readonly passed: number;
    readonly failed: number;
    readonly skipped: number;
}

// The reporter, as node loads it.
const reporterPath = NodeUrl.fileURLToPath(new URL('StewardNodeTestReporter.ts', import.meta.url));

// A line the reporter wrote, read back, or undefined for any other line.
function readLine(text: string): StewardNodeTestLineInterface | undefined {
    if(!text.startsWith(StewardNodeTestLinePrefix)) {
        return undefined;
    }
    const parsed = decodeJson(text.slice(StewardNodeTestLinePrefix.length), "the steward's node:test reporter line");
    if(parsed.outcome === 'Invalid') {
        return undefined;
    }
    if(
        !isObjectRecord(parsed.value) ||
        (parsed.value.ended !== 'Passed' && parsed.value.ended !== 'Failed') ||
        !isString(parsed.value.kind) ||
        !isString(parsed.value.name) ||
        !isNumber(parsed.value.nesting) ||
        !isBoolean(parsed.value.skipped) ||
        !isNumber(parsed.value.seconds)
    ) {
        return undefined;
    }
    return {
        ended: parsed.value.ended,
        kind: parsed.value.kind,
        name: parsed.value.name,
        nesting: parsed.value.nesting,
        skipped: parsed.value.skipped,
        seconds: parsed.value.seconds,
        ...(isString(parsed.value.message) ? { message: parsed.value.message } : {}),
    };
}

// A command line word as a person types it: in single quotes unless it holds only plain characters.
function shellWord(word: string): string {
    return /^[A-Za-z0-9._/:=@-]+$/u.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;
}

// One file's run, read: its unit and the failed tests it holds.
interface FileRanInterface {
    readonly unit: NodeTestUnitInterface;
    readonly failures: readonly { readonly test: string; readonly message: string }[];
    // The words of the error that failed the file outside any test, when node:test gave them.
    readonly fileMessage: string | undefined;
    readonly tool: ToolResult;
    readonly rerun: string;
}

// Runs one file under node:test and reads what its reporter wrote.
async function runFile(
    context: StewardCommandContext,
    plan: NodeTestPlanInterface,
    file: string,
): Promise<FileRanInterface> {
    const nodeArguments = plan.nodeArguments ?? [];
    const testArguments = plan.testArguments ?? [];
    const printed: Uint8Array[] = [];
    const tool = await context.runTool({
        name: 'node',
        arguments: [
            ...nodeArguments,
            '--test',
            `--test-reporter=${reporterPath}`,
            '--test-reporter-destination=stdout',
            '--test-reporter=spec',
            '--test-reporter-destination=stderr',
            ...testArguments,
            file,
        ],
        underTest: plan.underTest ?? true,
        standardOutput: {
            write: function(bytes: Uint8Array): void {
                printed.push(bytes);
            },
        },
        ...(plan.directory === undefined ? {} : { directory: plan.directory }),
        ...(plan.variables === undefined ? {} : { variables: plan.variables }),
    });
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    let seconds = 0;
    // Why the file failed outside any test, in its error's words, when it did.
    let fileMessage: string | undefined;
    const failures: { readonly test: string; readonly message: string }[] = [];
    for(const text of bytesToUtf8(concatenateBytes(printed)).split('\n')) {
        const line = readLine(text);
        if(line === undefined) {
            continue;
        }
        if(line.nesting === 0) {
            seconds += line.seconds;
        }
        // node:test reports the file itself as a test at its top, named by its path: no test of the file's own.
        const isFile = line.nesting === 0 && line.name === file;
        if(isFile && line.ended === 'Failed') {
            fileMessage = line.message;
        }
        if(isFile || line.kind !== 'test') {
            continue;
        }
        if(line.ended === 'Failed') {
            failed++;
            failures.push({ test: line.name, message: line.message ?? `${line.name} failed` });
        }
        else if(line.skipped) {
            skipped++;
        }
        else {
            passed++;
        }
    }
    // A file that failed outside any test, a module that throws as it loads, or that ran no test, judged nothing it can
    // name: its exit says which.
    let outcome: StepOutcomeType = 'Passed';
    if(failed > 0 || tool.failed()) {
        outcome = 'Failed';
    }
    else if(passed === 0) {
        outcome = 'Skipped';
    }
    const rerun = ['node', ...nodeArguments, '--test', ...testArguments, file].map(shellWord).join(' ');
    return {
        unit: { name: file, outcome, seconds: Math.round(seconds * 1000) / 1000, passed, failed, skipped },
        failures,
        fileMessage,
        tool,
        rerun,
    };
}

/*
 * Runs the plan's files under node:test, at most plan.concurrency at once, and writes each file's unit in the plan's
 * order once every file has run, then a Failure for each failed test, up to NodeTestFailuresMost, and one for a file
 * that failed outside any test, then the step's three standard counts. A Failure fails the step whatever it returns,
 * so a red run needs nothing more from the step. It answers what ran. runTool's refusals and stops propagate: node not
 * on the path refuses the run, and the command's deadline stops it.
 */
export async function runNodeTest(
    context: StewardCommandContext,
    plan: NodeTestPlanInterface,
): Promise<NodeTestRanInterface> {
    const semaphore = new CountingSemaphore(
        Math.max(1, plan.concurrency ?? NodeOperatingSystem.availableParallelism()),
    );
    const ran = await Promise.all(
        plan.files.map(async function(file) {
            await semaphore.acquire();
            try {
                return await runFile(context, plan, file);
            }
            finally {
                semaphore.release();
            }
        }),
    );
    let failuresWritten = 0;
    for(const file of ran) {
        context.unit({ name: file.unit.name, outcome: file.unit.outcome, seconds: file.unit.seconds });
    }
    for(const file of ran) {
        if(file.unit.outcome !== 'Failed') {
            continue;
        }
        if(file.failures.length === 0 && failuresWritten < NodeTestFailuresMost) {
            failuresWritten++;
            const lines = file.tool.lines();
            context.failure({
                where: file.unit.name,
                file: file.unit.name,
                message: `${file.unit.name} failed outside any test: ${file.fileMessage ?? `node exited ${String(file.tool.exitCode)}`}`,
                ...(lines === undefined ? {} : { lines }),
                rerun: file.rerun,
            });
        }
        for(const failure of file.failures) {
            if(failuresWritten >= NodeTestFailuresMost) {
                break;
            }
            failuresWritten++;
            context.failure({
                where: file.unit.name,
                test: failure.test,
                file: file.unit.name,
                message: failure.message,
                rerun: file.rerun,
            });
        }
    }
    const passed = ran.reduce((sum, file) => sum + file.unit.passed, 0);
    const failed = ran.reduce((sum, file) => sum + file.unit.failed, 0);
    const skipped = ran.reduce((sum, file) => sum + file.unit.skipped, 0);
    context.count(StewardTestCountNames.passed, passed);
    context.count(StewardTestCountNames.failed, failed);
    context.count(StewardTestCountNames.skipped, skipped);
    return { units: ran.map((file) => file.unit), passed, failed, skipped };
}
