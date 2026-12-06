/*
 * Holds release's kept artifacts to contract/Commands.md's STEWARD_ARTIFACTS: with a directory handed, every file in it
 * has an Artifact of the same name, byte count and sha256, read back from the file and hashed here, and every kept
 * Artifact has its file; with none handed, nothing is written anywhere and the Artifacts are in the report alone; a
 * name kept twice is refused, naming it; a name that starts with a dot is refused by the report's writer, kept or named;
 * an Artifact the report refuses leaves no file behind; and a STEWARD_ARTIFACTS
 * that names no directory is refused before any step.
 */

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { bytesToHex, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { sha256 } from '@nexus/source/security/cryptography/Hash';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import { MessageBound } from '@nexus/source/steward/report/StewardReportShape';
import type { RanInterface } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { readRunLog, runCommand, stepOf } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { beginJson, endJson, endReasonApart, reportJsonOf } from '@nexus/source/steward/tests/StewardTestReportJson';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-artifacts-');

Test.afterAll(function() {
    scratch.remove();
});

// The release a test runs: a dry run of the version every release names, so nothing publishes.
const releaseArguments: readonly string[] = ['release', '--version', '1.2.0', '--dry-run'];

// What the Package step keeps: one artifact handed as bytes, and one handed as a file the build left in the project.
const archiveName = 'example-darwin-arm64.tar.gz';
const archiveBytes = utf8ToBytes('the archive\n');
const checksumsName = 'checksums.txt';
const checksumsPath = 'built/checksums.txt';
const checksumsBytes = utf8ToBytes('the checksums\n');

// The most objects fillReport writes before it gives up on the report refusing one: far past what a report at its
// bound holds.
const fillerBound = 200_000;

// A release whose Package step does what keeping says, after a Compile step that passes.
function releaseKeeping(keeping: (context: StewardCommandContext) => void): ProjectInterface {
    return {
        name: 'example',
        release: {
            steps: [
                stepOf('Compile', 'Build'),
                stepOf('Package', 'Package', async function(context) {
                    keeping(context);
                    return undefined;
                }),
            ],
        },
    };
}

// Keeps the archive by its bytes and the checksums by their file.
function keepBoth(context: StewardCommandContext): void {
    context.keepArtifact(archiveName, archiveBytes);
    context.keepArtifact(checksumsName, { path: checksumsPath });
}

// A project root holding the file the build left, answering the root.
function layProject(): string {
    const root = scratch.directory();
    Assert.succeeded(
        File.write(NodePath.join(root, ...checksumsPath.split('/')), checksumsBytes, { createDirectories: true }),
    );
    return root;
}

// Writes Findings, then Counts, until the report refuses one, so the next object the step writes is refused too: no
// Count fits, and an Artifact is larger than a Count. Bounded, so a report that never fills fails its test rather than
// hanging it.
function fillReport(context: StewardCommandContext): void {
    const longest = 'a'.repeat(MessageBound);
    let written = 0;
    const writes = function(write: () => void): boolean {
        if(written > fillerBound) {
            throw new Error(`the report took ${String(fillerBound)} objects and never refused one`);
        }
        try {
            write();
            written += 1;
            return true;
        }
        catch {
            return false;
        }
    };
    const writeFinding = function(): void {
        context.finding({ rule: 'Filler', message: longest });
    };
    const writeCount = function(): void {
        context.count('filler', written);
    };
    while(writes(writeFinding)) {
        // Each Finding takes the report closer to its bound.
    }
    while(writes(writeCount)) {
        // Each Count takes the last of the room a Finding couldn't.
    }
}

// Every entry below directory, by its path relative to it.
function entriesUnder(directory: string): string[] {
    const listed = Directory.list(directory, { recursive: true });
    if(listed.outcome === 'Failure') {
        throw new Error(listed.message);
    }
    return listed.entries.map((entry) => entry.name);
}

// The bytes of the file at path, as plain bytes rather than Node's Buffer, so they compare equal to bytes made here.
function bytesAt(path: string): Uint8Array {
    const read = File.readBytes(path);
    if(read.outcome === 'Failure') {
        throw new Error(read.message);
    }
    return new Uint8Array(read.bytes);
}

// Each Artifact a run's report holds, as its name, byte count and sha256.
function artifactsOf(ran: RanInterface): { readonly name: string; readonly bytes: number; readonly sha256: string }[] {
    return readRunLog(ran).objects.flatMap(function(read) {
        return read.object.type === 'Artifact'
            ? [{ name: read.object.name, bytes: read.object.bytes, sha256: read.object.sha256 }]
            : [];
    });
}

// What an Artifact of bytes says of them.
function describedBytes(
    name: string,
    bytes: Uint8Array,
): { readonly name: string; readonly bytes: number; readonly sha256: string } {
    return { name, bytes: bytes.length, sha256: bytesToHex(sha256(bytes)) };
}

Test.group('STEWARD_ARTIFACTS', function() {
    // Every file in the directory has an Artifact of its name, bytes and sha256, read back from the file, and every
    // Artifact has its file, holding the bytes the step kept.
    Test.case('holds a file for every kept artifact and an artifact for every file', async function() {
        const root = layProject();
        const artifacts = scratch.directory();
        const ran = await runCommand(releaseKeeping(keepBoth), {
            arguments: releaseArguments,
            directory: root,
            variables: new Map([['STEWARD_ARTIFACTS', artifacts]]),
        });
        Assert.equal(ran.exit, 0, ran.standardError);
        const rows = artifactsOf(ran);
        const files = entriesUnder(artifacts);
        Assert.equal(files, [checksumsName, archiveName]);
        Assert.equal(
            files.map((name) => describedBytes(name, bytesAt(NodePath.join(artifacts, name)))),
            [...rows].sort((first, second) => (first.name < second.name ? -1 : first.name > second.name ? 1 : 0)),
        );
        Assert.equal(rows, [describedBytes(archiveName, archiveBytes), describedBytes(checksumsName, checksumsBytes)]);
        Assert.equal(entriesUnder(root), ['built', checksumsPath], 'something was written into the project');
    });

    // With no directory handed the Artifacts are said in the report alone, each sha256 still read from its bytes, and
    // nothing is written: the project holds only what the build left.
    Test.case('writes nothing anywhere when none is handed', async function() {
        const root = layProject();
        const ran = await runCommand(releaseKeeping(keepBoth), { arguments: releaseArguments, directory: root });
        Assert.equal(ran.exit, 0, ran.standardError);
        Assert.equal(artifactsOf(ran), [
            describedBytes(archiveName, archiveBytes),
            describedBytes(checksumsName, checksumsBytes),
        ]);
        Assert.equal(entriesUnder(root), ['built', checksumsPath], 'something was written into the project');
    });

    // A second artifact of a name kept already fails the step, naming it, and the directory holds the first alone,
    // with its Artifact.
    Test.case('refuses a name kept twice', async function() {
        const artifacts = scratch.directory();
        const ran = await runCommand(
            releaseKeeping(function(context) {
                context.keepArtifact(archiveName, archiveBytes);
                context.keepArtifact(archiveName, utf8ToBytes('another archive\n'));
            }),
            {
                arguments: releaseArguments,
                directory: layProject(),
                variables: new Map([['STEWARD_ARTIFACTS', artifacts]]),
            },
        );
        Assert.equal(ran.exit, 1, ran.standardError);
        Assert.contains(ran.standardError, `the artifact ${archiveName} was kept already`, ran.standardError);
        Assert.equal(entriesUnder(artifacts), [archiveName]);
        Assert.equal(bytesAt(NodePath.join(artifacts, archiveName)), archiveBytes);
        Assert.equal(artifactsOf(ran), [describedBytes(archiveName, archiveBytes)]);
    });

    // An Artifact the report refuses, here for a report already at its bound, takes its file away again, so the
    // directory holds no file without its Artifact. The report itself is cut short, so the test reads the refusal the
    // step was handed rather than the report.
    Test.case('leaves no file behind an artifact the report refuses', async function() {
        const artifacts = scratch.directory();
        let refused = '';
        const ran = await runCommand(
            releaseKeeping(function(context) {
                fillReport(context);
                try {
                    context.keepArtifact(archiveName, archiveBytes);
                }
                catch(error) {
                    refused = errorMessage(error);
                }
            }),
            {
                arguments: releaseArguments,
                directory: layProject(),
                variables: new Map([['STEWARD_ARTIFACTS', artifacts]]),
            },
        );
        Assert.notEqual(ran.exit, 0, ran.standardError);
        Assert.contains(refused, 'ReportTooLarge', `keepArtifact was answered: ${refused}`);
        Assert.equal(entriesUnder(artifacts), []);
    });

    // A name that starts with a dot is refused by the report's writer, whether the step keeps its bytes or names what was
    // published elsewhere, so the step fails, the report holds no such Artifact, and the directory holds no file.
    Test.table(
        'refuses a name that starts with a dot',
        [
            {
                name: 'kept with its bytes',
                keeping: function(context: StewardCommandContext): void {
                    context.keepArtifact('.example.tar.gz', archiveBytes);
                },
            },
            {
                name: 'named as published elsewhere',
                keeping: function(context: StewardCommandContext): void {
                    context.artifact({ ...describedBytes('.example.tar.gz', archiveBytes) });
                },
            },
        ],
        async function(_, row) {
            const artifacts = scratch.directory();
            let refused = '';
            const ran = await runCommand(
                releaseKeeping(function(context) {
                    try {
                        row.keeping(context);
                    }
                    catch(error) {
                        refused = errorMessage(error);
                        throw error;
                    }
                }),
                {
                    arguments: releaseArguments,
                    directory: layProject(),
                    variables: new Map([['STEWARD_ARTIFACTS', artifacts]]),
                },
            );
            Assert.equal(ran.exit, 1, ran.standardError);
            Assert.contains(refused, 'ValueNotInSet', `the step was answered: ${refused}`);
            Assert.equal(artifactsOf(ran), []);
            Assert.equal(entriesUnder(artifacts), []);
        },
    );

    // A STEWARD_ARTIFACTS that names no directory is refused before any step, exit 2, naming it.
    Test.table(
        'refuses what names no directory',
        [
            {
                name: 'a file',
                given: checksumsPath,
                says: 'STEWARD_ARTIFACTS names a file, and it must name a directory',
            },
            { name: 'nothing', given: 'missing', says: 'STEWARD_ARTIFACTS names no directory that can be read' },
            { name: 'an empty value', given: '', says: 'STEWARD_ARTIFACTS is set but empty' },
        ],
        async function(_, row) {
            let stepsRun = 0;
            const ran = await runCommand(
                releaseKeeping(function() {
                    stepsRun += 1;
                }),
                {
                    arguments: releaseArguments,
                    directory: layProject(),
                    variables: new Map([['STEWARD_ARTIFACTS', row.given]]),
                },
            );
            Assert.equal(ran.exit, 2, ran.standardError);
            Assert.equal(stepsRun, 0, 'a step ran');
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Release'), endJson('Refused')]);
            Assert.contains(report.reason, row.says, report.reason);
        },
    );
});
