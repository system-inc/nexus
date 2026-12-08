/*
 * Asking the person at a command a question and reading their answer from standard input: `Prompt`, with a question, a
 * yes or no, and a chat that hands each line to an answer until the input ends.
 *
 * A prompt reads exactly one line from the input and puts back whatever came after it, so a pipe that delivered several
 * answers at once keeps the later ones for the questions after; node:readline reads a whole chunk and, closed after its
 * line, drops the rest. Once a line is read the input is paused with nothing listening, so a command that asked a
 * question ends when its work does, rather than waiting on a pipe that is still open.
 *
 * A question's line at a terminal is the terminal's own: it echoes and edits as the person types, and Control+C ends
 * the command as `SIGINT` does everywhere else, since nothing a question does takes the terminal out of its usual mode.
 * The end of the input, Control+D at a terminal or a pipe's end, answers Ended, where readline's question waited for
 * good.
 *
 * A chat at a terminal reads each line in raw mode instead, with StandardInputLineEditor's editing and recall of the
 * lines entered before, as a conversation wants. Raw mode holds only while a line is read, so while an answer runs
 * the terminal is in its usual mode and Control+C there is `SIGINT`; at the prompt it ends the chat, which answers
 * Interrupted for the caller to say goodbye. Keys sent after Enter in the same burst, as the later lines of a paste,
 * go with the line's reading, as they went with readline's. A chat whose input isn't a terminal reads plain lines, as
 * a question does.
 */

// Dependencies - Node
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { readStandardInputEvents } from '@nexus/source/system/standard-streams/StandardInputEventReading';
import {
    createStandardInputLineEditor,
    standardInputLineFrame,
} from '@nexus/source/system/standard-streams/StandardInputLineEditor';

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

// How a chat ended: its input ended, or, at a terminal, the person pressed Control+C at the prompt.
export type PromptChatEndType = 'Ended' | 'Interrupted';

export interface PromptInterface {
    // Writes the question and reads one line in answer.
    readonly askQuestion: (question: string) => Promise<PromptAnswerType>;
    // Writes the question until the answer is y, yes, n or no, in any case, or blank with a default.
    readonly askYesOrNo: (question: string, options?: PromptYesOrNoOptionsInterface) => Promise<PromptYesOrNoType>;
    // Reads a message at a time, each after its prompt, and hands it to the answer, until the input ends or Control+C.
    readonly chat: (options: PromptChatOptionsInterface) => Promise<PromptChatEndType>;
}

// What a prompt writes its questions to.
export interface PromptOutputInterface {
    readonly write: (text: string) => unknown;
    // The terminal's width, which a chat's line wraps at. Absent or 0, as a terminal that was never sized says, is 80.
    readonly columns?: number;
}

// How many columns a chat's line wraps at when the output doesn't say.
const defaultColumns = 80;

// What one line of a chat read: a line, the input's end, or Control+C at a terminal.
type ChatLineType = PromptAnswerType | { readonly outcome: 'Interrupted' };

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

// Whether the input is a terminal, which alone has a raw mode to read keys in; process.stdin says so by isTTY.
function isTerminal(input: NodeStream.Readable): boolean {
    return 'isTTY' in input && input.isTTY === true;
}

/*
 * Reads one line at a terminal in raw mode, drawing the prompt and the line as each key edits it, with the lines in
 * history to recall. Raw mode is given back as the line is in, and the input is then let go as readOneLine lets it go,
 * so a chat that ends here leaves nothing holding the process.
 */
async function readEditedLine(
    input: NodeStream.Readable,
    output: PromptOutputInterface,
    prompt: string,
    history: readonly string[],
): Promise<ChatLineType> {
    const editor = createStandardInputLineEditor(history);
    let cursorRow = 0;
    function draw(finished: boolean): void {
        const frame = standardInputLineFrame({
            prompt,
            line: editor.line(),
            columns: output.columns !== undefined && output.columns > 0 ? output.columns : defaultColumns,
            previousCursorRow: cursorRow,
            finished,
        });
        cursorRow = frame.cursorRow;
        output.write(frame.text);
    }

    output.write(prompt);
    try {
        for await(const event of readStandardInputEvents({ input, output })) {
            const before = editor.line();
            const outcome = editor.handle(event);
            if(outcome === 'Editing') {
                const after = editor.line();
                // A key that changed nothing, as one the editor ignores, draws nothing.
                if(after.text !== before.text || after.cursor !== before.cursor) {
                    draw(false);
                }
                continue;
            }
            draw(true);
            if(outcome === 'Entered') {
                return { outcome: 'Answered', answer: editor.line().text };
            }
            return { outcome };
        }
        // The events go on for as long as the loop reads them, so the loop above only ever leaves by a return.
        return { outcome: 'Ended' };
    }
    finally {
        setImmediate(letDescriptorGo, input);
    }
}

async function chat(streams: PromptStreamsInterface, options: PromptChatOptionsInterface): Promise<PromptChatEndType> {
    const input = streams.input ?? process.stdin;
    const output = streams.output ?? process.stdout;
    const terminal = isTerminal(input);
    // The messages entered so far, oldest first, each once in a row, for Up to recall at a terminal.
    const history: string[] = [];
    while(true) {
        const asked: ChatLineType = terminal
            ? await readEditedLine(input, output, options.prompt, history)
            : await askQuestion(streams, options.prompt);
        if(asked.outcome !== 'Answered') {
            return asked.outcome;
        }
        const message = asked.answer.trim();
        if(message === '') {
            continue;
        }
        if(history.at(-1) !== message) {
            history.push(message);
        }
        await options.answer(message);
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
