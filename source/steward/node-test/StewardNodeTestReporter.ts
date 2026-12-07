/*
 * The node:test reporter the steward's node:test kit hands `node --test` (StewardNodeTest.ts): each test or group that
 * ends becomes one line on its destination, StewardNodeTestLinePrefix and then a JSON object saying how it ended, so the
 * kit reads the run from what node:test reported rather than from text written for people. It imports nothing and uses
 * only TypeScript that erases to JavaScript, so node loads it with tsx or without.
 */

// What starts every line this reporter writes, so a line any other writer puts on the same stream is passed over.
export const StewardNodeTestLinePrefix = 'steward-node-test: ';

// One line, as the kit reads it back.
export interface StewardNodeTestLineInterface {
    readonly ended: 'Passed' | 'Failed';
    // `test` for a test, `suite` for a group of them.
    readonly kind: string;
    readonly name: string;
    // How deep it sits: 0 for one at a file's top.
    readonly nesting: number;
    // Whether it was skipped, or marked todo, rather than run to an end.
    readonly skipped: boolean;
    readonly seconds: number;
    // Why it failed, in the words of the error that failed it.
    readonly message?: string;
}

// The part of a node:test event this reporter reads.
interface ReportedEventInterface {
    readonly type: string;
    readonly data?: {
        readonly name?: unknown;
        readonly nesting?: unknown;
        readonly skip?: unknown;
        readonly todo?: unknown;
        readonly details?: {
            readonly type?: unknown;
            readonly duration_ms?: unknown;
            readonly error?: unknown;
        };
    };
}

// The message of the error that failed a test: node:test wraps the test's own error as its cause.
function failureMessage(error: unknown): string | undefined {
    if(!(error instanceof Error)) {
        return undefined;
    }
    return error.cause instanceof Error ? error.cause.message : error.message;
}

export default async function* stewardNodeTestReporter(
    source: AsyncIterable<ReportedEventInterface>,
): AsyncGenerator<string> {
    for await(const event of source) {
        if(event.type !== 'test:pass' && event.type !== 'test:fail') {
            continue;
        }
        const data = event.data ?? {};
        const duration = data.details?.duration_ms;
        const message = event.type === 'test:fail' ? failureMessage(data.details?.error) : undefined;
        const line: StewardNodeTestLineInterface = {
            ended: event.type === 'test:pass' ? 'Passed' : 'Failed',
            kind: typeof data.details?.type === 'string' ? data.details.type : 'test',
            name: typeof data.name === 'string' ? data.name : '',
            nesting: typeof data.nesting === 'number' ? data.nesting : 0,
            skipped:
                (data.skip !== undefined && data.skip !== false) || (data.todo !== undefined && data.todo !== false),
            seconds: typeof duration === 'number' ? duration / 1000 : 0,
            ...(message === undefined ? {} : { message }),
        };
        yield `${StewardNodeTestLinePrefix}${JSON.stringify(line)}\n`;
    }
}
