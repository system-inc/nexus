/*
 * Asking the person at a command a question and reading their answer from standard input: `Prompt`, with a question, a
 * yes or no, and a chat that hands each line to an answer until the input ends.
 *
 * A prompt reads exactly one line from the input and puts back whatever came after it, so a pipe that delivered several
 * answers at once keeps the later ones for the questions after; node:readline reads a whole chunk and, closed after its
 * line, drops the rest. Once a line is read the input is paused with nothing listening, so a command that asked a
 * question ends when its work does, rather than waiting on a pipe that is still open.
 *
 * At a terminal the line is the terminal's own: it echoes and edits as the person types, and Control+C ends the command
 * as `SIGINT` does everywhere else, since nothing here takes the terminal out of its usual mode. The end of the input,
 * Control+D at a terminal or a pipe's end, answers Ended, where readline's question waited for good.
 */

// Dependencies - Node
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';

// What a question answered: the line typed, without its newline, or that the input ended first.
export type PromptAnswerType =
    { readonly outcome: 'Answered'; readonly answer: string } | { readonly outcome: 'Ended' };

// What a yes or no question answered.
export type PromptYesOrNoType = 'Yes' | 'No' | 'Ended';

export interface PromptYesOrNoOptionsInterface {
    // What a blank line means. Absent, a blank line asks again, as anything other than yes or no does.
    readonly blank?: 'Yes' | 'No';
}

export interface PromptChatOptionsInterface {
    // Written before each line is read.
    readonly prompt: string;
    // Answers one message: a line, trimmed, that isn't blank. The next line is read once it finishes, and a throw ends
    // the chat with it, so an answer that should go on after a failure handles the failure itself.
    readonly answer: (message: string) => Promise<void> | void;
}

export interface PromptInterface {
    // Writes the question and reads one line in answer.
    readonly askQuestion: (question: string) => Promise<PromptAnswerType>;
    // Writes the question until the answer is y, yes, n or no, in any case, or blank with a default.
    readonly askYesOrNo: (question: string, options?: PromptYesOrNoOptionsInterface) => Promise<PromptYesOrNoType>;
    // Reads a message at a time, each after its prompt, and hands it to the answer, until the input ends.
    readonly chat: (options: PromptChatOptionsInterface) => Promise<void>;
}

// What a prompt writes its questions to.
export interface PromptOutputInterface {
    readonly write: (text: string) => unknown;
}

export interface PromptStreamsInterface {
    // Absent is process.stdin.
    readonly input?: NodeStream.Readable;
    // Absent is process.stdout.
    readonly output?: PromptOutputInterface;
}

// Ends on a pause that switches the input from flowing, unless another reader has taken it up since.
function letDescriptorGo(input: NodeStream.Readable): void {
    if(input.readableFlowing === false && input.listenerCount('data') === 0) {
        input.resume();
        input.pause();
    }
}

/*
 * Reads one line from the input: the bytes up to its first newline, or up to its end for a last line without one. What
 * came after the newline is put back on the input for the next reader, and the input is left paused with nothing of
 * this call's listening. An input that fails, as a terminal that went away does, has nothing more to give, so it
 * answers Ended as an input that ended does.
 *
 * The input is read flowing, by its `data` event, and paused at once when the line is in, so nothing after it is lost.
 * Pausing alone doesn't let the process end, though: process.stdin stops reading its descriptor only a tick after a
 * pause that switches it from flowing, and a read the stream itself scheduled as the line arrived starts it again in
 * between, so a pipe still open holds the process for good. node:readline's close leaves it so too. Once those reads
 * have run, the input is resumed and paused again in one step, which nothing can read between, so its last word is a
 * pause and the descriptor is let go.
 */
function readOneLine(input: NodeStream.Readable): Promise<PromptAnswerType> {
    return new Promise(function(resolve) {
        // The line's bytes so far, and its text so far for an input that hands over text.
        const pieces: Uint8Array[] = [];
        let text = '';

        function lineSoFar(): string {
            const line = text + bytesToUtf8(concatenateBytes(pieces));
            return line.endsWith('\r') ? line.slice(0, -1) : line;
        }

        // Stops reading, puts back what came after the line, and answers.
        function finish(answer: PromptAnswerType, rest: string | Uint8Array): void {
            input.pause();
            input.off('data', data);
            input.off('end', ended);
            input.off('error', ended);
            if(rest.length > 0) {
                input.unshift(rest);
            }
            setImmediate(letDescriptorGo, input);
            resolve(answer);
        }

        function data(chunk: unknown): void {
            if(typeof chunk === 'string') {
                const newline = chunk.indexOf('\n');
                if(newline === -1) {
                    text += chunk;
                    return;
                }
                text += chunk.slice(0, newline);
                finish({ outcome: 'Answered', answer: lineSoFar() }, chunk.slice(newline + 1));
                return;
            }
            if(!(chunk instanceof Uint8Array)) {
                throw new TypeError('the input handed over a chunk that is neither text nor bytes');
            }
            // The newline's byte is never part of another UTF-8 character, so the line is cut at it as bytes.
            const newline = chunk.indexOf(0x0a);
            if(newline === -1) {
                pieces.push(chunk);
                return;
            }
            pieces.push(chunk.subarray(0, newline));
            finish({ outcome: 'Answered', answer: lineSoFar() }, chunk.subarray(newline + 1));
        }

        function ended(): void {
            const started = text !== '' || pieces.length > 0;
            finish(started ? { outcome: 'Answered', answer: lineSoFar() } : { outcome: 'Ended' }, '');
        }

        if(input.readableEnded || input.destroyed) {
            resolve({ outcome: 'Ended' });
            return;
        }
        input.on('data', data);
        input.on('end', ended);
        input.on('error', ended);
        // A stream paused by hand, as the last question left it, stays paused when a data listener arrives.
        input.resume();
    });
}

// Writes the question to the output and reads one line from the input, each the process's own when not given.
function askQuestion(streams: PromptStreamsInterface, question: string): Promise<PromptAnswerType> {
    (streams.output ?? process.stdout).write(question);
    return readOneLine(streams.input ?? process.stdin);
}

async function askYesOrNo(
    streams: PromptStreamsInterface,
    question: string,
    options: PromptYesOrNoOptionsInterface,
): Promise<PromptYesOrNoType> {
    while(true) {
        const asked = await askQuestion(streams, question);
        if(asked.outcome === 'Ended') {
            return 'Ended';
        }
        const answer = asked.answer.trim().toLowerCase();
        if(answer === 'y' || answer === 'yes') {
            return 'Yes';
        }
        if(answer === 'n' || answer === 'no') {
            return 'No';
        }
        if(answer === '' && options.blank !== undefined) {
            return options.blank;
        }
    }
}

async function chat(streams: PromptStreamsInterface, options: PromptChatOptionsInterface): Promise<void> {
    while(true) {
        const asked = await askQuestion(streams, options.prompt);
        if(asked.outcome === 'Ended') {
            return;
        }
        const message = asked.answer.trim();
        if(message !== '') {
            await options.answer(message);
        }
    }
}

/**
 * A prompt over the streams given, process.stdin and process.stdout for any not given. Each is read when a question is
 * asked, never before.
 *
 * @example
 * const prompt = createPrompt({ input: socket, output: socket });
 */
export function createPrompt(streams: PromptStreamsInterface = {}): PromptInterface {
    return {
        askQuestion: function(question) {
            return askQuestion(streams, question);
        },
        askYesOrNo: function(question, options = {}) {
            return askYesOrNo(streams, question, options);
        },
        chat: function(options) {
            return chat(streams, options);
        },
    };
}

/**
 * The prompt at the command's own terminal: questions written to standard output, answers read from standard input.
 *
 * @example
 * if(await Prompt.askYesOrNo('Send it? [y/N] ', { blank: 'No' }) !== 'Yes') return;
 */
export const Prompt: PromptInterface = {
    askQuestion: function(question) {
        return askQuestion({}, question);
    },
    askYesOrNo: function(question, options = {}) {
        return askYesOrNo({}, question, options);
    },
    chat: function(options) {
        return chat({}, options);
    },
};
