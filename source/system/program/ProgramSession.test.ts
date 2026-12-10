// Dependencies - Nexus
import { waitUntil } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { Process } from '@nexus/source/system/Process';
import { ProgramSession } from '@nexus/source/system/program/ProgramSession';
import { Test } from '@nexus/source/testing/Test';

Test.case('closing joins a pending start and reaps only the children it owns', async function() {
    const session = new ProgramSession();
    const independent = new ProgramSession();
    try {
        const sibling = await independent.startChild(Process.runtimePath(), ['-e', 'process.stdin.resume()'], {
            input: 'Written',
        });
        const pending = session.startChild(Process.runtimePath(), ['-e', 'process.stdin.resume()'], {
            input: 'Written',
        });
        const closing = session.close();
        const child = await pending;
        Assert.same(session.close(), closing);
        await closing;
        Assert.same((await child.exited).signal, 'SIGKILL');
        sibling.endInput();
        Assert.same((await sibling.exited).exitCode, 0);
    }
    finally {
        await Promise.all([session.close(), independent.close()]);
    }
});

Test.case('a failed start closes programs that started successfully', async function(testContext) {
    const session = new ProgramSession();
    try {
        const first = await session.startChild(Process.runtimePath(), ['-e', 'process.stdin.resume()'], {
            input: 'Written',
        });
        await Assert.rejects(session.startChild(Path.join(testContext.temporaryDirectory(), 'missing'), []));
        await session.closed;
        Assert.same((await first.exited).signal, 'SIGKILL');
    }
    finally {
        await session.close();
    }
});

Test.case(
    'closing releases a pipe still held by a descendant after the owned process exits',
    async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const release = Path.join(directory, 'release');
        const finished = Path.join(directory, 'finished');
        const session = new ProgramSession();
        // The descendant ends on the test's release file, including on failure. It has its own final time bound.
        const descendant = `
        const fs = require('node:fs');
        const timer = setInterval(() => {
            if(fs.existsSync(process.argv[1])) { clearInterval(timer); fs.writeFileSync(process.argv[2], 'done'); }
        }, 10);
        setTimeout(() => process.exit(1), 30_000).unref();
    `;
        const parent = `
        const p = require('node:child_process').spawn(process.execPath, ['-e', process.argv[1], process.argv[2], process.argv[3]], {stdio: ['ignore', 'inherit', 'ignore']});
        p.unref();
    `;
        try {
            const child = await session.startChild(
                Process.runtimePath(),
                ['-e', parent, descendant, release, finished],
                {
                    standardOutput: {
                        write() {
                            /* The pipe is held open without writing. */
                        },
                    },
                },
            );
            Assert.same((await child.exited).exitCode, 0);
            await session.close();
            Assert.false(File.exists(finished));
        }
        finally {
            requireSuccessOutcome(File.write(release, 'release'));
            await session.close();
            await waitUntil(() => File.exists(finished), { timeoutInMilliseconds: 5_000 });
        }
    },
);
