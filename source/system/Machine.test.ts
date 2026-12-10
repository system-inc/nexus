/*
 * Holds Machine to what this machine's own system answers. Home and the temporary directory are read from the
 * environment at every call, so a case points `HOME` or `TMPDIR` at its own temporary directory and never touches the
 * real machine's; the name, the user and the processor count are held to what the system says another way.
 */

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    currentMachine,
    Machine,
    type MachineAdapterInterface,
    runWithMachine,
    shortHostName,
} from '@nexus/source/system/Machine';
import { currentProcess, type ProcessAdapterInterface, runWithProcess } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { MachineNativeAdapter } from '@nexus/source/system/machine/MachineNativeAdapter';
import { Test } from '@nexus/source/testing/Test';

Test.group('Machine', function() {
    Test.group('homeDirectory', function() {
        Test.case('answers the directory HOME names', function(testContext) {
            const home = testContext.temporaryDirectory();
            testContext.setEnvironmentVariable('HOME', home);

            Assert.equal(Machine.homeDirectory(), { outcome: 'Success', path: home });
        });

        Test.case('answers the path without a separator at its end', function(testContext) {
            const home = testContext.temporaryDirectory();
            testContext.setEnvironmentVariable('HOME', `${home}/`);

            Assert.equal(Machine.homeDirectory(), { outcome: 'Success', path: home });
        });

        Test.case("reads the user database's home when HOME is empty, as when it is not set", function(testContext) {
            testContext.setEnvironmentVariable('HOME', '');

            Assert.equal(Machine.homeDirectory(), {
                outcome: 'Success',
                path: NodeOperatingSystem.userInfo().homedir,
            });
        });

        Test.case('fails NotAbsolute when HOME names a relative path', function(testContext) {
            testContext.setEnvironmentVariable('HOME', 'relative/home');

            Assert.equal(Machine.homeDirectory(), {
                outcome: 'Failure',
                failure: 'NotAbsolute',
                message: 'cannot find the home directory: HOME is relative/home, which is not an absolute path',
                code: undefined,
            });
        });

        Test.case('reads a relative database home against the working directory of the process in effect', function() {
            const machine: MachineAdapterInterface = {
                ...currentMachine(),
                homeDirectory: function() {
                    return '';
                },
                userEntry: function() {
                    return {
                        outcome: 'Success',
                        name: 'stand-in',
                        userIdentifier: 501,
                        groupIdentifier: 20,
                        homeDirectory: 'home/stand-in',
                    };
                },
            };
            const standInProcess: ProcessAdapterInterface = {
                ...currentProcess(),
                workingDirectory: function() {
                    return '/stand-in';
                },
            };

            const home = runWithProcess(standInProcess, function() {
                return runWithMachine(machine, function() {
                    return Machine.homeDirectory();
                });
            });

            Assert.equal(home, { outcome: 'Success', path: '/stand-in/home/stand-in' });
        });

        Test.case('fails Unnamed with the code when HOME is empty and the user database has no entry', function() {
            const machine: MachineAdapterInterface = {
                ...currentMachine(),
                homeDirectory: function() {
                    return '';
                },
                userEntry: function() {
                    return { outcome: 'Failure', code: 'ENOENT' };
                },
            };

            Assert.equal(
                runWithMachine(machine, function() {
                    return { home: Machine.homeDirectory(), user: Machine.user() };
                }),
                {
                    home: {
                        outcome: 'Failure',
                        failure: 'Unnamed',
                        message:
                            'cannot find the home directory: HOME is empty and the user database names no home for this user',
                        code: 'ENOENT',
                    },
                    user: {
                        outcome: 'Failure',
                        failure: 'Unnamed',
                        message: 'cannot find the user: the user database names no user this process runs as',
                        code: 'ENOENT',
                    },
                },
            );
        });
    });

    Test.group('temporaryDirectory', function() {
        Test.case(
            'answers the real path of the directory TMPDIR names, through its links, and the path as named',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const target = Path.join(directory, 'Target');
                const link = Path.join(directory, 'Link');
                Assert.succeeded(File.write(Path.join(target, 'Kept.txt'), 'kept', { createDirectories: true }));
                Assert.succeeded(File.createSymbolicLink(target, link));
                testContext.setEnvironmentVariable('TMPDIR', `${link}/`);

                Assert.equal(Machine.temporaryDirectory(), {
                    outcome: 'Success',
                    path: requireSuccessOutcome(File.realPath(target)).realPath,
                    namedPath: link,
                });
            },
        );

        Test.case("names the directory as the system does, as Node's tmpdir answers it", function() {
            Assert.equal(requireSuccessOutcome(Machine.temporaryDirectory()).namedPath, NodeOperatingSystem.tmpdir());
        });

        Test.case('fails NotAbsolute when TMPDIR names a relative path', function(testContext) {
            testContext.setEnvironmentVariable('TMPDIR', 'relative/temporary');

            Assert.equal(Machine.temporaryDirectory(), {
                outcome: 'Failure',
                failure: 'NotAbsolute',
                message:
                    'cannot find the temporary directory: TMPDIR is relative/temporary, which is not an absolute path',
                code: undefined,
            });
        });

        Test.case('fails NotFound when nothing is at the path TMPDIR names', function(testContext) {
            const absent = Path.join(testContext.temporaryDirectory(), 'Absent');
            testContext.setEnvironmentVariable('TMPDIR', absent);

            Assert.equal(Machine.temporaryDirectory(), {
                outcome: 'Failure',
                failure: 'NotFound',
                message: `cannot resolve the temporary directory ${absent}: no such file`,
                code: 'ENOENT',
            });
        });
    });

    Test.group('hostName', function() {
        Test.case("answers the system's name for the machine and its short form", function() {
            const hostName = Machine.hostName();

            Assert.equal(hostName.full, NodeOperatingSystem.hostname());
            Assert.equal(hostName.short, shortHostName(NodeOperatingSystem.hostname()));
        });

        Test.table(
            'shortHostName keeps the name up to its first dot',
            [
                { name: 'a name on the local network', full: 'studio.local', short: 'studio' },
                { name: 'a name in a domain', full: 'build.example.com', short: 'build' },
                { name: 'a name with no dot', full: 'studio', short: 'studio' },
                { name: 'a name with a hyphen', full: 'Kirks-Mac-Studio.local', short: 'Kirks-Mac-Studio' },
            ],
            function(testContext, row) {
                Assert.equal(shortHostName(row.full), row.short);
            },
        );
    });

    Test.group('user', function() {
        Test.case('answers the name and identifiers the process runs as', function() {
            const user = Machine.user();

            Assert.succeeded(user);
            Assert.equal(user.userIdentifier, process.getuid?.());
            Assert.equal(user.groupIdentifier, process.getgid?.());
            Assert.equal(user.name, requireSuccessOutcome(Program.run('id', ['-un'])).standardOutput.trim());
        });
    });

    Test.group('groupName', function() {
        Test.case("answers the name of the process's group, which Node has no call for", function() {
            const group = Machine.groupName();

            Assert.succeeded(group);
            Assert.matches(group.groupName, /^\S+$/u);
        });
    });

    Test.group('processorCount', function() {
        Test.case('answers how many processors the process may run on, at least one', function() {
            const count = Machine.processorCount();

            Assert.true(Number.isInteger(count));
            Assert.atLeast(count, 1);
            Assert.equal(count, NodeOperatingSystem.availableParallelism());
        });
    });

    Test.group('networkInterfaceAddresses', function() {
        Test.case('answers every address each interface holds, loopback among them', function() {
            const addresses = Machine.networkInterfaceAddresses();
            const loopback = addresses.find(function(entry) {
                return entry.address === '127.0.0.1';
            });

            Assert.equal(loopback?.family, 'IpV4');
            Assert.equal(loopback?.internal, true);
            Assert.equal(
                addresses.length,
                Object.values(NodeOperatingSystem.networkInterfaces()).flatMap(function(entries) {
                    return entries ?? [];
                }).length,
            );
        });
    });

    Test.group('runWithMachine', function() {
        Test.case(
            'hands the work, and everything it awaits, the machine given, and the native one after',
            async function() {
                const machine: MachineAdapterInterface = {
                    ...currentMachine(),
                    homeDirectory: function() {
                        return '/home/stand-in/';
                    },
                    processorCount: function() {
                        return 3;
                    },
                };

                const answered = await runWithMachine(machine, async function() {
                    await Promise.resolve();
                    return { home: Machine.homeDirectory(), processors: Machine.processorCount() };
                });

                Assert.equal(answered, { home: { outcome: 'Success', path: '/home/stand-in' }, processors: 3 });
                Assert.equal(currentMachine(), MachineNativeAdapter);
                Assert.equal(Machine.processorCount(), NodeOperatingSystem.availableParallelism());
            },
        );
    });
});
