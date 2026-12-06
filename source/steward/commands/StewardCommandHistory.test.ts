// Holds a candidate the runner's copy of the history is behind on apart from one it can't hold (Commands.md, Inputs):
// with STEWARD_HISTORY a repository lacking the candidate, the candidate's tree and the first parent check each hold
// the run, NotNow (75), naming the commit; with STEWARD_HISTORY no repository, they refuse it, exit 2.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import { runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import { ExampleBaseA, ExampleBaseB, layCheckout } from '@nexus/source/version-control/tests/GitFixtures';

const scratch = new Scratch('steward-history-');

// A history directory of the kind named: a repository holding no objects, or a directory that is no repository.
function historyOf(kind: 'Repository' | 'NotARepository'): string {
    const history = scratch.directory();
    if(kind === 'Repository') {
        layCheckout(history);
    }
    return history;
}

const rows = [
    { name: 'a repository that lacks it holds the run, NotNow', kind: 'Repository', exit: 75 },
    { name: 'a directory that is no repository refuses the run', kind: 'NotARepository', exit: 2 },
] as const;

Test.table("the candidate's tree, from STEWARD_HISTORY", rows, async function(_, row) {
    const root = scratch.directory();
    layCheckout(root);
    const ran = await runCommand(
        verifyProject(
            stepOf('Reader', 'Check', function(context: StewardCommandContext) {
                context.candidateTree();
                return Promise.resolve(undefined);
            }),
        ),
        {
            arguments: ['verify'],
            directory: root,
            variables: new Map([
                ['STEWARD_CANDIDATE', ExampleBaseA],
                ['STEWARD_HISTORY', historyOf(row.kind)],
            ]),
            temporaryDirectory: scratch.directory(),
        },
    );
    Assert.equal(ran.exit, row.exit, ran.standardError);
    Assert.contains(ran.standardError, ExampleBaseA, ran.standardError);
});

Test.table('the first parent check, from STEWARD_HISTORY', rows, async function(_, row) {
    const root = scratch.directory();
    layCheckout(root);
    const ran = await runCommand(verifyProject(stepOf('Tests', 'Test')), {
        arguments: ['verify'],
        directory: root,
        variables: new Map([
            ['STEWARD_EVENT', 'Land'],
            ['STEWARD_BASE', ExampleBaseB],
            ['STEWARD_CANDIDATE', ExampleBaseA],
            ['STEWARD_HISTORY', historyOf(row.kind)],
        ]),
    });
    Assert.equal(ran.exit, row.exit, ran.standardError);
    Assert.contains(ran.standardError, ExampleBaseA, ran.standardError);
});
