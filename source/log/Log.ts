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
 * StandardOutput and StandardError (system/standard-streams/) are for a program deliberately speaking on its streams, a
 * command's answer, a refusal, usage or raw bytes; Log is for everything once written with console.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';

// A level a line is said at, the most severe first.
export type LogLevelType = 'Error' | 'Warning' | 'Information' | 'Debug';

// A log as a world provides it: one way to say values at a level, each world sending each level where it belongs there.
export interface LogAdapterInterface {
    // Says values, any number as console takes them, at level.
    readonly say: (level: LogLevelType, values: readonly unknown[]) => void;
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
}

/**
 * The Log capability: Log.error, Log.warning, Log.information and Log.debug, each saying its values to the log in
 * effect at its level.
 *
 * @example
 * Log.warning('%s answered %d, retrying', host, status);
 */
export const Log: LogInterface = {
    error: function(...values) {
        currentLog().say('Error', values);
    },
    warning: function(...values) {
        currentLog().say('Warning', values);
    },
    information: function(...values) {
        currentLog().say('Information', values);
    },
    debug: function(...values) {
        currentLog().say('Debug', values);
    },
};
