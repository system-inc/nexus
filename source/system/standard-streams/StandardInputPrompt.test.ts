// Holds the prompts to what they write and read: most cases over a stream of their own standing in for standard input,
// and a child, given a pipe that stays open, for what only process.stdin can show.

// Dependencies - Node
import * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import type { PromptInterface } from '@nexus/source/system/standard-streams/StandardInputPrompt';
import { createPrompt } from '@nexus/source/system/standard-streams/StandardInputPrompt';
import { Test } from '@nexus/source/testing/Test';

// The module under test, by its path, for a child to import.
const promptModule = Path.join(import.meta.dirname, 'StandardInputPrompt.ts');

// A prompt over an input the case writes to, with everything the prompt wrote.
interface PromptHarnessInterface {
    readonly prompt: PromptInterface;
    readonly input: NodeStream.PassThrough;
    readonly written: string[];
}

function promptHarness(): PromptHarnessInterface {
    const input = new NodeStream.PassThrough();
    const written: string[] = [];
    const prompt = createPrompt({
        input,
        output: {
            write: function(text) {
                written.push(text);
            },
        },
    });
    return { prompt, input, written };
}

// The prompt the terminal cases chat with, whose writing tells the stand-in person to type their next line.
const chatPrompt = '› ';

// A prompt over a stand-in terminal: a stream that records each raw mode it is put in, and a person at it who types
// the next chunk of keys each time the chat prompt is written, as a terminal in raw mode sends them.
interface TerminalHarnessInterface {
    readonly prompt: PromptInterface;
    readonly input: NodeStream.PassThrough & { isRaw: boolean };
    readonly written: string[];
    readonly rawModes: boolean[];
}

function terminalHarness(typed: readonly string[]): TerminalHarnessInterface {
    const written: string[] = [];
    const rawModes: boolean[] = [];
    const waiting = [...typed];
    const input = Object.assign(new NodeStream.PassThrough(), {
        isTTY: true,
        isRaw: false,
        setRawMode: function(mode: boolean) {
            rawModes.push(mode);
            input.isRaw = mode;
        },
    });
    const prompt = createPrompt({
        input,
        output: {
            columns: 80,
            write: function(text) {
                written.push(text);
                const chunk = text === chatPrompt ? waiting.shift() : undefined;
                if(chunk !== undefined) {
                    setImmediate(function() {
                        input.write(chunk);
                    });
                }
            },
        },
    });
    return { prompt, input, written, rawModes };
}

Test.group('Prompt', function() {
    Test.group('askQuestion', function() {
        Test.case('writes the question and answers the line typed, without its newline', async function() {
            const harness = promptHarness();

            const asking = harness.prompt.askQuestion('Offset t: ');
            harness.input.write('42\n');

            Assert.equal(await asking, { outcome: 'Answered', answer: '42' });
            Assert.equal(harness.written, ['Offset t: ']);
        });

        Test.case('keeps the lines a pipe delivered past the answer for the questions after', async function() {
            const harness = promptHarness();
            harness.input.write('first\nsecond\nthi');

            Assert.equal(await harness.prompt.askQuestion('1? '), { outcome: 'Answered', answer: 'first' });
            Assert.equal(await harness.prompt.askQuestion('2? '), { outcome: 'Answered', answer: 'second' });
            const third = harness.prompt.askQuestion('3? ');
            harness.input.write('rd\r\n');
            Assert.equal(await third, { outcome: 'Answered', answer: 'third' });
        });

        Test.case('answers Ended when the input ends before a line, and a last line with no newline', async function() {
            const harness = promptHarness();
            harness.input.end('last');

            Assert.equal(await harness.prompt.askQuestion('? '), { outcome: 'Answered', answer: 'last' });
            Assert.equal(await harness.prompt.askQuestion('? '), { outcome: 'Ended' });
        });

        Test.case('leaves the input paused, with nothing listening, once it answers', async function() {
            const harness = promptHarness();
            harness.input.write('yes\n');

            Assert.equal(await harness.prompt.askQuestion('? '), { outcome: 'Answered', answer: 'yes' });

            Assert.equal(harness.input.readableFlowing, false);
            Assert.equal(harness.input.listenerCount('readable'), 0);
            Assert.equal(harness.input.listenerCount('end'), 0);
            Assert.equal(harness.input.listenerCount('error'), 0);
        });

        Test.case('answers Ended when the input fails', async function() {
            const harness = promptHarness();

            const asking = harness.prompt.askQuestion('? ');
            harness.input.destroy(Object.assign(new Error('read EIO'), { code: 'EIO' }));

            Assert.equal(await asking, { outcome: 'Ended' });
        });

        Test.case('lets the process end once answered, though the pipe stays open', function() {
            /*
             * The pipe's writer keeps writing blank lines until a write finds no reader, so it outlives the child. A
             * child whose standard input still held it once answered would say so and end itself: its timer holds
             * nothing, so it fires only in a process something else holds.
             */
            const script =
                `import { Prompt } from ${encodeJson(promptModule)};\n` +
                "const answered = await Prompt.askQuestion('? ');\n" +
                'process.stderr.write(JSON.stringify(answered));\n' +
                "setTimeout(() => { process.stderr.write(' and held'); process.exit(3); }, 2_000).unref();\n";
            const child = `${encodeJson(Process.runtimePath())} --import tsx --input-type=module --eval "$1"`;
            const result = Program.run(
                '/bin/sh',
                ['-c', `(echo hello; while sleep 0.2; do echo; done) | ${child}`, 'sh', script],
                { timeoutInMilliseconds: 30_000 },
            );

            Assert.equal(result.standardError, encodeJson({ outcome: 'Answered', answer: 'hello' }));
            Assert.succeeded(result);
            Assert.equal(result.standardOutput, '? ');
        });
    });

    Test.group('askYesOrNo', function() {
        Test.case('reads y and yes as Yes, n and no as No, in any case', async function() {
            const harness = promptHarness();
            harness.input.write('y\nYES\nn\n No \n');

            const answers = [];
            for(let asked = 0; asked < 4; asked++) {
                answers.push(await harness.prompt.askYesOrNo('Send? '));
            }

            Assert.equal(answers, ['Yes', 'Yes', 'No', 'No']);
        });

        Test.case('asks again after anything else, and after a blank line when no default is given', async function() {
            const harness = promptHarness();
            harness.input.write('maybe\n\nyes\n');

            Assert.equal(await harness.prompt.askYesOrNo('Send? '), 'Yes');
            Assert.equal(harness.written, ['Send? ', 'Send? ', 'Send? ']);
        });

        Test.case('answers a blank line with the default given', async function() {
            const harness = promptHarness();
            harness.input.write('\n');

            Assert.equal(await harness.prompt.askYesOrNo('Send? [y/N] ', { blank: 'No' }), 'No');
        });

        Test.case('answers Ended when the input ends first', async function() {
            const harness = promptHarness();
            harness.input.end('perhaps\n');

            Assert.equal(await harness.prompt.askYesOrNo('Send? '), 'Ended');
        });
    });

    Test.group('chat', function() {
        Test.case('hands each line, trimmed, to the answer in turn, until the input ends', async function() {
            const harness = promptHarness();
            const heard: string[] = [];
            harness.input.end('  hello \n\n   \nhow are you\n');

            const ended = await harness.prompt.chat({
                prompt: '› ',
                answer: async function(message) {
                    heard.push(message);
                    await Promise.resolve();
                },
            });

            Assert.equal(ended, 'Ended');
            Assert.equal(heard, ['hello', 'how are you']);
            Assert.equal(harness.written, ['› ', '› ', '› ', '› ', '› ']);
        });

        Test.case('asks for the next line only once the answer to the last has finished', async function() {
            const harness = promptHarness();
            const happened: string[] = [];
            harness.input.end('one\ntwo\n');

            await harness.prompt.chat({
                prompt: '› ',
                answer: async function(message) {
                    happened.push(`started ${message}`);
                    await new Promise(function(resolve) {
                        setImmediate(resolve);
                    });
                    happened.push(`finished ${message}`);
                },
            });

            Assert.equal(happened, ['started one', 'finished one', 'started two', 'finished two']);
        });

        Test.case('ends with the throw of an answer that throws', async function() {
            const harness = promptHarness();
            harness.input.write('boom\n');

            await Assert.rejects(
                harness.prompt.chat({
                    prompt: '› ',
                    answer: function() {
                        throw new TypeError('the answer is wrong');
                    },
                }),
                { name: 'TypeError', message: /the answer is wrong/u },
            );
        });

        Test.case('at a terminal, edits each line and recalls the lines entered before it', async function() {
            // A typo mended with Left, the line recalled with Up and added to, and Control+D on an empty line.
            const harness = terminalHarness(['helo\x1b[Dl\r', '\x1b[A!\r', '\x04']);
            const heard: string[] = [];

            const ended = await harness.prompt.chat({
                prompt: chatPrompt,
                answer: function(message) {
                    heard.push(message);
                },
            });

            Assert.equal(ended, 'Ended');
            Assert.equal(heard, ['hello', 'hello!']);
            Assert.equal(harness.written.join('').includes('\r\x1b[J› hello\r\n'), true, 'the line, drawn whole');
            Assert.equal(
                harness.rawModes,
                [true, false, true, false, true, false],
                'raw mode only while a line is read',
            );
        });

        Test.case('at a terminal, Control+C answers Interrupted and gives the terminal back', async function() {
            const harness = terminalHarness(['half a thought\x03']);

            const ended = await harness.prompt.chat({
                prompt: chatPrompt,
                answer: function() {
                    throw new TypeError('no line is answered');
                },
            });

            Assert.equal(ended, 'Interrupted');
            Assert.equal(harness.input.isRaw, false);
            Assert.equal(harness.input.readableFlowing, false);
            Assert.equal(harness.input.listenerCount('data'), 0);
        });

        Test.case('at a terminal, a blank line is neither answered nor kept to recall', async function() {
            const harness = terminalHarness(['one\r', '  \r', '\x1b[A\r', '\x03']);
            const heard: string[] = [];

            await harness.prompt.chat({
                prompt: chatPrompt,
                answer: function(message) {
                    heard.push(message);
                },
            });

            Assert.equal(heard, ['one', 'one']);
        });

        Test.case('at a terminal, the same line entered twice is kept to recall once', async function() {
            const harness = terminalHarness(['one\r', 'two\r', 'two\r', '\x1b[A\x1b[A\r', '\x03']);
            const heard: string[] = [];

            await harness.prompt.chat({
                prompt: chatPrompt,
                answer: function(message) {
                    heard.push(message);
                },
            });

            Assert.equal(heard, ['one', 'two', 'two', 'one']);
        });
    });
});
