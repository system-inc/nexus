// Holds the command line to contract/Commands.md's Arguments: a command and its flags read strictly, every argument it
// doesn't know refused where a report can say so and on standard error where it can't, help that runs nothing, and
// verify's --step taken once a name and only by verify.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    flaggedProject,
    generatingProject,
    measuredProject,
    partedProject,
    releasingProject,
    singleTestsProject,
    SingleTestsReport,
    StaleTree,
} from '@nexus/source/steward/tests/StewardTestCommandExamples';
import { runCommand } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import {
    beginJson,
    endJson,
    endReasonApart,
    filesUnder,
    holdsFrames,
    reportJsonOf,
} from '@nexus/source/steward/tests/StewardTestReportJson';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-arguments-');

Test.afterAll(function() {
    scratch.remove();
});

// A refused run's End gives a reason in words the contract leaves to the implementation, so each case holds the
// reason only to name what was refused.
Test.group(
    'refused before any step: the report says Refused where a command is named, and none is written where none is',
    function() {
        // An argument the command doesn't know is refused, never ignored, and no step runs, exit 2.
        Test.case('refuses an unknown argument', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['verify', '--fast'],
                directory: scratch.directory(),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(report.reason, /doesn't take the flag "--fast"/u);
        });

        // A command line naming no command writes no report, since Begin needs a command, exit 2.
        Test.case('refuses without a command', async function() {
            const ran = await runCommand(singleTestsProject(), { arguments: [], directory: scratch.directory() });
            Assert.equal(ran.exit, 2);
            Assert.false(holdsFrames(ran.standardOutput));
        });

        // A command no steward has writes no report, exit 2.
        Test.case('refuses an unknown command', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['deploy'],
                directory: scratch.directory(),
            });
            Assert.equal(ran.exit, 2);
            Assert.false(holdsFrames(ran.standardOutput));
        });

        // A command the project doesn't hold is refused, and its report says so, exit 2.
        Test.case('refuses a command not held', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['measure'],
                directory: scratch.directory(),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Measure'), endJson('Refused')]);
            Assert.matches(report.reason, /doesn't hold measure/u);
        });

        // --report alone is refused, never defaulted; with no destination named, the report goes where none sends it.
        Test.case('refuses report without a value', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['verify', '--report'],
                directory: scratch.directory(),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(report.reason, /--report needs a value/u);
        });

        // A project's own flag that takes a value, given none, is refused, exit 2.
        Test.case('refuses a project flag without its value', async function() {
            const ran = await runCommand(flaggedProject(), {
                arguments: ['verify', '--shard'],
                directory: scratch.directory(),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(report.reason, /--shard needs a value/u);
        });

        // A project's own flags, a switch and one with its value, are taken.
        Test.case('takes the projects own flags', async function() {
            const ran = await runCommand(flaggedProject(), {
                arguments: ['verify', '--quick', '--shard', '2'],
                directory: scratch.directory(),
            });
            Assert.equal(ran.exit, 0);
            Assert.equal(reportJsonOf(ran), [...SingleTestsReport]);
        });

        // Publishing can't be taken back, so release without --version is refused before any step, exit 2.
        Test.case('refuses release without a version', async function() {
            const ran = await runCommand(releasingProject(), {
                arguments: ['release'],
                directory: scratch.directory(),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Release'), endJson('Refused')]);
            Assert.matches(report.reason, /needs --version/u);
        });
    },
);

Test.group('release', function() {
    // What a dry run packages is named by its version, so release --dry-run without --version is refused, exit 2.
    Test.case('refuses a dry run without a version', async function() {
        const ran = await runCommand(releasingProject(), {
            arguments: ['release', '--dry-run'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Release'), endJson('Refused')]);
        Assert.matches(report.reason, /needs --version/u);
    });
});

Test.group('--help', function() {
    // --help says what the command takes and exits 0, running nothing and writing no report: no generated file changes.
    Test.case('help runs nothing', async function() {
        const directory = scratch.directory();
        layFiles(directory, StaleTree);
        const ran = await runCommand(generatingProject(), { arguments: ['generate', '--help'], directory });
        Assert.equal(ran.exit, 0);
        Assert.false(holdsFrames(ran.standardOutput));
        Assert.equal(filesUnder(directory), StaleTree);
    });

    // --help with no command says the commands the project holds and exits 0, writing no report.
    Test.case('help without a command', async function() {
        const ran = await runCommand(singleTestsProject(), { arguments: ['--help'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.false(holdsFrames(ran.standardOutput));
    });

    // --help runs nothing, so release --help needs no --version, and exits 0 writing no report.
    Test.case('help for release needs no version', async function() {
        const ran = await runCommand(releasingProject(), {
            arguments: ['release', '--help'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 0);
        Assert.false(holdsFrames(ran.standardOutput));
    });

    // An argument the command doesn't know is refused beside --help too, never ignored, and its report says so, exit 2.
    Test.case('refuses an unknown argument beside help', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['verify', '--help', '--fast'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
        Assert.matches(report.reason, /doesn't take the flag "--fast"/u);
    });

    // --help with no command beside another argument is refused, and with no command writes no report, exit 2.
    Test.case('refuses an argument beside help without a command', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['--help', '--fast'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        Assert.false(holdsFrames(ran.standardOutput));
    });

    // --help for a command the project doesn't hold is refused like the command itself, and its report says so, exit 2.
    Test.case('refuses help for a command not held', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['measure', '--help'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Measure'), endJson('Refused')]);
        Assert.matches(report.reason, /doesn't hold measure/u);
    });
});

Test.group('running named steps', function() {
    // --step naming one step twice is refused before any step, exit 2.
    Test.case('refuses a step named twice', async function() {
        const ran = await runCommand(partedProject(), {
            arguments: ['verify', '--step', 'Tests', '--step', 'Tests'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
        Assert.matches(report.reason, /--step "Tests" was given twice/u);
    });

    // --step given no name is refused before any step, exit 2.
    Test.case('refuses a step without a name', async function() {
        const ran = await runCommand(partedProject(), {
            arguments: ['verify', '--step'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
        Assert.matches(report.reason, /--step needs a value/u);
    });

    // Only verify takes --step, so measure given one is refused before any step, exit 2.
    Test.case('refuses a step outside verify', async function() {
        const ran = await runCommand(measuredProject(), {
            arguments: ['measure', '--step', 'Speed'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Measure'), endJson('Refused')]);
        Assert.matches(report.reason, /doesn't take the flag "--step"/u);
    });
});
