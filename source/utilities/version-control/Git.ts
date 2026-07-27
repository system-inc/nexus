// ================================================================================================
// Git — changed-file discovery and commit identity
// ================================================================================================
// Shared by base's `b` CLI and structure's `s` CLI to answer "what has changed since HEAD?"
// for the lint/format-on-changed-files commands, and "which commit is this?" for stamping a
// deploy. Pure git plumbing, no framework specifics — which is why it lives on the nexus floor
// both frameworks stand on.

import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Run a command and return its trimmed stdout.
function capture(
    command: string,
    commandArguments: string[],
    directory: string,
): string {
    const result = NodeChildProcess.spawnSync(command, commandArguments, {
        cwd: directory,
        encoding: 'utf8',
    });
    return (result.stdout ?? '').trim();
}

// The commit this working tree is on, as a full 40-character sha, or undefined when it cannot be
// determined (not a repository, git unavailable).
//
// `GITHUB_SHA` wins when set, because in CI the checkout is often detached or shallow and the
// environment variable is the authoritative answer for what is being built. Falls back to asking
// git directly, which is the local case.
//
// A DIRTY tree returns undefined rather than the sha: the sha would name a commit whose code is
// not what is about to be deployed, and a confidently wrong answer is worse here than no answer.
// Callers stamping a deploy should treat undefined as "cannot attribute this build".
export function getCurrentGitCommitSha(directory: string): string | undefined {
    const environmentSha = process.env.GITHUB_SHA;
    if (environmentSha && environmentSha.length > 0) {
        return environmentSha;
    }

    const sha = capture('git', ['rev-parse', 'HEAD'], directory);
    if (!/^[0-9a-f]{40}$/.test(sha)) {
        return undefined;
    }

    // `--quiet` exits non-zero when the tree differs from HEAD. `status --porcelain` would also
    // report untracked files, which do not necessarily ship, so diff against HEAD is the tighter
    // question: is the code different from the commit I am about to name?
    const dirty =
        NodeChildProcess.spawnSync('git', ['diff', '--quiet', 'HEAD'], {
            cwd: directory,
            encoding: 'utf8',
        }).status !== 0;

    return dirty ? undefined : sha;
}

// Every file changed since HEAD across the repo AND its submodules: unstaged, staged, and
// untracked (git-ignored files excluded via --exclude-standard, deletions excluded via
// --diff-filter=d). Submodule paths come from .gitmodules and are prefixed so the returned
// paths are relative to `root`. Sorted + de-duplicated.
export function getChangedFiles(root: string): string[] {
    const files = new Set<string>();

    function collectFrom(directory: string, prefix: string): void {
        const changed = capture(
            'git',
            ['diff', '--name-only', '--diff-filter=d', 'HEAD'],
            directory,
        );
        const staged = capture(
            'git',
            ['diff', '--name-only', '--diff-filter=d', '--cached'],
            directory,
        );
        const untracked = capture(
            'git',
            ['ls-files', '--others', '--exclude-standard'],
            directory,
        );

        [changed, staged, untracked].forEach(function (output) {
            output
                .split('\n')
                .filter(Boolean)
                .forEach(function (file) {
                    files.add(prefix ? `${prefix}/${file}` : file);
                });
        });
    }

    collectFrom(root, '');

    const gitModulesPath = NodePath.join(root, '.gitmodules');
    if (NodeFileSystem.existsSync(gitModulesPath)) {
        const gitModules = NodeFileSystem.readFileSync(gitModulesPath, 'utf8');
        const paths = [...gitModules.matchAll(/path\s*=\s*(.+)/g)].map(
            function (matchResult) {
                return matchResult[1]!.trim();
            },
        );
        for (const subPath of paths) {
            const fullPath = NodePath.join(root, subPath);
            if (NodeFileSystem.existsSync(fullPath)) {
                collectFrom(fullPath, subPath);
            }
        }
    }

    return [...files].sort();
}
