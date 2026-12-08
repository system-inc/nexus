// Holds Processes to what it reads of ps, by fixed listings for the reading and by a child of this test's own for
// the machine's processes.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Processes, processesFromListing } from '@nexus/source/system/Processes';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

Test.group('processesFromListing', function() {
    Test.case('reads each line into a process, the command whole with its spaces', function() {
        const listing =
            '    1     0     1  28096 25-04:03:26 /sbin/launchd\n' +
            '  170     1   170   1920    09:31:06 /Applications/Some App.app/Contents/MacOS/Some App --flag=a b\n' +
            ' 9001   170  9001      0       00:07 \n';
        Assert.equal(processesFromListing(listing), {
            outcome: 'Success',
            processes: [
                {
                    processIdentifier: 1,
                    parentProcessIdentifier: 0,
                    processGroupIdentifier: 1,
                    residentMemoryInBytes: 28096 * 1024,
                    elapsedInSeconds: ((25 * 24 + 4) * 60 + 3) * 60 + 26,
                    command: '/sbin/launchd',
                },
                {
                    processIdentifier: 170,
                    parentProcessIdentifier: 1,
                    processGroupIdentifier: 170,
                    residentMemoryInBytes: 1920 * 1024,
                    elapsedInSeconds: (9 * 60 + 31) * 60 + 6,
                    command: '/Applications/Some App.app/Contents/MacOS/Some App --flag=a b',
                },
                {
                    processIdentifier: 9001,
                    parentProcessIdentifier: 170,
                    processGroupIdentifier: 9001,
                    residentMemoryInBytes: 0,
                    elapsedInSeconds: 7,
                    command: '',
                },
            ],
        });
    });

    Test.case('answers no processes for an empty listing', function() {
        Assert.equal(processesFromListing(''), { outcome: 'Success', processes: [] });
    });

    Test.case('answers Unreadable for a line it cannot read, naming the line', function() {
        Assert.equal(processesFromListing('  12 not a process\n'), {
            outcome: 'Failure',
            failure: 'Unreadable',
            message: "cannot list the processes: ps wrote '  12 not a process'",
        });
    });
});

/*
 * ps starts on a developer's machine, and fails to start inside steward's commit sandbox, which refuses its binary. The
 * cases that read the real process table say so as a skip there, rather than failing where nothing can be asked.
 */
const processTableSkip =
    Processes.list().outcome === 'Success'
        ? undefined
        : "this machine's processes can't be listed here: ps can't start, as inside steward's commit sandbox";

Test.group('Processes', function() {
    Test.case(
        'finds a child this test started, with this process as its parent',
        { skip: processTableSkip },
        async function(testContext) {
            const started = await Program.startChild(process.execPath, [
                '--eval',
                "process.stdout.write('up\\n'); setInterval(() => {}, 1000);",
                'processes-marker',
            ]);
            Assert.succeeded(started);
            // Stopped however the case ends, so a failed claim never leaves a child holding the run open.
            testContext.afterTest(async function() {
                started.child.stop();
                await started.child.ended;
            });
            const lines = started.child.standardOutput.lines();
            Assert.equal(await lines.next(), { done: false, value: { outcome: 'Success', line: 'up' } });

            const found = Processes.find(started.child.processIdentifier);
            Assert.succeeded(found);
            const foundProcess = Assert.exists(found.process);
            Assert.equal(foundProcess.parentProcessIdentifier, process.pid);
            Assert.contains(foundProcess.command, 'processes-marker');
            Assert.atLeast(foundProcess.residentMemoryInBytes, 1);

            const listed = Processes.list();
            Assert.succeeded(listed);
            Assert.true(
                listed.processes.some(function(entry) {
                    return entry.processIdentifier === started.child.processIdentifier;
                }),
            );
        },
    );

    Test.case('answers no process for one that has exited', { skip: processTableSkip }, async function() {
        const started = await Program.startChild(process.execPath, ['--eval', '0']);
        Assert.succeeded(started);
        Assert.succeeded(await started.child.ended);
        Assert.equal(Processes.find(started.child.processIdentifier), { outcome: 'Success', process: undefined });
    });

    Test.case('throws a RangeError for a number that names no one process', function() {
        for(const processIdentifier of [0, -1, 1.5, Number.NaN]) {
            Assert.throws(
                function() {
                    return Processes.find(processIdentifier);
                },
                { name: 'RangeError' },
            );
        }
    });
});
