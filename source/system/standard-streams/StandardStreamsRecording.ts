/*
 * Standard output and error that record what is written rather than print it: stand-ins for runWithStandardOutput and
 * runWithStandardError, for code that holds what a piece of work printed, or silences it, as a command run for its
 * report or a test that reads what was said.
 *
 * Each write is recorded as one line, as the console takes it: writeLine's text, writeValues' values made into text,
 * and write's text, its bytes read as UTF-8 and one trailing line feed left to the record, as the console's own
 * streams leave it (NativeConsoleStandardStreams.ts). So a capture that also replaces console.log records the same
 * lines whichever the work printed through. Neither is a terminal, and standard output has no window.
 */

// Dependencies - Nexus
import { bytesToUtf8, utf8ByteLength } from '@nexus/source/encoding/ByteEncoding';
import type { StandardErrorInterface } from '@nexus/source/system/standard-streams/StandardError';
import type { StandardOutputInterface } from '@nexus/source/system/standard-streams/StandardOutput';
import { formatAsConsoleDoes } from '@nexus/source/text/ConsoleFormat';

// What a recording stand-in is handed each line written to it.
export type StandardStreamRecordType = (line: string) => void;

// How a recording stand-in makes writeValues' values into a line.
export type StandardStreamFormatType = (...values: unknown[]) => string;

// Content written as the line it is recorded as: bytes read as UTF-8, and one trailing line feed left off.
function recordedLine(content: string | Uint8Array): string {
    const text = typeof content === 'string' ? content : bytesToUtf8(content);
    return text.endsWith('\n') ? text.slice(0, -1) : text;
}

/**
 * Standard error that hands each line written to it to record, values made into text as console.error makes them, or
 * by format when one is given.
 *
 * @param record Handed each line written.
 * @param format Makes writeValues' values into a line, where a capture formats its console's arguments its own way.
 */
export function recordingStandardError(
    record: StandardStreamRecordType,
    format: StandardStreamFormatType = formatAsConsoleDoes,
): StandardErrorInterface {
    return {
        write: function(content) {
            record(recordedLine(content));
        },
        writeLine: function(text = '') {
            record(text);
        },
        writeValues: function(...values) {
            record(format(...values));
        },
        isTerminal: function() {
            return false;
        },
    };
}

/**
 * Standard output that hands each line written to it to record, values made into text as console.log makes them, or by
 * format when one is given. writeNow records as write does and answers that every byte went.
 *
 * @param record Handed each line written.
 * @param format Makes writeValues' values into a line, where a capture formats its console's arguments its own way.
 */
export function recordingStandardOutput(
    record: StandardStreamRecordType,
    format: StandardStreamFormatType = formatAsConsoleDoes,
): StandardOutputInterface {
    return {
        ...recordingStandardError(record, format),
        writeNow: function(content) {
            record(recordedLine(content));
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
