// What the report's unit tests share: the two forms a report is written in, a writer run over a list of objects,
// a reader that fails the test unless the report reads, a check of text the writer cut, and three whole reports a
// steward could print.

// Dependencies - Nexus
import type { CheckType } from '@nexus/source/errors/Assert';
import { Check } from '@nexus/source/errors/Assert';
import type { StewardReportObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import type { ReadOptions, ReadResultType } from '@nexus/source/steward/report/StewardReportReader';
import { readFile, readLog } from '@nexus/source/steward/report/StewardReportReader';
import { StewardReportWriter } from '@nexus/source/steward/report/StewardReportWriter';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';

export const ExampleCommit = '0123456789abcdef0123456789abcdef01234567';

// One of a report's two destinations, so each test can hold both to the same rule.
export interface ReportFormInterface {
    readonly name: 'Log' | 'File';
    readonly newWriter: (destination: SynchronousByteWriterInterface) => StewardReportWriter;
    readonly read: (bytes: Uint8Array, options: ReadOptions) => ReadResultType;
}

export const LogForm: ReportFormInterface = {
    name: 'Log',
    newWriter: function(destination) {
        return StewardReportWriter.toLog(destination);
    },
    read: readLog,
};

export const FileForm: ReportFormInterface = {
    name: 'File',
    newWriter: function(destination) {
        return StewardReportWriter.toFile(destination);
    },
    read: readFile,
};

export type ReadReportType = Extract<ReadResultType, { readonly answer: 'Read' }>;

// Writes objects through a writer of the form, with roots taken out, and closes it, so any refusal fails the test.
export function writeReport(
    form: ReportFormInterface,
    objects: readonly StewardReportObjectType[],
    roots: readonly string[] = [],
): Uint8Array {
    const memoryWriter = new MemorySynchronousByteWriter();
    const writer = form.newWriter(memoryWriter);
    writer.setRoots(roots);
    for(const object of objects) {
        writer.write(object);
    }
    writer.close();
    return memoryWriter.bytes();
}

// Reads a report of the form, failing the test unless it reads.
export function readReport(form: ReportFormInterface, bytes: Uint8Array, options: ReadOptions): ReadReportType {
    const result = form.read(bytes, options);
    if(result.answer !== 'Read') {
        throw new Error(`the report written was refused: ${result.refusal.message}`);
    }
    return result;
}

export function typedObjects(result: ReadResultType): StewardReportObjectType[] {
    return result.objects.map(function(read) {
        return read.object;
    });
}

// Whether text is length code points, ending with the marker the writer leaves on text it cut from a longer one, as a
// check the case holds.
export function checkCut(name: string, text: string | undefined, bound: number, from: number): CheckType {
    if(text === undefined) {
        return Check.true(false, `${name} is absent`);
    }
    const characters = [...text];
    return Check.all([
        Check.equal(characters.length, bound, `${name} is ${String(characters.length)} characters`),
        Check.true(
            text.endsWith(` [cut from ${String(from)} characters]`),
            `${name} ends ${characters.slice(-40).join('')}`,
        ),
    ]);
}

export function greenVerifyReport(): StewardReportObjectType[] {
    return [
        { type: 'Begin', command: 'Verify', project: 'example', commit: ExampleCommit },
        {
            type: 'Machine',
            model: 'Mac16,9',
            chip: 'Apple M4 Max',
            cores: 16,
            memoryBytes: 68719476736,
            operatingSystem: 'macOS',
            operatingSystemVersion: '27.2',
            load: 2.4,
            toolchains: new Map([
                ['go', '1.27.4'],
                ['node', '26.1.0'],
            ]),
        },
        { type: 'StepStarted', name: 'Build', phase: 'Build' },
        {
            type: 'UnitEnded',
            step: 'Build',
            name: 'reader',
            outcome: 'Passed',
            seconds: 1.5,
            why: 'its sources changed',
            shard: { index: 2, of: 3 },
            slowest: { name: 'parse', seconds: 0.25 },
        },
        { type: 'StepEnded', name: 'Build', phase: 'Build', outcome: 'Passed', seconds: 41.2 },
        { type: 'StepEnded', name: 'Lint', phase: 'Check', outcome: 'Replayed', seconds: 0.01 },
        { type: 'StepStarted', name: 'Tests', phase: 'Test' },
        { type: 'Count', name: 'tests', value: 1204, step: 'Tests' },
        {
            type: 'Finding',
            step: 'Tests',
            file: 'source/reader.go',
            line: 12,
            column: 3,
            rule: 'Unused',
            message: 'a value is never read',
        },
        {
            type: 'Event',
            name: 'BlockBuilt',
            fields: [
                { name: 'block', value: 'stage3' },
                { name: 'units', value: 120 },
                { name: 'vouched', value: true },
            ],
        },
        {
            type: 'StepEnded',
            name: 'Tests',
            phase: 'Test',
            outcome: 'Passed',
            seconds: 778.3,
            parts: [
                { name: 'plain', seconds: 512 },
                { name: 'race', seconds: 266.3, beside: true },
            ],
        },
        { type: 'StepStarted', name: 'Speed', phase: 'Measure' },
        { type: 'Metric', name: 'build', value: 41.2, unit: 's', better: 'Lower', measured: 'Measured' },
        { type: 'Metric', name: 'tests', unit: 's', better: 'Lower', measured: 'Unchanged' },
        { type: 'StepEnded', name: 'Speed', phase: 'Measure', outcome: 'Passed', seconds: 60 },
        { type: 'Baseline', value: '{"build":41.2,"names":["a","b"]}' },
        { type: 'Landing', tree: 'ab'.repeat(20), message: 'Stamp the version' },
        { type: 'End', outcome: 'Passed', seconds: 830.1 },
    ];
}

export function redReleaseReport(): StewardReportObjectType[] {
    return [
        { type: 'Begin', command: 'Release', project: 'example' },
        { type: 'StepStarted', name: 'Build', phase: 'Build' },
        { type: 'StepEnded', name: 'Build', phase: 'Build', outcome: 'Passed', seconds: 12 },
        { type: 'StepStarted', name: 'Package', phase: 'Package' },
        { type: 'Artifact', step: 'Package', name: 'example.tar.gz', bytes: 1048576, sha256: '0f'.repeat(32) },
        {
            type: 'Failure',
            step: 'Package',
            where: 'archive',
            test: 'TestArchive',
            file: 'package/archive.go',
            line: 40,
            message: 'the archive is missing its manifest',
            lines: ['archive: writing', 'archive: no manifest'],
            rerun: 'go test ./package -run TestArchive',
        },
        { type: 'StepEnded', name: 'Package', phase: 'Package', outcome: 'Failed', seconds: 3 },
        { type: 'StepEnded', name: 'Publish', phase: 'Publish', outcome: 'Skipped', seconds: 0 },
        { type: 'End', outcome: 'Failed', seconds: 15.5 },
    ];
}

export function explainReport(): StewardReportObjectType[] {
    return [
        { type: 'Begin', command: 'Explain', project: 'example', commit: ExampleCommit },
        {
            type: 'Declaration',
            commands: [
                {
                    command: 'Verify',
                    steps: [
                        { name: 'Build', phase: 'Build', description: 'compile every package' },
                        { name: 'Tests', phase: 'Test' },
                    ],
                },
                { command: 'Measure', steps: [{ name: 'Speed', phase: 'Measure' }] },
            ],
            toolchains: new Map([['go', '1.27.4']]),
            inputs: ['STEWARD_EVENT', 'STEWARD_CACHE', 'EXAMPLE_ROOT'],
            metrics: [{ name: 'build', unit: 's', better: 'Lower' }],
            events: [
                {
                    name: 'BlockBuilt',
                    fields: [
                        { name: 'block', type: 'String' },
                        { name: 'units', type: 'Number' },
                        { name: 'vouched', type: 'Boolean' },
                    ],
                },
            ],
        },
        { type: 'End', outcome: 'Passed', seconds: 0.2 },
    ];
}
