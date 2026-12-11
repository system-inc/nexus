// Holds ProcessLock to one holder at a time, in this process and between processes, and to letting go when its holder
// is released or killed.

// Dependencies - Nexus
import { ProcessLock } from '@nexus/source/coordination/ProcessLock';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import type { ProgramChildInterface } from '@nexus/source/system/ProgramTypes';
import { typeScriptProgramArguments } from '@nexus/source/system/TypeScriptProgram';
import { Test, type TestContext } from '@nexus/source/testing/Test';

// The module under test, by its path, for a child's script to import.
const processLockModule = Path.join(import.meta.dirname, 'ProcessLock.ts');

/*
 * A program that tries the lock at the path it is given and writes how it went on one line: Acquired, or the failure's
 * kind. Told Hold, it keeps a lock it took until it is stopped; otherwise it lets go and ends.
 */
const tryLockScript =
    `import { ProcessLock } from ${encodeJson(processLockModule)};\n` +
    'const [lockPath, hold] = process.argv.slice(2);\n' +
    'const acquired = ProcessLock.tryAcquire(lockPath);\n' +
    "process.stdout.write((acquired.outcome === 'Success' ? 'Acquired' : acquired.failure) + '\\n');\n" +
    "if(acquired.outcome === 'Success' && hold === 'Hold') setInterval(function() {}, 60_000);\n" +
    "else if(acquired.outcome === 'Success') acquired.lock.release();\n";

/*
 * Starts the program trying the lock at lockPath as a child the case holds, and answers it with the line it wrote.
 * When the case ends, pass or fail, the child is stopped by its own handle with `SIGKILL`, which a child holding the
 * lock otherwise waits out forever, and waited for. A child that has exited is sent nothing.
 */
async function startLockChild(
    testContext: TestContext,
    lockPath: string,
    hold: 'Hold' | 'Release',
): Promise<{ readonly child: ProgramChildInterface; readonly line: string }> {
    const script = Path.join(testContext.temporaryDirectory(), 'TriesTheLock.ts');
    if(File.missing(script)) {
        Assert.succeeded(File.write(script, tryLockScript));
    }
    const started = await Program.startChild(
        Process.runtimePath(),
        typeScriptProgramArguments(script, [lockPath, hold]),
        { standardOutput: 'Stream' },
    );
    Assert.succeeded(started);
    testContext.afterTest(async function() {
        started.child.stop('SIGKILL');
        await started.child.ended;
    });
    const next = await started.child.standardOutput.lines().next();
    if(next.done === true) {
        return Assert.fail('the child ended before it said how the lock went');
    }
    Assert.succeeded(next.value);
    return { child: started.child, line: next.value.line };
}

Test.group('ProcessLock', function() {
    Test.case(
        'a second take in the same process fails Held, and succeeds once the first lets go',
        function(testContext) {
            const lockPath = Path.join(testContext.temporaryDirectory(), 'locks', 'one.lock.sqlite');
            const first = ProcessLock.tryAcquire(lockPath);
            Assert.succeeded(first);

            const second = ProcessLock.tryAcquire(lockPath);
            Assert.failed(second, { message: `${lockPath}: another holder has the lock` });
            Assert.equal(second.failure, 'Held');

            first.lock.release();
            // Letting go twice does nothing the second time
            first.lock.release();
            const third = ProcessLock.tryAcquire(lockPath);
            Assert.succeeded(third);
            third.lock.release();
        },
    );

    Test.case(
        'a take in another process fails Held while this one holds it, and succeeds after',
        async function(testContext) {
            const lockPath = Path.join(testContext.temporaryDirectory(), 'shared.lock.sqlite');
            const held = ProcessLock.tryAcquire(lockPath);
            Assert.succeeded(held);

            const whileHeld = await startLockChild(testContext, lockPath, 'Release');
            Assert.equal(whileHeld.line, 'Held');
            Assert.succeeded(await whileHeld.child.ended);

            held.lock.release();
            const afterRelease = await startLockChild(testContext, lockPath, 'Release');
            Assert.equal(afterRelease.line, 'Acquired');
            Assert.succeeded(await afterRelease.child.ended);
        },
    );

    Test.case('a holder that is killed lets go of the lock', async function(testContext) {
        const lockPath = Path.join(testContext.temporaryDirectory(), 'killed.lock.sqlite');
        const holder = await startLockChild(testContext, lockPath, 'Hold');
        Assert.equal(holder.line, 'Acquired');

        const whileAlive = ProcessLock.tryAcquire(lockPath);
        Assert.failed(whileAlive);
        Assert.equal(whileAlive.failure, 'Held');

        holder.child.stop('SIGKILL');
        const ended = await holder.child.ended;
        Assert.failed(ended);
        Assert.equal(ended.signal, 'SIGKILL');

        // The operating system drops the file locks as it reaps the process, which ended has already seen
        const afterKill = ProcessLock.tryAcquire(lockPath);
        Assert.succeeded(afterKill);
        afterKill.lock.release();
    });

    Test.case('a lock whose database cannot be opened answers why, rather than Held', function(testContext) {
        const lockPath = Path.join(testContext.temporaryDirectory(), 'not-a-database.lock.sqlite');
        Assert.succeeded(File.write(lockPath, 'this is not a SQLite database, and is long enough to show it'));
        const acquired = ProcessLock.tryAcquire(lockPath);
        Assert.failed(acquired);
        Assert.equal(acquired.failure, 'NotADatabase');
    });
});
