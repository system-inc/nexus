// The library's own step that holds a Land's or a Proof's candidate to its base (contract/Commands.md, verify): the
// merge the runner made is judged only when the candidate is that merge, so a candidate made on anything but the base fails
// rather than being judged as though it were the merge.

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import {
    candidateMissingFromHistory,
    historyGitDirectory,
} from '@nexus/source/steward/commands/StewardCommandCheckout';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import { VariableBase, VariableCandidate, VariableHistory } from '@nexus/source/steward/commands/StewardCommandInputs';
import type {
    CommandInterface,
    StepInterface,
    StepVerdictType,
} from '@nexus/source/steward/commands/StewardCommandProject';
import { StewardCommandRefuse } from '@nexus/source/steward/commands/StewardCommandRefuse';
import { PhaseOrder } from '@nexus/source/steward/report/StewardReportObjects';
import { gitDirectoryOf, readHead } from '@nexus/source/version-control/GitDirectory';
import { readFirstParent } from '@nexus/source/version-control/GitObjects';

// The library's own step's name. A project's own step may not take it, since a report holds each step name once.
export const FirstParentStepName = 'FirstParent';

// What the FirstParent step checks, for --help and explain's declaration, and that it is the library's own rather
// than the project's.
export const FirstParentDescription =
    "the library's own step, run on Land or Proof with STEWARD_BASE set and on no other run: the candidate's first parent is that base";

// Passes when the candidate's first parent is STEWARD_BASE, reading the candidate from git's own files. The candidate
// is STEWARD_CANDIDATE, or the checkout's `HEAD` when that is unset, and its history is STEWARD_HISTORY's, or the
// checkout's when that is unset. A candidate it can't read is a refusal, never a pass.
function checkFirstParent(context: StewardCommandContext): Promise<StepVerdictType | undefined> {
    // The step runs only with a base, and says so rather than read an absent one should that ever change.
    if(context.inputs.base === undefined) {
        throw new StewardCommandRefuse(
            `${VariableBase} is unset, and the first parent check needs the base to hold the candidate to`,
        );
    }
    const candidate = context.inputs.candidate ?? readHead(context.workingDirectory);
    if(candidate === undefined) {
        throw new StewardCommandRefuse(
            `${VariableCandidate} is unset and the checkout's HEAD can't be read, so there is no candidate to hold to ${VariableBase}`,
        );
    }
    let gitDirectory = gitDirectoryOf(context.workingDirectory);
    let source = "the checkout's history";
    if(context.inputs.history !== undefined) {
        gitDirectory = historyGitDirectory(context.workingDirectory, context.inputs.history);
        source = VariableHistory;
    }
    if(gitDirectory === undefined) {
        throw new StewardCommandRefuse(
            `the checkout holds no git directory and ${VariableHistory} is unset, so the candidate ${candidate} can't be read`,
        );
    }
    const missing = candidateMissingFromHistory(context.workingDirectory, context.inputs.history, candidate);
    if(missing !== undefined) {
        throw missing;
    }
    let parent: string | undefined;
    try {
        parent = readFirstParent(gitDirectory, candidate);
    }
    catch(error) {
        rethrowIfBug(error);
        throw new StewardCommandRefuse(
            `the candidate ${candidate} can't be read from ${source}: ${errorMessage(error)}`,
        );
    }
    if(parent === undefined) {
        throw new Error(
            `the candidate ${candidate} has no parent, and ${VariableBase} is ${context.inputs.base}, so it isn't a merge onto the base`,
        );
    }
    if(parent !== context.inputs.base) {
        throw new Error(
            `the candidate ${candidate} has the first parent ${parent}, and ${VariableBase} is ${context.inputs.base}, so it isn't the merge onto the base`,
        );
    }
    return Promise.resolve(undefined);
}

const firstParentStep: StepInterface = {
    name: FirstParentStepName,
    phase: 'Preflight',
    description: FirstParentDescription,
    run: checkFirstParent,
};

// A command's steps in the order they run: phase order, the project's own order within a phase, and the library's
// FirstParent first in Preflight when withFirstParent says it runs. It still runs after a Prepare step, since steps
// run in phase order whoever wrote them.
export function orderedSteps(held: CommandInterface, withFirstParent: boolean): StepInterface[] {
    const steps = withFirstParent ? [firstParentStep, ...held.steps] : [...held.steps];
    // Sorting is stable, so the project's own order within a phase is kept.
    return steps.sort((first, second) => PhaseOrder.indexOf(first.phase) - PhaseOrder.indexOf(second.phase));
}
