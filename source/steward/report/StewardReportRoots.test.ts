// Holds the report to keeping the machine's paths out: a root is taken out of free text only where it stands as a
// whole path, and a field held to a grammar is written as given, refused rather than rewritten when it names a path
// on the machine.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { StewardReportObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import { Refusal } from '@nexus/source/steward/report/StewardReportReasons';
import { relativeToRoots } from '@nexus/source/steward/report/StewardReportRoots';
import { FileForm, LogForm, readReport, typedObjects } from '@nexus/source/steward/tests/StewardTestReportExamples';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';
import { Test } from '@nexus/source/testing/Test';

const root = '/work/project';
const resolved = '/private/work/project';

// A path under a root becomes relative to it and the root alone becomes `.`, while a sibling that starts with the
// same letters, a longer path that ends with them, and a root that is empty or `/` alone are left as they are.
Test.group('relativeToRoots', function() {
    Test.table(
        'takes out each root where it stands as a whole path',
        [
            {
                name: 'a path under the root',
                text: '/work/project/a/b.go:3: x',
                roots: [root],
                expected: 'a/b.go:3: x',
            },
            { name: 'the root itself', text: 'cd /work/project', roots: [root], expected: 'cd .' },
            {
                name: 'the root quoted',
                text: '"/work/project" is the root',
                roots: [root],
                expected: '"." is the root',
            },
            {
                name: 'a root given with a trailing slash',
                text: 'cd /work/project/',
                roots: ['/work/project/'],
                expected: 'cd ',
            },
            {
                name: 'a path under a root given with a trailing slash',
                text: '/work/project/a.go',
                roots: ['/work/project//'],
                expected: 'a.go',
            },
            {
                name: "a root followed by a sentence's period",
                text: 'see /work/project.',
                roots: [root],
                expected: 'see ..',
            },
            {
                name: 'a root followed by a period and a space',
                text: 'in /work/project. Then',
                roots: [root],
                expected: 'in .. Then',
            },
            {
                name: 'siblings',
                text: '/work/project.old/a and /work/project-old/a',
                roots: [root],
                expected: '/work/project.old/a and /work/project-old/a',
            },
            { name: 'a sibling past ASCII', text: '/work/projecté/a', roots: [root], expected: '/work/projecté/a' },
            {
                name: 'a longer path ending with the root',
                text: '/mirror/work/project/a',
                roots: [root],
                expected: '/mirror/work/project/a',
            },
            { name: 'no root in the text', text: 'no root here', roots: [root], expected: 'no root here' },
            { name: 'the root slash alone', text: '/a/b', roots: ['/'], expected: '/a/b' },
            { name: 'an empty root', text: '/a/b', roots: [''], expected: '/a/b' },
            { name: 'a Windows root', text: 'C:\\work\\project\\a.go', roots: ['C:\\work\\project'], expected: 'a.go' },
            {
                name: 'a root twice, a sibling between',
                text: '/work/project/a /work/project-old /work/project',
                roots: [root],
                expected: 'a /work/project-old .',
            },
            {
                name: 'each root in turn',
                text: '/work/project/a and /private/work/project/b',
                roots: [root, resolved],
                expected: 'a and b',
            },
        ],
        function(_, given) {
            Assert.equal(relativeToRoots(given.text, given.roots), given.expected);
        },
    );
});

// Forty lines naming files under the root. The last one's root would straddle the 400th character, so it is taken
// out first and the cut never halves it.
const lines: readonly string[] = [
    ...Array.from({ length: 39 }, function(_, index) {
        return `${root}/reader/frames.go:${String(index + 1)}: misread`;
    }),
    `${'x'.repeat(380)} ${root}/reader/frames.go`,
];

// The report the writer is handed: a root in a unit's name and why, a Finding's message, a Failure's every free
// field, and an Event's text, beside a sibling and a longer path the root must not be taken out of.
const objects: readonly StewardReportObjectType[] = [
    { type: 'Begin', command: 'Verify', project: 'example' },
    { type: 'StepStarted', name: 'Tests', phase: 'Test' },
    {
        type: 'UnitEnded',
        step: 'Tests',
        name: `${root}/reader`,
        outcome: 'Passed',
        seconds: 1,
        why: `its files under ${resolved}/reader changed`,
    },
    {
        type: 'Finding',
        step: 'Tests',
        file: 'reader/frames.go',
        rule: 'Vet',
        message: `see ${root}/reader/frames.go, and ${root}.`,
    },
    {
        type: 'Failure',
        step: 'Tests',
        where: root,
        file: 'reader/frames.go',
        message: `in ${root}-old and /elsewhere${root}, not ours`,
        lines,
        rerun: `cd ${root} && go test ./reader`,
    },
    { type: 'Event', name: 'Said', fields: [{ name: 'text', value: `${resolved}/out.txt` }] },
    { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Failed', seconds: 1 },
    { type: 'End', outcome: 'Failed', seconds: 2 },
];

// The writer takes every root it was handed out of every free text, before the text is cut to its bound, so a cut
// never halves a root, and leaves text held to a grammar as it was given.
Test.table(
    'the writer takes out the roots',
    [
        { name: 'a log', form: LogForm },
        { name: 'a file', form: FileForm },
    ],
    function(_, row) {
        const memoryWriter = new MemorySynchronousByteWriter();
        const writer = row.form.newWriter(memoryWriter);
        writer.setRoots([root, resolved]);
        for(const object of objects) {
            writer.write(object);
        }
        writer.close();
        const read = typedObjects(readReport(row.form, memoryWriter.bytes(), { exit: 1 }));
        const unit = read[2];
        const finding = read[3];
        const failure = read[4];
        const event = read[5];
        if(
            unit?.type !== 'UnitEnded' ||
            finding?.type !== 'Finding' ||
            failure?.type !== 'Failure' ||
            event?.type !== 'Event'
        ) {
            throw new Error('the report read back holds other objects');
        }
        Assert.equal(unit.name, 'reader');
        Assert.equal(unit.why, 'its files under reader changed');
        Assert.equal(finding.file, 'reader/frames.go');
        Assert.equal(finding.message, 'see reader/frames.go, and ..');
        Assert.equal(failure.where, '.');
        Assert.equal(failure.message, `in ${root}-old and /elsewhere${root}, not ours`);
        Assert.equal(failure.lines?.[28], 'reader/frames.go:39: misread');
        Assert.equal(failure.lines?.[29], `${'x'.repeat(380)} reader/frames.go`);
        Assert.equal(failure.rerun, 'cd . && go test ./reader');
        Assert.equal(event.fields[0]?.value, 'out.txt');
        // A file's text is the objects themselves, so no path under the root may be left anywhere in it.
        if(row.form === FileForm) {
            const text = memoryWriter.text();
            Assert.true(!text.includes(`${root}/`), `the file still holds ${root}/:\n${text}`);
        }
    },
);

// A field held to a grammar is never rewritten: a Finding's file naming a path under the root is refused as a path
// on the machine, though the same path in its message is taken out.
Test.table(
    'the writer leaves exact fields as given',
    [
        { name: 'a log', form: LogForm },
        { name: 'a file', form: FileForm },
    ],
    function(_, row) {
        const writer = row.form.newWriter(new MemorySynchronousByteWriter());
        writer.setRoots([root]);
        writer.write({ type: 'Begin', command: 'Verify', project: 'example' });
        writer.write({ type: 'StepStarted', name: 'Tests', phase: 'Test' });
        const refusal = Assert.throws(function() {
            writer.write({
                type: 'Finding',
                step: 'Tests',
                file: `${root}/a.go`,
                rule: 'R',
                message: `${root}/a.go`,
            });
        });
        Assert.instanceOf(refusal, Refusal, `the writer answered ${String(refusal)}`);
        Assert.equal(refusal.reason, 'ValueNotInSet');
        Assert.equal(refusal.field, 'file');
    },
);
