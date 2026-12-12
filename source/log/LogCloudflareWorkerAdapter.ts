/*
 * The log as a Cloudflare Worker speaks it, the Log the Worker's environment hands in: each call is one envelope, one
 * line of JSON, said through the console method Base's tail reader keys on: an error through console.error, a warning
 * through console.warn, information and debug through console.log. Base's reader writes them as System Log rows.
 *
 * The envelope, Kirk's design (Dec 11), in this order:
 * - log: facts about the line itself. version is the envelope's shape, 1, and the log object's presence marks a line
 *   as an envelope. loggedAt is when the Worker wrote it, by its own clock (a Worker's clock moves only across I/O, so
 *   inside pure computation it is coarse). worker, release and requestId come from the facts the call was said under
 *   (Log.with), or from the adapter's options when the call names none: requestId is shared by every line of one
 *   request, so one failure's story can be followed across modules.
 * - level: Error, Warning, Information or Debug.
 * - source: the module that spoke, from the call's facts.
 * - identifier: the declared name of what is reported, the first string value, as Base passes its identifier first;
 *   with no string, the error's own declared identifier, then its name.
 * - data: the other values, one plain object as it is, any more as { values }.
 * - message and stack: the error's, when one was given, cut to 2000 and 8000 characters.
 * A field with nothing to say is left out.
 *
 * The log is how a failure is told, so it never throws, whatever it is handed: every read off a value the caller gave
 * is guarded, since a getter can throw and a revoked Proxy throws even on instanceof, and data JSON can't write (a
 * bigint, a value inside itself) is named unwritable rather than lost with the line. What a read threw is told on a
 * line of its own (see readSafely).
 *
 * leastLevel is the least severe level said; a Worker in Staging or Production passes 'Information' so its debug lines
 * cost nothing, as Base's setBaseLogEnvironment does.
 */

// Dependencies - Nexus
import { reportIfBug } from '@nexus/source/errors/BugReport';
import { Log, type LogAdapterInterface, type LogContextInterface, type LogLevelType } from '@nexus/source/log/Log';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Clock } from '@nexus/source/time/Clock';

// The envelope's shape, which a reader checks before it reads the rest.
export const LogCloudflareWorkerEnvelopeVersion = 1;

// The longest message and stack an envelope carries, Base's, so one line can't use up the trace's shared budget.
const maximumMessageLength = 2000;
const maximumStackLength = 8000;

/*
 * How severe each level is, the most severe least, kept here rather than read from Log.ts: the Worker's environment
 * makes its adapter as it loads, which a bundle does inside the cycle Environment.ts and the capabilities make.
 */
const levelSeverities: Readonly<Record<LogLevelType, number>> = {
    Error: 0,
    Warning: 1,
    Information: 2,
    Debug: 3,
};

// Facts about the line itself, a fact with nothing to say left out.
export interface LogCloudflareWorkerEnvelopeFactsInterface {
    readonly version: typeof LogCloudflareWorkerEnvelopeVersion;
    // When the Worker wrote the line, by its own clock, in ISO 8601.
    readonly loggedAt: string;
    readonly worker?: string;
    readonly release?: string;
    readonly requestId?: string;
}

// One call as Base's reader reads it, every field a plain value, a field with nothing to say left out.
export interface LogCloudflareWorkerEnvelopeInterface {
    readonly log: LogCloudflareWorkerEnvelopeFactsInterface;
    readonly level: LogLevelType;
    readonly source?: string;
    readonly identifier: string;
    readonly data?: Readonly<Record<string, unknown>>;
    readonly message?: string;
    readonly stack?: string;
}

/*
 * The facts every line carries unless the call names its own, as a Worker knows them when it makes its log (its name
 * and release), and the least severe level said.
 */
export interface LogCloudflareWorkerOptionsInterface extends LogContextInterface {
    // The least severe level said; anything less severe is dropped. Absent is 'Debug', every level.
    readonly leastLevel?: LogLevelType;
}

/*
 * Reads something off a value the caller handed in, answering undefined where the read throws: a getter that throws,
 * a revoked Proxy, which throws even on instanceof, or data JSON can't write. A log that threw would lose the line and
 * break the catch that called it, so the line goes on without what couldn't be read, and what the read threw is told
 * as what it is, a bug reported as one, anything else as a warning. Either is a new line about an error the read made
 * itself, which reads cleanly, so telling it never comes back here for the value that threw.
 */
function readSafely<Value>(read: () => Value): Value | undefined {
    try {
        return read();
    }
    catch(error) {
        if(reportIfBug(error, 'reading a value handed to the Worker log')) {
            return undefined;
        }
        Log.warning('LogValueUnreadable', error);
        return undefined;
    }
}

// Whether value is an Error, read safely.
function isError(value: unknown): value is Error {
    return (
        readSafely(function() {
            return value instanceof Error;
        }) === true
    );
}

// Text read safely off an error, or undefined where it isn't text or the read throws.
function textOf(read: () => unknown): string | undefined {
    const value = readSafely(read);
    return typeof value === 'string' ? value : undefined;
}

// Whether value is an object made as a plain literal is, which goes into data as it is, read safely.
function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
    if(typeof value !== 'object' || value === null) {
        return false;
    }
    const prototype = readSafely(function() {
        return Reflect.getPrototypeOf(value);
    });
    return prototype === Object.prototype || prototype === null;
}

// The other values as data: nothing, or a lone null, is none; one plain object is itself; anything else is { values }.
function dataOf(rest: readonly unknown[]): Readonly<Record<string, unknown>> | undefined {
    if(rest.length === 0 || (rest.length === 1 && (rest[0] === null || rest[0] === undefined))) {
        return undefined;
    }
    if(rest.length === 1 && isPlainObject(rest[0])) {
        return rest[0];
    }
    return { values: rest };
}

/**
 * The envelope one call makes: the first string value is what is reported, the first Error gives the message and stack,
 * and the rest goes in data, under the facts the call was said under.
 *
 * @param level The level the call was said at.
 * @param values The values it was given.
 * @param context The facts it was said under.
 * @param loggedAt When it was written, in ISO 8601.
 */
export function logCloudflareWorkerEnvelope(
    level: LogLevelType,
    values: readonly unknown[],
    context: LogContextInterface,
    loggedAt: string,
): LogCloudflareWorkerEnvelopeInterface {
    const textIndex = values.findIndex(function(value) {
        return typeof value === 'string';
    });
    const errorIndex = values.findIndex(isError);
    const text = values[textIndex];
    const errorValue = values[errorIndex];
    const error = isError(errorValue) ? errorValue : undefined;
    const data = dataOf(
        values.filter(function(value, index) {
            return index !== textIndex && index !== errorIndex;
        }),
    );
    const message = textOf(function() {
        return error?.message;
    });
    const stack = textOf(function() {
        return error?.stack;
    });
    const identifier =
        (typeof text === 'string' ? text.slice(0, maximumMessageLength) : undefined) ??
        textOf(function() {
            return error === undefined ? undefined : Reflect.get(error, 'identifier');
        }) ??
        textOf(function() {
            return error?.name;
        }) ??
        'Log';
    return {
        log: {
            version: LogCloudflareWorkerEnvelopeVersion,
            loggedAt,
            ...(context.worker === undefined ? {} : { worker: context.worker }),
            ...(context.release === undefined ? {} : { release: context.release }),
            ...(context.requestId === undefined ? {} : { requestId: context.requestId }),
        },
        level,
        ...(context.source === undefined ? {} : { source: context.source }),
        identifier,
        ...(data === undefined ? {} : { data }),
        ...(message === undefined ? {} : { message: message.slice(0, maximumMessageLength) }),
        ...(stack === undefined ? {} : { stack: stack.slice(0, maximumStackLength) }),
    };
}

/*
 * The envelope as one line of JSON. Its data is the caller's, which JSON can refuse (a bigint, a value inside itself,
 * a toJSON that throws), so an envelope refused is written again with its data named unwritable, every other field
 * being text the envelope made, rather than the line lost.
 */
export function encodeLogCloudflareWorkerEnvelope(envelope: LogCloudflareWorkerEnvelopeInterface): string {
    return (
        readSafely(function() {
            return encodeJson(envelope);
        }) ?? encodeJson({ ...envelope, data: { unwritable: "the line's data could not be written as JSON" } })
    );
}

// Hands a line to the console method Base's reader keys each level on, reading the method as it says, so a console the
// runtime or a test replaces after this loads is the one said to.
const consoleSays: Readonly<Record<LogLevelType, (line: string) => void>> = {
    Error: function(line) {
        console.error(line);
    },
    Warning: function(line) {
        console.warn(line);
    },
    Information: function(line) {
        console.log(line);
    },
    Debug: function(line) {
        console.log(line);
    },
};

/**
 * A Worker's log, each call one envelope through the console method Base's reader keys on, its facts the call's over
 * the options'.
 *
 * @example
 * const log = logCloudflareWorkerAdapter({ worker: 'api', release, leastLevel: 'Information' });
 */
export function logCloudflareWorkerAdapter(options: LogCloudflareWorkerOptionsInterface = {}): LogAdapterInterface {
    const leastSeverity = levelSeverities[options.leastLevel ?? 'Debug'];
    return {
        say: function(level, values, context) {
            // A level less severe than the least said is dropped.
            if(levelSeverities[level] > leastSeverity) {
                return;
            }
            const envelope = logCloudflareWorkerEnvelope(
                level,
                values,
                { ...options, ...context },
                Clock.nowAsDate().toISOString(),
            );
            consoleSays[level](encodeLogCloudflareWorkerEnvelope(envelope));
        },
    };
}

// The Worker's log the environment hands in, every level said; a Worker's facts reach each line through Log.with.
export const LogCloudflareWorkerAdapter: LogAdapterInterface = logCloudflareWorkerAdapter();
