// Where the steward reads a history from when a runner hands it one in STEWARD_HISTORY, rather than the checkout's own.

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Path } from '@nexus/source/file-system/Path';
import { VariableHistory } from '@nexus/source/steward/commands/StewardCommandInputs';
import { StewardCommandNotNow } from '@nexus/source/steward/commands/StewardCommandNotNow';
import { StewardCommandRefuse } from '@nexus/source/steward/commands/StewardCommandRefuse';
import { gitDirectoryOf } from '@nexus/source/version-control/GitDirectory';
import { repositoryHoldsObject } from '@nexus/source/version-control/GitObjects';

// The git directory STEWARD_HISTORY names, read from the project's root when relative: the .git of a checkout, or the
// directory itself when it is a bare repository.
export function historyGitDirectory(root: string, history: string): string {
    const directory = history !== '' && Path.isAbsolute(history) ? history : Path.join(root, history);
    return gitDirectoryOf(directory) ?? directory;
}

/*
 * What ends a run over a candidate STEWARD_HISTORY's repository can't be shown to hold (contract/Commands.md, Inputs).
 * A repository read whole that lacks it holds the run, NotNow: the runner names the candidate from its own merge, so
 * the runner's copy of the history is behind, never the change, and another try may pass. A repository that can't be
 * read whole, a part of its store or an alternate it names, refuses the run, naming why, since what it holds can't be
 * known. Undefined when the history is unset, isn't a repository, or holds the candidate, which the caller's own read
 * of the candidate then answers.
 */
export function candidateMissingFromHistory(
    root: string,
    history: string | undefined,
    candidate: string,
): StewardCommandNotNow | StewardCommandRefuse | undefined {
    if(history === undefined) {
        return undefined;
    }
    let holds: boolean | undefined;
    try {
        holds = repositoryHoldsObject(historyGitDirectory(root, history), candidate);
    }
    catch(error) {
        rethrowIfBug(error);
        return new StewardCommandRefuse(
            `${VariableHistory} can't be looked in for the candidate ${candidate}: ${errorMessage(error)}`,
        );
    }
    if(holds !== false) {
        return undefined;
    }
    return new StewardCommandNotNow(
        `${VariableHistory} doesn't hold the candidate ${candidate}, so the runner's copy of the history is behind it`,
    );
}
