/*
 * A log that records what is said rather than print it: a stand-in for runWithLog, for code that holds what a piece of
 * work said, or silences it, as a command run for its report or a test that reads a warning as easily as a return
 * value. Each call is handed to record with its level and its values as they are.
 */

// Dependencies - Nexus
import type { LogAdapterInterface, LogLevelType } from '@nexus/source/log/Log';

// What a recording log is handed for each call: the level it was said at and the values it was given.
export type LogRecordType = (level: LogLevelType, values: readonly unknown[]) => void;

/**
 * A log that hands each call to record, its level and its values.
 *
 * @example
 * const said: string[] = [];
 * const log = logRecordingAdapter(function(level, values) {
 *     said.push(`${level}: ${formatAsConsoleDoes(...values)}`);
 * });
 * runWithLog(log, work);
 *
 * @param record Handed each call's level and values.
 */
export function logRecordingAdapter(record: LogRecordType): LogAdapterInterface {
    return {
        error: function(...values) {
            record('Error', values);
        },
        warning: function(...values) {
            record('Warning', values);
        },
        information: function(...values) {
            record('Information', values);
        },
        debug: function(...values) {
            record('Debug', values);
        },
    };
}
