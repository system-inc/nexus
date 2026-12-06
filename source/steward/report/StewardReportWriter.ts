// Prints a report as a steward builds it, one object at a time, each as soon as it is given, so a runner can read
// it early. It holds every text to its bound, and refuses with a Refusal anything else a reader would refuse,
// leaving the report as it was, so a report it writes always reads back as Read.

// Dependencies - Nexus
import { bytesToBase64, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { ByteSinkInterface } from '@nexus/source/encoding/ByteSink';
import { encodeObject } from '@nexus/source/steward/report/StewardReportEncode';
import type { StewardReportObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import { Refusal } from '@nexus/source/steward/report/StewardReportReasons';
import type { ProblemInterface } from '@nexus/source/steward/report/StewardReportShape';
import { plainProblem } from '@nexus/source/steward/report/StewardReportShape';
import { StewardReportState } from '@nexus/source/steward/report/StewardReportState';
import { StewardReportWriterBroken } from '@nexus/source/steward/report/StewardReportWriterBroken';
import { StewardReportWriterClosed } from '@nexus/source/steward/report/StewardReportWriterClosed';

// The longest frame line, under every runner's line cut found so far.
export const FrameLineBound = 16384;

// The most pieces an object may be cut into, so a reader never holds one without end.
export const PiecesBound = 64;

export const FramePrefix = 'steward-report:';

export const EndLinePrefix = 'steward-report-end:';

// Cuts an object's text into pieces so every frame line, prefix to the end of its base64, is at most FrameLineBound
// bytes, and answers undefined for an object that needs more than PiecesBound pieces.
export function frameLines(objectNumber: number, text: Uint8Array): Uint8Array | undefined {
    // The longest header this object's frames can have: the prefix, its number, and a piece and a count of pieces
    // each as long as the most pieces an object may have.
    const headerLength =
        FramePrefix.length + 1 + String(objectNumber).length + 1 + 2 * String(PiecesBound).length + 1 + 1;
    // Base64 writes 4 characters for each 3 bytes, so whole groups of 3 bytes fit the room left.
    const pieceBytes = Math.floor((FrameLineBound - headerLength) / 4) * 3;
    const pieces = Math.ceil(text.length / pieceBytes);
    if(pieces > PiecesBound) {
        return undefined;
    }
    let output = '';
    for(let piece = 1; piece <= pieces; piece++) {
        const chunk = text.subarray((piece - 1) * pieceBytes, Math.min(piece * pieceBytes, text.length));
        output += `${FramePrefix} ${String(objectNumber)} ${String(piece)}/${String(pieces)} ${bytesToBase64(chunk)}\n`;
    }
    return utf8ToBytes(output);
}

export class StewardReportWriter {
    readonly destination: ByteSinkInterface;
    // True for a log, where objects travel as frames and the report closes with an end line.
    readonly framed: boolean;
    readonly state = new StewardReportState(undefined);
    closed = false;
    // Taken out of every free text written, so no path on the machine reaches the report.
    roots: readonly string[] = [];
    broken: StewardReportWriterBroken | undefined = undefined;

    private constructor(destination: ByteSinkInterface, framed: boolean) {
        this.destination = destination;
        this.framed = framed;
    }

    // Writes a report framed onto a runner's log, among whatever else the steward prints there.
    static toLog(destination: ByteSinkInterface): StewardReportWriter {
        return new StewardReportWriter(destination, true);
    }

    // Writes a report as plain JSON lines, one object a line, as `--report <path>` asks.
    static toFile(destination: ByteSinkInterface): StewardReportWriter {
        return new StewardReportWriter(destination, false);
    }

    // Has the writer take each of roots out of every free text it writes from here on: the project's root, and any
    // other spelling of it such as the path its links resolve to. Fields held to a grammar, such as a Finding's
    // file, are written as given.
    setRoots(roots: readonly string[]): void {
        this.roots = [...roots];
    }

    // Writes one object. Throws a Refusal saying which reason a reader would have refused it for; the object is
    // then not written, and the report goes on as it was.
    write(object: StewardReportObjectType): void {
        if(this.broken !== undefined) {
            throw this.broken;
        }
        if(this.closed) {
            throw new StewardReportWriterClosed();
        }
        const number = this.state.objectCount + 1;
        const encoded = encodeObject(object, this.roots);
        if(encoded.problem !== undefined) {
            throw this.refusal(encoded.problem, number);
        }
        const bytes = utf8ToBytes(encoded.text);
        let output: Uint8Array;
        if(this.framed) {
            const frames = frameLines(number, bytes);
            if(frames === undefined) {
                throw this.refusal(plainProblem('ObjectTooLarge'), number);
            }
            output = frames;
        }
        else {
            output = utf8ToBytes(`${encoded.text}\n`);
        }
        const admitted = this.state.admit(bytes);
        if(admitted.problem !== undefined) {
            throw this.refusal(admitted.problem, number);
        }
        this.state.accept(admitted.admitted, bytes);
        this.send(output, `report: writing object ${String(number)}`);
    }

    // Ends the report. On a log it prints the end line with the count and the sha256, without which a reader keeps
    // nothing. It doesn't close the destination, which belongs to the caller. A report with no objects is refused,
    // since it would read as none.
    close(): void {
        if(this.broken !== undefined) {
            throw this.broken;
        }
        if(this.closed) {
            throw new StewardReportWriterClosed();
        }
        if(this.state.objectCount === 0) {
            throw new Refusal('FirstNotBegin', 0, 0, undefined, 0);
        }
        this.closed = true;
        if(!this.framed) {
            return;
        }
        const digest = this.state.reportHash.copy().digest('hex');
        this.send(
            utf8ToBytes(`${EndLinePrefix} ${String(this.state.objectCount)} ${digest}\n`),
            'report: writing the end line',
        );
    }

    private send(bytes: Uint8Array, saying: string): void {
        try {
            this.destination.write(bytes);
        }
        catch(error) {
            this.broken = new StewardReportWriterBroken(
                `${saying}: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw this.broken;
        }
    }

    private refusal(problem: ProblemInterface, number: number): Refusal {
        return new Refusal(problem.reason, 0, number, problem.path, this.state.objectCount, problem.named);
    }
}
