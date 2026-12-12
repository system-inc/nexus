/*
 * Diagnostics: what a program says about itself as it runs, at one of four levels, Log.error, Log.warning,
 * Log.information and Log.debug, each taking any number of values as console takes them. The log is a capability, and
 * Log is how code reaches it: each call says its values at its level to currentLog(), the log runWithLog handed the
 * work, or the entered environment's (see environment/Environment.ts). A world's log is one member, say, handed the
 * level and the values, since where each level goes is all that differs from one world to the next: LogNodeAdapter.ts
 * in Node's and the test environment writes the bytes console would to the stream console would, LogConsoleAdapter.ts
 * in a page's hands the values to devtools as they are, and LogCloudflareWorkerAdapter.ts in a Worker's speaks Base's
 * envelope. So the level survives every world, a test reads what its work said with LogRecordingAdapter.ts, and code
 * that logs says so in its imports, where console reaches out unseen.
 *
 * StandardOutput and StandardError (system/) are for a program deliberately speaking on its streams, a
 * command's answer, a refusal, usage or raw bytes; Log is for everything once written with console.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';

// A level a line is said at, the most severe first.
export type LogLevelType = 'Error' | 'Warning' | 'Information' | 'Debug';

/*
 * Facts about a line rather than what it says: which part of the program spoke, which request it served, and which
 * program and release printed it. A log that keeps fields, as a Cloudflare Worker's does for Base's System Log, writes
 * each beside the line, so one request's story can be followed across modules; a log that prints, as Node's and a
 * page's do, leaves them out, so a line moved onto Log prints as console printed it. Every fact is optional.
 */
export interface LogContextInterface {
    // The part of the program speaking, a module's name, as CommerceModule.
    readonly source?: string;
    // The request this line was said while serving, the same on every line of it.
    readonly requestId?: string;
    // Which program printed the line, as a Worker's name: api, chat.
    readonly worker?: string;
    // The deployed release, its commit.
    readonly release?: string;
}

// A log as a world provides it: one way to say values at a level, each world sending each level where it belongs there.
export interface LogAdapterInterface {
    // Says values, any number as console takes them, at level, with the facts the call was made under.
    readonly say: (level: LogLevelType, values: readonly unknown[], context: LogContextInterface) => void;
}

const logs = defineCapability<LogAdapterInterface>('Log', function(environment) {
    return environment.log;
});

// The log this work was handed, the innermost when runs nest, or the entered environment's outside every run.
export function currentLog(): LogAdapterInterface {
    return logs.currentAdapter();
}

// Runs work, and everything it awaits or schedules, logging to log, answering what work answers.
export function runWithLog<Result>(log: LogAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ log }, work);
}

/**
 * A log that says each line to log with context under the call's own, the call's facts winning: for a scope held by
 * runWithLog, on a host with AsyncLocalStorage. Where there is none, as in a Worker without Node's compatibility, a
 * request carries its facts with Log.with instead.
 *
 * @example
 * runWithLog(logWithContext(currentLog(), { requestId }), handleRequest);
 */
export function logWithContext(log: LogAdapterInterface, context: LogContextInterface): LogAdapterInterface {
    return {
        say: function(level, values, callContext) {
            log.say(level, values, { ...context, ...callContext });
        },
    };
}

// Log as callers reach it: a member for each level, each saying its values to the log in effect at that level.
export interface LogInterface {
    // Something failed: console.error's level.
    readonly error: (...values: unknown[]) => void;
    // Something was declined or recovered from: console.warn's level.
    readonly warning: (...values: unknown[]) => void;
    // What the program is doing: console.log's and console.info's level.
    readonly information: (...values: unknown[]) => void;
    // What only someone finding a bug wants to read: console.debug's level.
    readonly debug: (...values: unknown[]) => void;
    // This log with more facts on every line it says, the new ones winning where both name one.
    readonly with: (context: LogContextInterface) => LogInterface;
}

// A Log saying every line with context, to the log in effect when the line is said.
function logSayingWith(context: LogContextInterface): LogInterface {
    return {
        error: function(...values) {
            currentLog().say('Error', values, context);
        },
        warning: function(...values) {
            currentLog().say('Warning', values, context);
        },
        information: function(...values) {
            currentLog().say('Information', values, context);
        },
        debug: function(...values) {
            currentLog().say('Debug', values, context);
        },
        with: function(moreContext) {
            return logSayingWith({ ...context, ...moreContext });
        },
    };
}

/**
 * The Log capability: Log.error, Log.warning, Log.information and Log.debug, each saying its values to the log in
 * effect at its level, and Log.with for a Log whose every line carries facts about itself.
 *
 * @example
 * Log.warning('%s answered %d, retrying', host, status);
 * const requestLog = Log.with({ worker: 'api', release, requestId });
 * requestLog.with({ source: 'CommerceModule' }).error('TaxLookupFailed', { orderId }, error);
 */
export const Log: LogInterface = logSayingWith({});
