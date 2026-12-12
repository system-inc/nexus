/*
 * A log that records what is said rather than print it: a stand-in for runWithLog, for code that holds what a piece of
 * work said, or silences it, as a command run for its report or a test that reads a warning as easily as a return
 * value. Each call is handed to record with its level, its values as they are, and the facts it was said under.
 */

// Dependencies - Nexus
import type { LogAdapterInterface, LogContextInterface, LogLevelType } from '@nexus/source/log/Log';

// What a recording log is handed for each call: the level it was said at, the values it was given and the facts it was
// said under.
export type LogRecordType = (level: LogLevelType, values: readonly unknown[], context: LogContextInterface) => void;

/**
 * A log that hands each call to record, its level, its values and its facts.
 *
 * @example
 * const said: string[] = [];
 * const log = logRecordingAdapter(function(level, values) {
 *     said.push(`${level}: ${formatAsConsoleDoes(...values)}`);
 * });
 * runWithLog(log, work);
 *
 * @param record Handed each call's level, values and facts.
 */
export function logRecordingAdapter(record: LogRecordType): LogAdapterInterface {
    return {
        say: function(level, values, context) {
            record(level, values, context);
        },
    };
}
