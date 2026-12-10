/*
 * Standard error that records what is written rather than print it: a stand-in for runWithStandardError, for code that
 * holds what a piece of work warned, or silences it, as a command run for its report or a test that reads what was
 * said. StandardOutputRecordingAdapter.ts is standard output's, built on this one.
 *
 * Each write is recorded as one line, as the console takes it: writeLine's text, writeValues' values made into text,
 * and write's text, its bytes read as UTF-8 and one trailing line feed left to the record, as the console's own
 * streams leave it (StandardErrorConsoleAdapter.ts). So a capture that also replaces console.error records the same
 * lines whichever the work printed through. It is no terminal.
 */

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import type { StandardErrorAdapterInterface } from '@nexus/source/system/standard-streams/StandardError';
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
export function standardErrorRecordingAdapter(
    record: StandardStreamRecordType,
    format: StandardStreamFormatType = formatAsConsoleDoes,
): StandardErrorAdapterInterface {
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
