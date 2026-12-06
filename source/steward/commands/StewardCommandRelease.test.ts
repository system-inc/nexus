// Holds release on a box that holds no signing key (contract/Commands.md, release): under --dry-run the step that signs
// skips with its reason and the release ends Passed with its Artifacts, since its build steps judged; without
// --dry-run the release would publish unsigned, so the missing key is the box's gap, NotNow.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { FlagDryRun } from '@nexus/source/steward/commands/StewardCommandArguments';
import { StewardCommandNotNow } from '@nexus/source/steward/commands/StewardCommandNotNow';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import { ReleasedArtifact } from '@nexus/source/steward/tests/StewardTestCommandExamples';
import { runCommand, stepOf } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import {
    beginJson,
    endedJson,
    endJson,
    reportJsonOf,
    skippedJson,
    startedJson,
} from '@nexus/source/steward/tests/StewardTestReportJson';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-release-');

const noKey = 'no signing key on this box';

// A release whose Sign step finds no key: it skips on a dry run and holds the release for another box otherwise.
function releaseWithoutAKey(): ProjectInterface {
    return {
        name: 'example',
        release: {
            steps: [
                stepOf('Compile', 'Build'),
                stepOf('Sign', 'Package', async function(context) {
                    if(context.flag(FlagDryRun) !== undefined) {
                        throw context.skip(noKey);
                    }
                    throw new StewardCommandNotNow(noKey);
                }),
                stepOf('Package', 'Package', async function(context) {
                    context.artifact({
                        name: 'example-darwin-arm64.tar.gz',
                        bytes: 18874368,
                        sha256: '0000000000000000000000000000000000000000000000000000000000000001',
                    });
                    return undefined;
                }),
                stepOf('Publish', 'Publish'),
            ],
        },
    };
}

Test.group('release on a box with no signing key', function() {
    Test.case('a dry run skips the signing, keeps its Artifacts, and passes', async function() {
        const ran = await runCommand(releaseWithoutAKey(), {
            arguments: ['release', '--version', '1.2.0', '--dry-run'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 0, ran.standardError);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Release'),
            startedJson('Compile', 'Build'),
            endedJson('Compile', 'Build', 'Passed'),
            startedJson('Sign', 'Package'),
            skippedJson('Sign', 'Package', noKey),
            startedJson('Package', 'Package'),
            ReleasedArtifact,
            endedJson('Package', 'Package', 'Passed'),
            endedJson('Publish', 'Publish', 'Skipped'),
            endJson('Passed'),
        ]);
    });

    Test.case('a release that would publish is held for another box, NotNow', async function() {
        const ran = await runCommand(releaseWithoutAKey(), {
            arguments: ['release', '--version', '1.2.0'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 75, ran.standardError);
        Assert.contains(ran.standardError, noKey, ran.standardError);
    });
});
