/*
 * Standard output that records what is written rather than print it: a stand-in for runWithStandardOutput, for code
 * that holds what a piece of work printed, or silences it, as a command run for its report or a test that reads what
 * was said. It records each write as StandardErrorRecordingAdapter.ts does, one line as the console takes it, so a
 * capture that also replaces console.log records the same lines whichever the work printed through. It is no
 * terminal, and it has no window.
 */

// Dependencies - Nexus
import { utf8ByteLength } from '@nexus/source/encoding/ByteEncoding';
import {
    standardErrorRecordingAdapter,
    type StandardStreamFormatType,
    type StandardStreamRecordType,
} from '@nexus/source/system/standard-streams/StandardErrorRecordingAdapter';
import type { StandardOutputAdapterInterface } from '@nexus/source/system/standard-streams/StandardOutput';
import { formatAsConsoleDoes } from '@nexus/source/text/ConsoleFormat';

/**
 * Standard output that hands each line written to it to record, values made into text as console.log makes them, or by
 * format when one is given. writeNow records as write does and answers that every byte went.
 *
 * @param record Handed each line written.
 * @param format Makes writeValues' values into a line, where a capture formats its console's arguments its own way.
 */
export function standardOutputRecordingAdapter(
    record: StandardStreamRecordType,
    format: StandardStreamFormatType = formatAsConsoleDoes,
): StandardOutputAdapterInterface {
    const standardError = standardErrorRecordingAdapter(record, format);
    return {
        ...standardError,
        writeNow: function(content) {
            standardError.write(content);
            return {
                outcome: 'Success',
                writtenBytes: typeof content === 'string' ? utf8ByteLength(content) : content.length,
            };
        },
        window: function() {
            return undefined;
        },
    };
}
