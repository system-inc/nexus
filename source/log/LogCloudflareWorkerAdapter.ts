/*
 * The log as a Cloudflare Worker speaks it, the Log the Worker's environment hands in: each call is one envelope in
 * Base's shape, `base:log/1`, said through the console method Base's tail consumer keys on. An error goes to
 * console.error and becomes an Error row, a warning to console.warn and becomes a Warning row, and information and
 * debug to console.log, which the consumer leaves out on purpose, so a warning is never read as an error and chatter
 * never becomes a row.
 *
 * The envelope is plain values, since an Error doesn't survive serialization (its message and stack aren't enumerable):
 * - identifier: what the caller is reporting, the first string value, as Base's log passes its identifier first.
 * - message: the error's message when an Error was given, otherwise the first string value, cut to 2000 characters.
 * - stackTrace, errorName and errorIdentifier: read off the first Error given, the stack cut to 8000 characters.
 * - data: the other values, one plain object or nothing as it is, any more as { values }.
 * The first string is the identifier, and the message is the Error's own when one is given, rather than the first
 * string in both, because Base's envelope means it that way: its identifier names what the caller reports and its
 * message is what the error said. So Base's log (libraries/base/source/foundation/log/BaseLog.ts in api-phi-health) can
 * keep its typed API and hand Log.error(identifier, data, error) the same arguments, its rows unchanged.
 *
 * leastLevel is the least severe level said; a Worker in Staging or Production passes 'Information' so its debug lines
 * cost nothing, as Base's setBaseLogEnvironment does.
 */

// Dependencies - Nexus
import type { LogAdapterInterface, LogLevelType } from '@nexus/source/log/Log';

// The marker every envelope carries, Base's, so its consumer finds these lines among everything else a Worker printed.
export const LogCloudflareWorkerEnvelopeMarker = 'base:log/1';

// The longest message and stack an envelope carries, Base's, so one line can't use up the trace's shared budget.
const maximumMessageLength = 2000;
const maximumStackTraceLength = 8000;

// A level as Base's envelope spells it, which its consumer reads.
export type LogCloudflareWorkerEnvelopeLevelType = 'error' | 'warning' | 'information' | 'debug';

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

const envelopeLevels: Readonly<Record<LogLevelType, LogCloudflareWorkerEnvelopeLevelType>> = {
    Error: 'error',
    Warning: 'warning',
    Information: 'information',
    Debug: 'debug',
};

// One call as Base's consumer reads it, every field a plain value.
export interface LogCloudflareWorkerEnvelopeInterface {
    readonly marker: typeof LogCloudflareWorkerEnvelopeMarker;
    readonly source: string;
    readonly identifier: string;
    readonly level: LogCloudflareWorkerEnvelopeLevelType;
    readonly data: Readonly<Record<string, unknown>> | null;
    readonly message: string | null;
    readonly stackTrace: string | null;
    readonly errorName: string | null;
    readonly errorIdentifier: string | null;
}

export interface LogCloudflareWorkerOptionsInterface {
    // Which Worker, or which part of one, is speaking: Base's source, a fingerprint its consumer indexes.
    readonly source: string;
    // The least severe level said; anything less severe is dropped. Absent is 'Debug', every level.
    readonly leastLevel?: LogLevelType;
}

// Whether value is an object made as a plain literal is, which goes into data as it is.
function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
    if(typeof value !== 'object' || value === null) {
        return false;
    }
    const prototype: unknown = Reflect.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

// The identifier an error named itself with, read off it rather than by its class, which each copy of a module makes
// again.
function errorIdentifierOf(error: Error): string | null {
    const identifier: unknown = Reflect.get(error, 'identifier');
    return typeof identifier === 'string' ? identifier : null;
}

/**
 * The envelope one call makes: the first string value is what is reported, the first Error fills the error's fields,
 * and the rest goes in data.
 *
 * @param source The Worker's source.
 * @param level The level the call was said at.
 * @param values The values it was given.
 */
export function logCloudflareWorkerEnvelope(
    source: string,
    level: LogLevelType,
    values: readonly unknown[],
): LogCloudflareWorkerEnvelopeInterface {
    const textIndex = values.findIndex(function(value) {
        return typeof value === 'string';
    });
    const errorIndex = values.findIndex(function(value) {
        return value instanceof Error;
    });
    const text = values[textIndex];
    const firstText = typeof text === 'string' ? text.slice(0, maximumMessageLength) : undefined;
    const errorValue = values[errorIndex];
    const error = errorValue instanceof Error ? errorValue : undefined;
    const rest = values.filter(function(value, index) {
        return index !== textIndex && index !== errorIndex;
    });
    let data: Readonly<Record<string, unknown>> | null = { values: rest };
    if(rest.length === 0 || (rest.length === 1 && (rest[0] === null || rest[0] === undefined))) {
        data = null;
    }
    else if(rest.length === 1 && isPlainObject(rest[0])) {
        data = rest[0];
    }
    return {
        marker: LogCloudflareWorkerEnvelopeMarker,
        source,
        identifier: firstText ?? error?.name ?? 'Log',
        level: envelopeLevels[level],
        data,
        message: error === undefined ? (firstText ?? null) : error.message.slice(0, maximumMessageLength),
        stackTrace: error?.stack === undefined ? null : error.stack.slice(0, maximumStackTraceLength),
        errorName: error?.name ?? null,
        errorIdentifier: error === undefined ? null : errorIdentifierOf(error),
    };
}

// Hands an envelope to the console method Base's consumer keys each level on, reading the method as it says, so a
// console the runtime or a test replaces after this loads is the one said to.
const consoleSays: Readonly<Record<LogLevelType, (envelope: LogCloudflareWorkerEnvelopeInterface) => void>> = {
    Error: function(envelope) {
        console.error(envelope);
    },
    Warning: function(envelope) {
        console.warn(envelope);
    },
    Information: function(envelope) {
        console.log(envelope);
    },
    Debug: function(envelope) {
        console.log(envelope);
    },
};

/**
 * A Worker's log, each call one envelope through the console method Base's consumer keys on.
 *
 * @example
 * const log = logCloudflareWorkerAdapter({ source: 'ApiWorker', leastLevel: 'Information' });
 */
export function logCloudflareWorkerAdapter(options: LogCloudflareWorkerOptionsInterface): LogAdapterInterface {
    const leastSeverity = levelSeverities[options.leastLevel ?? 'Debug'];
    return {
        say: function(level, values) {
            // A level less severe than the least said is dropped.
            if(levelSeverities[level] > leastSeverity) {
                return;
            }
            consoleSays[level](logCloudflareWorkerEnvelope(options.source, level, values));
        },
    };
}

// The Worker's log the environment hands in, every level said, its source the Worker; a Worker that names itself or
// silences debug enters its own with runWithLog.
export const LogCloudflareWorkerAdapter: LogAdapterInterface = logCloudflareWorkerAdapter({ source: 'Worker' });
