// Holds the Begin a run writes to the commit it judges: a runner's candidate, or else the checkout's own `HEAD` read
// from git's files written here by hand, and none when neither reads.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { VariableCandidate } from '@nexus/source/steward/commands/StewardCommandInputs';
import { readRunLog, runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { ExampleCommit } from '@nexus/source/steward/tests/StewardTestReportExamples';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-checkout-');

Test.afterAll(function() {
    scratch.remove();
});

const headCommit = 'ab'.repeat(20);

// A checkout written from files, answering its root.
function checkout(files: Readonly<Record<string, string>>): string {
    const root = scratch.directory();
    layFiles(root, files);
    return root;
}

Test.group('Begin names the commit judged', function() {
    async function beginCommit(
        files: Readonly<Record<string, string>>,
        variables: ReadonlyMap<string, string>,
    ): Promise<string | undefined> {
        const ran = await runCommand(verifyProject(stepOf('Tests', 'Test')), {
            arguments: ['verify'],
            directory: checkout(files),
            variables,
        });
        Assert.equal(ran.exit, 0);
        const begin = readRunLog(ran).objects[0]?.object;
        if(begin?.type !== 'Begin') {
            throw new Error(`the report starts with ${String(begin?.type)}`);
        }
        return begin.commit;
    }

    // With no candidate, Begin names the checkout's own `HEAD`.
    Test.case("the checkout's HEAD", async function() {
        Assert.equal(
            await beginCommit(
                { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${headCommit}\n` },
                new Map(),
            ),
            headCommit,
        );
    });

    // A runner's candidate is what it asked to judge, so it is named over the checkout's `HEAD`.
    Test.case('the candidate over HEAD', async function() {
        Assert.equal(
            await beginCommit({ '.git/HEAD': `${headCommit}\n` }, new Map([[VariableCandidate, ExampleCommit]])),
            ExampleCommit,
        );
    });

    // Neither a candidate nor a readable `HEAD` names no commit.
    Test.case('nothing when neither reads', async function() {
        Assert.missing(await beginCommit({ '.git/HEAD': 'ref: refs/heads/main\n' }, new Map()));
    });
});
