// Capture a command's transcript in arrival order while deciding which lines to print.

// Dependencies - Nexus
import { Utf8StreamDecoder } from '@nexus/source/encoding/Utf8StreamDecoder';
import type { ProgramLiveOutputOptionsInterface, ProgramOutputSinkInterface } from '@nexus/source/system/ProgramTypes';
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';
import { StandardOutput } from '@nexus/source/system/standard-streams/StandardOutput';

// Each stream owns its UTF-8 decoder and unfinished line, even when a child writes to both between two pieces.
function liveOutputSink(
    stream: 'stdout' | 'stderr',
    options: ProgramLiveOutputOptionsInterface,
    keep: (text: string) => void,
): ProgramOutputSinkInterface {
    const decoder = new Utf8StreamDecoder();
    const output = stream === 'stdout' ? StandardOutput : StandardError;
    let partial = '';
    function printLine(line: string): void {
        if(options.onOutputLine?.(line, stream) || !options.silent) output.writeLine(line);
    }
    function take(text: string): void {
        keep(text);
        if(options.onOutputLine === undefined) {
            if(!options.silent && text.length > 0) output.write(text);
            return;
        }
        const lines = (partial + text).split('\n');
        partial = lines.pop() ?? '';
        for(const line of lines) printLine(line);
    }
    return {
        write: function(bytes) {
            take(decoder.decode(bytes));
        },
        closed: function() {
            take(decoder.finish());
            if(partial.length > 0) printLine(partial);
        },
    };
}

interface TranscriptTextInterface {
    combinedOutput: string;
    standardOutput: string;
    standardError: string;
}

// Each sink keeps observing its own lines after the caller takes the transcript at process exit.
export class ChildProcessTranscript {
    readonly standardOutput: ProgramOutputSinkInterface;
    readonly standardError: ProgramOutputSinkInterface;
    private captured: TranscriptTextInterface | undefined = {
        combinedOutput: '',
        standardOutput: '',
        standardError: '',
    };

    constructor(options: ProgramLiveOutputOptionsInterface) {
        this.standardOutput = liveOutputSink('stdout', options, (text) => {
            this.append('standardOutput', text);
        });
        this.standardError = liveOutputSink('stderr', options, (text) => {
            this.append('standardError', text);
        });
    }

    private append(stream: 'standardOutput' | 'standardError', text: string): void {
        if(this.captured !== undefined) {
            this.captured[stream] += text;
            this.captured.combinedOutput += text;
        }
    }

    get isCapturing(): boolean {
        return this.captured !== undefined;
    }

    finish(): TranscriptTextInterface {
        const snapshot = this.captured ?? { combinedOutput: '', standardOutput: '', standardError: '' };
        this.captured = undefined;
        return snapshot;
    }
}
