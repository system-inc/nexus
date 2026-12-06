// Where the steward reads a history from when a runner hands it one in STEWARD_HISTORY, rather than the checkout's own.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { gitDirectoryOf } from '@nexus/source/version-control/GitDirectory';

// The git directory STEWARD_HISTORY names, read from the project's root when relative: the .git of a checkout, or the
// directory itself when it is a bare repository.
export function historyGitDirectory(root: string, history: string): string {
    const directory = NodePath.isAbsolute(history) ? history : NodePath.join(root, history);
    return gitDirectoryOf(directory) ?? directory;
}
