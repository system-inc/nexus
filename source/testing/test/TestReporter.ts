/*
 * A node:test reporter that writes what a test run judged as JSON lines a steward reads without parsing any test
 * output: a UnitEnded for each test file, a Failure for each test or file that failed, and the run's Counts at its end.
 * Each line is shaped as the steward report object of the same type, less the step, which the steward that ran the
 * tests adds. Paths are relative to where the run started, with forward slashes.
 *
 * It imports only Node's own modules: node:test loads a reporter before any path alias a loader adds can resolve.
 *
 * Name it beside a reporter for people, each with its destination:
 *     node --import tsx --test --test-reporter=spec --test-reporter-destination=stdout \
 *         --test-reporter=./source/testing/test/TestReporter.ts --test-reporter-destination=<file> <test files>
 */

// Dependencies - Node
import * as NodePath from 'node:path';

// The most stack lines a Failure keeps, the last of them, as the steward's writer keeps a Failure's lines.
const failureLineLimit = 30;

// The name of the group Test.ts runs a group's concurrent cases in, after its sequential ones. It is machinery, not a
// name a person gave, so a case's path leaves it out.
export const TestConcurrentCasesName = 'the cases that run at once';

// A field of an event's data, read without assuming the data's shape.
function field(value: unknown, name: string): unknown {
    if(typeof value !== 'object' || value === null) {
        return undefined;
    }
    return Reflect.get(value, name);
}

function numberField(value: unknown, name: string): number | undefined {
    const found = field(value, name);
    return typeof found === 'number' ? found : undefined;
}

function stringField(value: unknown, name: string): string | undefined {
    const found = field(value, name);
    return typeof found === 'string' ? found : undefined;
}

// A path relative to where the run started, with forward slashes.
function relativePath(path: string): string {
    // cohere-disable-next-line nexus/correctness-require-working-directory -- the reporter runs inside node:test's own reporter, where no environment may have been entered
    return NodePath.relative(process.cwd(), path).split(NodePath.sep).join('/');
}

function line(object: Readonly<Record<string, unknown>>): string {
    return `${JSON.stringify(object)}\n`;
}

// Regular expression text matching exactly the given text.
function escapedPattern(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

// The frame of a stack where the failure happened in the project's own code: the first that is neither Node's own, a
// dependency's, nor this testing module's or the assertions', which every test is registered and every assertion fails
// through.
function failedAt(stack: string | undefined): { readonly file: string; readonly line: number } | undefined {
    for(const frame of stack?.split('\n') ?? []) {
        const location = /(?:\(|at )((?:file:\/\/)?\/[^():]+):(\d+):\d+\)?\s*$/u.exec(frame);
        const path = location?.[1];
        const lineNumber = location?.[2];
        if(path === undefined || lineNumber === undefined) {
            continue;
        }
        if(
            path.includes('/node_modules/') ||
            /\/source\/testing\/Test[A-Za-z]*\.ts$/u.test(path) ||
            path.endsWith('/source/errors/Assert.ts')
        ) {
            continue;
        }
        return { file: relativePath(path.replace(/^file:\/\//u, '')), line: Number(lineNumber) };
    }
    return undefined;
}

// A Failure waiting for its file's summary, which names the file it ran in.
interface PendingFailureInterface {
    readonly test?: string;
    readonly message: string;
    readonly stack?: string;
    // The test's own name, the last of the names on its path, for a rerun of it alone.
    readonly leafName?: string;
}

// The Failure for one failed test or file, the file's own when names is empty, or undefined for a failure that only says a test inside it failed, which
// that test's own Failure already says.
function pendingFailure(data: unknown, names: readonly string[]): PendingFailureInterface | undefined {
    const details = field(data, 'details');
    const error = field(details, 'error');
    if(stringField(error, 'failureType') === 'subtestsFailed') {
        return undefined;
    }
    const cause = field(error, 'cause');
    const thrown = typeof cause === 'object' && cause !== null ? cause : error;
    const message = stringField(thrown, 'message') ?? stringField(error, 'message') ?? 'the test failed';
    const stack = stringField(thrown, 'stack');
    if(names.length === 0) {
        return { message, ...(stack !== undefined ? { stack } : {}) };
    }
    const leafName = names.at(-1);
    return {
        test: names.join(' › '),
        message,
        ...(stack !== undefined ? { stack } : {}),
        ...(leafName !== undefined ? { leafName } : {}),
    };
}

// The Failure line for a pending failure, now that the file it ran in is known.
function failureLine(failure: PendingFailureInterface, unit: string): string {
    const location = failedAt(failure.stack);
    const lines = failure.stack?.split('\n').slice(-failureLineLimit);
    const nameFilter =
        failure.leafName === undefined ? [] : [`--test-name-pattern=${escapedPattern(failure.leafName)}`];
    return line({
        type: 'Failure',
        where: unit,
        ...(failure.test !== undefined ? { test: failure.test } : {}),
        file: location?.file ?? unit,
        ...(location !== undefined ? { line: location.line } : {}),
        message: failure.message,
        ...(lines !== undefined ? { lines } : {}),
        rerun: ['node', '--import', 'tsx', '--test', ...nameFilter, unit].join(' '),
    });
}

// Whether a failure is a file's that failed to run at all: one at depth 0 named for its own file, failed in its code
// rather than in a hook, with nothing thrown that reached the runner.
function isFileThatFailedToRun(data: unknown): boolean {
    const name = stringField(data, 'name');
    const error = field(field(data, 'details'), 'error');
    return (
        numberField(data, 'nesting') === 0 &&
        name !== undefined &&
        name === stringField(data, 'file') &&
        stringField(error, 'failureType') === 'testCodeFailure' &&
        stringField(field(error, 'cause'), 'message') === undefined
    );
}

// The reporter: reads node:test's events and writes the lines above. node:test reports each file's tests together and
// ends them with the file's summary, which is what names the file: the events of a test carry the place it was
// registered, which is this testing module for every test.
export default async function* testReporter(events: AsyncIterable<unknown>): AsyncGenerator<string> {
    // The names of the tests and describes started in the file being reported, by depth, so a failure names its path.
    const names: string[] = [];
    let pending: PendingFailureInterface[] = [];
    // What each file wrote to its standard error, the last lines of it, read only when the file failed to run at all.
    const standardErrorByFile = new Map<string, string[]>();
    for await(const event of events) {
        const type = stringField(event, 'type');
        const data = field(event, 'data');
        const nesting = numberField(data, 'nesting') ?? 0;
        const name = stringField(data, 'name') ?? '';
        if(type === 'test:start') {
            names.length = nesting;
            names.push(name);
        }
        else if(type === 'test:stderr') {
            const file = stringField(data, 'file');
            const message = stringField(data, 'message');
            if(file !== undefined && message !== undefined) {
                const lines = standardErrorByFile.get(file) ?? [];
                lines.push(...message.replace(/\n$/u, '').split('\n'));
                standardErrorByFile.set(file, lines.slice(-failureLineLimit));
            }
        }
        else if(type === 'test:pass' && nesting === 0 && name !== '' && name === stringField(data, 'file')) {
            // A file that ran no test at all is reported as one passing test named for the file, with no summary of its
            // own. It judged nothing, so it fails here.
            const unit = relativePath(name);
            yield line({ type: 'UnitEnded', name: unit, outcome: 'Failed', seconds: 0 });
            yield line({
                type: 'Failure',
                where: unit,
                file: unit,
                message: 'the file holds no test, so it judged nothing',
                rerun: ['node', '--import', 'tsx', '--test', unit].join(' '),
            });
            pending = [];
            names.length = 0;
        }
        else if(type === 'test:fail' && isFileThatFailedToRun(data)) {
            // The file itself failed to run, so it has no summary: it threw as it loaded, or its process ended on its
            // own. What it wrote to standard error says why.
            const unit = relativePath(name);
            const lines = standardErrorByFile.get(name) ?? [];
            const thrown = lines.find(function(standardErrorLine) {
                return /^[A-Za-z]*Error\b/u.test(standardErrorLine);
            });
            yield line({ type: 'UnitEnded', name: unit, outcome: 'Failed', seconds: 0 });
            for(const failure of pending) {
                yield failureLine(failure, unit);
            }
            yield line({
                type: 'Failure',
                where: unit,
                file: unit,
                message: `the file failed to run: ${thrown ?? 'it ended before its tests did'}`,
                ...(lines.length > 0 ? { lines } : {}),
                rerun: ['node', '--import', 'tsx', '--test', unit].join(' '),
            });
            pending = [];
            names.length = 0;
        }
        else if(type === 'test:fail') {
            // A failure at depth 0 named by an absolute path is the file's own: a hook outside every test, such as the
            // seal, or a file that failed to load.
            const isFileFailure = nesting === 0 && NodePath.isAbsolute(name);
            const path = names.slice(0, nesting + 1).filter(function(pathName) {
                return pathName !== TestConcurrentCasesName;
            });
            const failure = pendingFailure(data, isFileFailure ? [] : path);
            if(failure !== undefined) {
                pending.push(failure);
            }
        }
        else if(type === 'test:summary') {
            const counts = field(data, 'counts');
            const tests = numberField(counts, 'tests') ?? 0;
            const failed = numberField(counts, 'failed') ?? 0;
            const cancelled = numberField(counts, 'cancelled') ?? 0;
            const skipped = numberField(counts, 'skipped') ?? 0;
            const file = stringField(data, 'file');
            if(file !== undefined) {
                const unit = relativePath(file);
                const success = field(data, 'success') === true;
                const seconds = (numberField(data, 'duration_ms') ?? 0) / 1000;
                // The file's summary can say success when only its own after hook failed, the seal among them, so a
                // failure the file reported fails it whatever its summary says.
                // A file that ran no test judged nothing, whether or not it imported the testing module, which is
                // what fails such a file on its own.
                if(tests === 0) {
                    pending.push({ message: 'the file holds no test, so it judged nothing' });
                }
                const failedAny = !success || failed > 0 || cancelled > 0 || pending.length > 0;
                const outcome = failedAny ? 'Failed' : tests === skipped ? 'Skipped' : 'Passed';
                yield line({ type: 'UnitEnded', name: unit, outcome, seconds });
                for(const failure of pending) {
                    yield failureLine(failure, unit);
                }
                pending = [];
                names.length = 0;
            }
            else {
                yield line({ type: 'Count', name: 'tests', value: tests });
                yield line({ type: 'Count', name: 'failed', value: failed + cancelled });
                yield line({ type: 'Count', name: 'skipped', value: skipped });
            }
        }
    }
}
