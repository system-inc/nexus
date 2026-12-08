// Shared real-process fixtures for Program runs, started children and pipelines.

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { encodeJson } from '@nexus/source/structured-text/json/Json';

/*
 * The part of a script that keeps it running until it is stopped, or for twenty seconds, which no case waits for, so a
 * case that fails before its stop never leaves the program running after it.
 */
export const WaitingScript = 'setTimeout(() => {}, 20_000);';

/*
 * The part of a script that ends it after twenty seconds if it hasn't ended by then, without holding it open, for a
 * script that waits on its input or on a reader of its output, either of which a failing case may never give it.
 */
export const BoundedScript = 'setTimeout(() => { process.exit(); }, 20_000).unref();';

/*
 * A script that hears `SIGTERM` and carries on, so only `SIGKILL` stops it. Once it is listening it writes the marker
 * file and the line `ready`, so a case stops it only after it would hear the stop.
 */
export function unyieldingScript(markerPath: string): string {
    return (
        "process.on('SIGTERM', () => {});" +
        ` require('node:fs').writeFileSync(${encodeJson(markerPath)}, '');` +
        ` process.stdout.write('ready\\n'); ${WaitingScript}`
    );
}

// Waits for the condition to hold, failing the case when it doesn't within ten seconds.
export async function waitUntil(condition: () => boolean, what: string): Promise<void> {
    for(let waited = 0; waited < 10_000; waited += 20) {
        if(condition()) {
            return;
        }
        await delay(20);
    }
    Assert.fail(`${what} never came within ten seconds`);
}

// Bytes that are no UTF-8, which text would turn into replacement characters, and a script that writes them.
export const WrittenBytes = new Uint8Array([0xff, 0x00, 0x80, 0x0a, 0xfe]);

export const BytesScript = `process.stdout.write(Uint8Array.from(${encodeJson([...WrittenBytes])})); process.stderr.write('said');`;

// The text of a file a case's program wrote, failing the case when it can't be read.
export function fileText(path: string): string {
    const read = File.readText(path);
    Assert.succeeded(read, `a process fixture must read its output file ${path}`);
    return read.text;
}

// A script that answers each line it reads in capitals, and exits when its input ends.
export const ShoutingScript =
    `${BoundedScript} const lines = require('node:readline').createInterface({ input: process.stdin });` +
    " lines.on('line', (line) => { process.stdout.write(line.toUpperCase() + '\\n'); });";
