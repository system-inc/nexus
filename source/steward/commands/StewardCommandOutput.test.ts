// Holds the line guard to what a frame needs: a frame always starts its own line, whether standard output, standard
// error or both were left mid-line before it, so a log that joins the two streams still reads whole. The last case runs
// a real Node child that leaves half a line on each stream and reads the joined log back.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { LineGuard, writeText } from '@nexus/source/steward/commands/StewardCommandOutput';
import { stewardCommandRun } from '@nexus/source/steward/commands/StewardCommandRun';
import { runToolCommand } from '@nexus/source/steward/commands/StewardCommandTools';
import { readLog } from '@nexus/source/steward/report/StewardReportReader';
import { stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';
import { Process } from '@nexus/source/system/Process';
import { Test } from '@nexus/source/testing/Test';
import { ClockManualAdapter } from '@nexus/source/time/clock/ClockManualAdapter';

// A guard over one joined log, as a runner that reads both streams as one sees it.
function joinedGuard(): { readonly log: MemorySynchronousByteWriter; readonly guard: LineGuard } {
    const log = new MemorySynchronousByteWriter();
    return { log, guard: new LineGuard(log, log) };
}

Test.table(
    'a line written through the line start view starts its own line',
    [
        { name: 'after nothing', output: '', error: '', joined: 'frame\n' },
        { name: 'after whole lines on both streams', output: 'out\n', error: 'error\n', joined: 'out\nerror\nframe\n' },
        { name: 'after half a line on standard output', output: 'out', error: '', joined: 'out\nframe\n' },
        { name: 'after half a line on standard error', output: '', error: 'error', joined: 'error\nframe\n' },
        { name: 'after half a line on each stream', output: 'out', error: 'error', joined: 'outerror\nframe\n' },
        {
            name: 'after half a line on standard error that came after a whole one on standard output',
            output: 'out\n',
            error: 'error',
            joined: 'out\nerror\nframe\n',
        },
    ],
    function(_, row) {
        const { log, guard } = joinedGuard();
        writeText(guard, row.output);
        writeText(guard.standardError, row.error);
        writeText(guard.lineStart, 'frame\n');
        Assert.equal(log.text(), row.joined);
    },
);

Test.case('standard error left mid-line again after a frame gets another newline before the next', function() {
    const { log, guard } = joinedGuard();
    writeText(guard.standardError, 'one');
    writeText(guard.lineStart, 'frame 1\n');
    writeText(guard.standardError, 'two');
    writeText(guard.lineStart, 'frame 2\n');
    writeText(guard.standardError, 'three\n');
    writeText(guard.lineStart, 'frame 3\n');
    Assert.equal(log.text(), 'one\nframe 1\ntwo\nframe 2\nthree\nframe 3\n');
});

Test.case('an empty write leaves where the line stands as it was', function() {
    const { log, guard } = joinedGuard();
    writeText(guard.standardError, 'half');
    guard.standardError.write(utf8ToBytes(''));
    writeText(guard.lineStart, 'frame\n');
    Assert.equal(log.text(), 'half\nframe\n');
});

Test.case(
    'a program a step ran that left half a line on each stream still leaves a joined log that reads whole',
    async function() {
        const log = new MemorySynchronousByteWriter();
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context) {
                await context.runTool({
                    name: 'node',
                    arguments: ['-e', 'process.stdout.write("half out"); process.stderr.write("half error")'],
                });
                return undefined;
            }),
        );
        const exit = await stewardCommandRun(project, ['verify', '--report', 'Log'], {
            standardOutput: log,
            standardError: log,
            variables: new Map(),
            workingDirectory: Process.workingDirectory(),
            standardOutputIsTerminal: false,
            clock: new ClockManualAdapter(),
            tools: {
                find: function(name: string): string | undefined {
                    return name === 'node' ? Process.runtimePath() : undefined;
                },
                run: runToolCommand,
            },
        });
        Assert.equal(exit, 0, log.text());
        Assert.contains(log.text(), 'half error', log.text());
        const read = readLog(log.bytes(), { exit });
        Assert.equal(read.answer, 'Read', log.text());
    },
);
