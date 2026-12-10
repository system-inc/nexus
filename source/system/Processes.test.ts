// Holds Processes to what it reads of ps and lsof, by fixed listings for the reading and by a child of this test's own
// for the machine's processes.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { Process } from '@nexus/source/system/Process';
import {
    currentProcesses,
    Processes,
    type ProcessesAdapterInterface,
    type RunningProcessInterface,
    runWithProcesses,
} from '@nexus/source/system/Processes';
import { Program, type ProgramAdapterInterface, runWithProgram } from '@nexus/source/system/Program';
import {
    namesUnixSocket,
    processesFromListing,
    ProcessesNativeAdapter,
    processIdentifiersHoldingFiles,
} from '@nexus/source/system/processes/ProcessesNativeAdapter';
import { scriptedBlockingRun } from '@nexus/source/testing/ProgramScript';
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
            reason: "ps wrote '  12 not a process'",
        });
    });
});

// What `lsof -n -P -w -U -F pn` wrote on macOS: a server holding its socket's path on three descriptors, the one it
// listens on and two it accepted, beside processes holding other sockets and the peer addresses macOS gives a client.
const recordedUnixSocketFields = [
    'p425',
    'f6',
    'n->0xf855d026e4778cd9',
    'p2310',
    'f6',
    'n/Users/someone/.colima/_lima/_networks/user-v2/user-v2_ep.sock',
    'f10',
    'n->0x149e8e6a092db6c2',
    'p83129',
    'f7',
    'n->0xb5bf9eeb99632403',
    'f20',
    'n/private/tmp/codex-daemon-501/41576157df1f',
    'f31',
    'n/private/tmp/codex-daemon-501/41576157df1f',
    'f36',
    'n/private/tmp/codex-daemon-501/41576157df1f',
    'p16907',
    'f12',
    'n->0x0e05a3b0b2a12bb5',
    '',
].join('\n');

// What `lsof -n -P -w -iTCP:2472 -sTCP:LISTEN -F pn` wrote: one server listening on IPv4 and IPv6 alike.
const recordedTcpListenerFields = ['p8524', 'f13', 'n*:2472', 'f14', 'n[::1]:2472', ''].join('\n');

Test.group('processIdentifiersHoldingFiles', function() {
    Test.case('names each process holding the file once, however many descriptors it holds it on', function() {
        Assert.equal(
            processIdentifiersHoldingFiles(recordedUnixSocketFields, function(name) {
                return name === '/private/tmp/codex-daemon-501/41576157df1f';
            }),
            { outcome: 'Success', processIdentifiers: [83129] },
        );
    });

    Test.case('names every process a listener on a port, each once, in the order listed', function() {
        Assert.equal(
            processIdentifiersHoldingFiles(`${recordedTcpListenerFields}p9001\nf3\nn127.0.0.1:2472\n`, function() {
                return true;
            }),
            { outcome: 'Success', processIdentifiers: [8524, 9001] },
        );
    });

    Test.case('answers no process for a listing with nothing in it, as lsof writes when nothing matches', function() {
        Assert.equal(
            processIdentifiersHoldingFiles('', function() {
                return true;
            }),
            { outcome: 'Success', processIdentifiers: [] },
        );
    });

    Test.case('answers no process when no file is the one asked for', function() {
        Assert.equal(
            processIdentifiersHoldingFiles(recordedUnixSocketFields, function(name) {
                return name === '/tmp/nothing.sock';
            }),
            { outcome: 'Success', processIdentifiers: [] },
        );
    });

    Test.table(
        'answers Unreadable for a line that is no field of lsof, naming the line',
        [
            { name: 'a process id that is no number', fields: 'pabc\nn/tmp/a.sock\n', line: 'pabc' },
            { name: 'a file before any process', fields: 'f3\nn/tmp/a.sock\n', line: 'f3' },
            { name: 'a line that names no kind', fields: 'p12\n f3\n', line: ' f3' },
        ],
        function(_, row) {
            Assert.equal(
                processIdentifiersHoldingFiles(row.fields, function() {
                    return true;
                }),
                {
                    outcome: 'Failure',
                    failure: 'Unreadable',
                    reason: `lsof wrote '${row.line}'`,
                },
            );
        },
    );
});

Test.group('namesUnixSocket', function() {
    Test.case("reads macOS's bare path and Linux's path with the socket's kind after it", function() {
        Assert.true(namesUnixSocket('/run/app.sock', '/run/app.sock'));
        Assert.true(namesUnixSocket('/run/app.sock type=STREAM (LISTEN)', '/run/app.sock'));
    });

    Test.case('refuses a path that only begins the same way', function() {
        Assert.false(namesUnixSocket('/run/app.sock.old', '/run/app.sock'));
        Assert.false(namesUnixSocket('->0xb5bf9eeb99632403', '/run/app.sock'));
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
            const started = await Program.startChild(Process.runtimePath(), [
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
        const started = await Program.startChild(Process.runtimePath(), ['--eval', '0']);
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

    Test.case('throws a RangeError for a number that names no TCP port, before asking lsof', function() {
        for(const port of [0, -1, 65536, 80.5, Number.NaN]) {
            Assert.throws(
                function() {
                    return Processes.listeningOnTcpPort(port);
                },
                { name: 'RangeError' },
            );
        }
    });
});

Test.group('runWithProcesses', function() {
    Test.case(
        "`Processes` asks the process table the work was handed, and the machine's outside the run",
        async function() {
            const server: RunningProcessInterface = {
                processIdentifier: 4242,
                parentProcessIdentifier: 1,
                processGroupIdentifier: 4242,
                residentMemoryInBytes: 1024,
                elapsedInSeconds: 60,
                command: 'server --port 8080',
            };
            const table: ProcessesAdapterInterface = {
                listProcesses: function() {
                    return { outcome: 'Success', processes: [server] };
                },
                socketHolders: function(socket) {
                    const listening = 'tcpListeningPort' in socket && socket.tcpListeningPort === 8080;
                    return { outcome: 'Success', processIdentifiers: listening ? [server.processIdentifier] : [] };
                },
            };

            const answered = await runWithProcesses(table, async function() {
                await Promise.resolve();
                return { found: Processes.find(4242), listening: Processes.listeningOnTcpPort(8080) };
            });

            Assert.equal(answered, {
                found: { outcome: 'Success', process: server },
                listening: { outcome: 'Success', processes: [server] },
            });
            Assert.equal(currentProcesses(), ProcessesNativeAdapter);
        },
    );

    Test.case("the machine's own table asks ps through the Program in effect", function(testContext) {
        const program = testContext.fakeOf<ProgramAdapterInterface>('Program', {
            runBlocking: function() {
                return scriptedBlockingRun({
                    processIdentifier: 9,
                    standardOutput: ' 4242     1  4242      1       01:00 server --port 8080\n',
                });
            },
        });

        const found = runWithProgram(program, function() {
            return Processes.find(4242);
        });

        Assert.succeeded(found);
        Assert.equal(found.process?.command, 'server --port 8080');
        Assert.equal(program.calls.runBlocking[0]?.[0].command, 'ps');
        Assert.equal(program.calls.runBlocking[0]?.[0].commandArguments, [
            '-p',
            '4242',
            '-ww',
            '-o',
            'pid=,ppid=,pgid=,rss=,etime=,command=',
        ]);
    });

    Test.case("the machine's own table asks lsof for a port's listeners and ps for them by id", function(testContext) {
        const program = testContext.fakeOf<ProgramAdapterInterface>('Program', {
            runBlocking: function(specification) {
                return scriptedBlockingRun({
                    processIdentifier: 9,
                    standardOutput:
                        specification.command === 'lsof'
                            ? recordedTcpListenerFields
                            : ' 8524     1  8524      1       01:00 server --port 2472\n',
                });
            },
        });

        const listening = runWithProgram(program, function() {
            return Processes.listeningOnTcpPort(2472);
        });

        Assert.succeeded(listening);
        Assert.equal(
            listening.processes.map(function(entry) {
                return entry.processIdentifier;
            }),
            [8524],
        );
        Assert.equal(program.calls.runBlocking[0]?.[0].commandArguments, [
            '-n',
            '-P',
            '-w',
            '-iTCP:2472',
            '-sTCP:LISTEN',
            '-F',
            'pn',
        ]);
        Assert.equal(program.calls.runBlocking[1]?.[0].commandArguments.slice(0, 2), ['-p', '8524']);
    });
});

// A process a table of a test's own lists.
function runningProcess(processIdentifier: number, command: string): RunningProcessInterface {
    return {
        processIdentifier,
        parentProcessIdentifier: 1,
        processGroupIdentifier: processIdentifier,
        residentMemoryInBytes: 1024,
        elapsedInSeconds: 60,
        command,
    };
}

Test.group('Processes over a table of its own', function() {
    Test.case('keeps only the processes asked for by id, so a table may answer all of them', function() {
        const server = runningProcess(4242, 'server --port 8080');
        const other = runningProcess(7, 'other');
        const table: ProcessesAdapterInterface = {
            listProcesses: function() {
                return { outcome: 'Success', processes: [other, server] };
            },
            socketHolders: function() {
                return { outcome: 'Success', processIdentifiers: [server.processIdentifier] };
            },
        };

        runWithProcesses(table, function() {
            Assert.equal(Processes.find(4242), { outcome: 'Success', process: server });
            Assert.equal(Processes.find(9001), { outcome: 'Success', process: undefined });
            Assert.equal(Processes.listeningOnTcpPort(8080), { outcome: 'Success', processes: [server] });
            Assert.equal(Processes.list(), { outcome: 'Success', processes: [other, server] });
        });
    });

    Test.case('asks for no listing when nothing holds the socket', function(testContext) {
        const table = testContext.fakeOf<ProcessesAdapterInterface>('Processes', {
            socketHolders: function() {
                return { outcome: 'Success', processIdentifiers: [] };
            },
        });

        runWithProcesses(table, function() {
            Assert.equal(Processes.listeningOnTcpPort(8080), { outcome: 'Success', processes: [] });
            Assert.equal(Processes.holdingUnixSocket('/run/nothing.sock'), { outcome: 'Success', processes: [] });
        });
        Assert.equal(table.calls.socketHolders, [
            [{ tcpListeningPort: 8080 }],
            [{ unixSocketPaths: ['/run/nothing.sock'] }],
        ]);
    });

    Test.case("says a table's failure in its own words, after what the table said", function() {
        const table: ProcessesAdapterInterface = {
            listProcesses: function() {
                return { outcome: 'Failure', failure: 'ListingFailed', reason: 'ps exited with code 2: no' };
            },
            socketHolders: function() {
                return { outcome: 'Failure', failure: 'Unreadable', reason: "lsof wrote 'pabc'" };
            },
        };

        runWithProcesses(table, function() {
            Assert.equal(Processes.find(4242), {
                outcome: 'Failure',
                failure: 'ListingFailed',
                message: 'cannot list the processes: ps exited with code 2: no',
            });
            Assert.equal(Processes.holdingUnixSocket('/run/app.sock'), {
                outcome: 'Failure',
                failure: 'Unreadable',
                message: "cannot list the processes: lsof wrote 'pabc'",
            });
        });
    });

    Test.case('asks for a Unix socket by its path and by what a link at it points to', function(testContext) {
        const directory = testContext.temporaryDirectory();
        const target = Path.join(directory, 'Server.sock');
        const link = Path.join(directory, 'Link.sock');
        Assert.succeeded(File.write(target, ''));
        Assert.succeeded(File.createSymbolicLink(target, link));
        const table = testContext.fakeOf<ProcessesAdapterInterface>('Processes', {
            socketHolders: function() {
                return { outcome: 'Success', processIdentifiers: [] };
            },
        });

        const holding = runWithProcesses(table, function() {
            return Processes.holdingUnixSocket(link);
        });

        Assert.equal(holding, { outcome: 'Success', processes: [] });
        Assert.equal(table.calls.socketHolders, [
            [{ unixSocketPaths: [link, requireSuccessOutcome(File.realPath(target)).realPath] }],
        ]);
    });
});
