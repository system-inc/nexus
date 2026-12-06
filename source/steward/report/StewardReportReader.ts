// Reads a report the way contract/Report.md's Reading says, answering Read or Refused, so a terminal, a continuous
// integration service and a merge queue all read the same lines the same way. A reader takes its input a chunk at a
// time as it arrives, so a runner can read a steward's output while it still runs and hear each object as soon as
// its last piece arrives.

// Dependencies - Nexus
import { StewardReportFileReader } from '@nexus/source/steward/report/StewardReportFileReader';
import { StewardReportLogReader } from '@nexus/source/steward/report/StewardReportLogReader';
import type { OutcomeType, StewardReportObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import type { NoteKindType, Refusal } from '@nexus/source/steward/report/StewardReportReasons';
import type { EventDeclarationInterface } from '@nexus/source/steward/report/StewardReportState';

// One note on a report that read. step names the step a note is about, and is absent for a note about the whole
// report; a step's name may be the empty string, so absence is said by undefined alone.
export interface NoteInterface {
    readonly kind: NoteKindType;
    readonly step?: string;
}

// One object as a reader read it.
export interface ReadObjectInterface {
    // Counts the report's objects from 1.
    readonly number: number;
    readonly object: StewardReportObjectType;
    // The object's JSON text exactly as it arrived.
    readonly text: string;
}

// What a reader is handed besides the report.
export interface ReadOptions {
    // The steward's exit code, absent when the reader is handed none, as when a person hands a file to explain.
    readonly exit?: number;
    // When present, holds every event to what it declares.
    readonly declaration?: EventDeclarationInterface;
    // When present, receives each object as soon as it is read and checked, before the end line. Until the whole
    // report reads, nothing such an object holds is proven, so it may drive only what can be taken back, such as a
    // notice to people, and never a landing, a publish, a verdict or a kept report.
    readonly onObject?: (read: ReadObjectInterface) => void;
}

// A reader's whole answer. Read holds every object in order, the outcome once every note is applied, and the notes
// in the order Report.md applies them. Refused means there is no report and the outcome is Failed; its objects are
// the ones read early, and its refusal says why.
export type ReadResultType =
    | {
          readonly answer: 'Read';
          readonly outcome: OutcomeType;
          readonly notes: readonly NoteInterface[];
          readonly objects: readonly ReadObjectInterface[];
      }
    | {
          readonly answer: 'Refused';
          readonly outcome: 'Failed';
          readonly objects: readonly ReadObjectInterface[];
          readonly refusal: Refusal;
      };

// Reads a whole log held in memory.
export function readLog(bytes: Uint8Array, options: ReadOptions): ReadResultType {
    const reader = new StewardReportLogReader(options);
    reader.push(bytes);
    return reader.finish();
}

// Reads a whole file's report held in memory.
export function readFile(bytes: Uint8Array, options: ReadOptions): ReadResultType {
    const reader = new StewardReportFileReader(options);
    reader.push(bytes);
    return reader.finish();
}

// Reads a log from a stream, such as a steward's standard output, hearing each object as it arrives.
export async function readLogStream(source: AsyncIterable<Uint8Array>, options: ReadOptions): Promise<ReadResultType> {
    const reader = new StewardReportLogReader(options);
    for await(const chunk of source) {
        reader.push(chunk);
    }
    return reader.finish();
}
