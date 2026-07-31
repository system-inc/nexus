// ================================================================================================
// Git — changed-file discovery, commit identity, and committed contents
// ================================================================================================
// Shared by base's `b` CLI and structure's `s` CLI to answer "what has changed since HEAD?" for
// the lint/format-on-changed-files commands, "which commit is this?" for stamping a deploy, and
// "what did this file say before the working tree touched it?" for checking a generated artifact
// against the version anyone else could have. Pure git plumbing, no framework specifics — which is
// why it lives on the nexus floor both frameworks stand on.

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
// A dirty tree returns undefined rather than the sha: the sha would name a commit whose code is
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

// Every file changed since HEAD across the repo and its submodules: unstaged, staged, and
// untracked (git-ignored files excluded via --exclude-standard, deletions excluded via
// --diff-filter=d). Submodule paths come from .gitmodules and are prefixed so the returned
// paths are relative to `root`. Sorted + de-duplicated.
export function getChangedFiles(root: string): string[] {
    const files = new Set<string>();

    // Two properties matter here: this recurses through nested submodules, and it returns
    // files only, never directories.
    //
    // Both were missing and both were silent. The walk used to read the root
    // `.gitmodules` once and visit each submodule a single level deep, so a change inside a
    // submodule of a submodule was invisible: this repository nests `libraries/nexus` inside
    // `libraries/base`, and a new file there produced zero changed files. That is not a
    // theoretical gap. This file lives in that nested submodule, so editing it did not mark
    // itself as changed, and every consumer of this function (lint-on-changed-files,
    // format verify) quietly skipped it.
    //
    // The second problem is subtler. Asked about a directory that is itself a submodule,
    // `git diff --name-only` in the parent reports the submodule's path — a directory — rather
    // than the files inside it. Prefixed, that yields entries like `libraries/base/libraries/nexus`
    // in a list whose contract is files. Today the extension filters downstream drop it, but any
    // caller that hashes these paths would try to hash a directory and either throw or silently
    // hash nothing — a false "unchanged" verdict, which is the worst failure this function can
    // produce. `--ignore-submodules=all` removes those entries, and the recursion below is what
    // replaces them with the real files.
    function collectFrom(directory: string, prefix: string): void {
        const changed = capture(
            'git',
            [
                'diff',
                '--name-only',
                '--diff-filter=d',
                '--ignore-submodules=all',
                'HEAD',
            ],
            directory,
        );
        const staged = capture(
            'git',
            [
                'diff',
                '--name-only',
                '--diff-filter=d',
                '--ignore-submodules=all',
                '--cached',
            ],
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

        // Descend into this level's own submodules. Reading `.gitmodules` at every level rather
        // than only at the root is the whole fix: each submodule declares its own children, and
        // nothing but recursion finds a submodule two levels down.
        const gitModulesPath = NodePath.join(directory, '.gitmodules');
        if (!NodeFileSystem.existsSync(gitModulesPath)) {
            return;
        }
        const gitModules = NodeFileSystem.readFileSync(gitModulesPath, 'utf8');
        const submodulePaths = [...gitModules.matchAll(/path\s*=\s*(.+)/g)].map(
            function (matchResult) {
                return matchResult[1]!.trim();
            },
        );
        for (const submodulePath of submodulePaths) {
            const fullPath = NodePath.join(directory, submodulePath);
            if (NodeFileSystem.existsSync(fullPath)) {
                collectFrom(
                    fullPath,
                    prefix ? `${prefix}/${submodulePath}` : submodulePath,
                );
            }
        }
    }

    collectFrom(root, '');

    return [...files].sort();
}

// A file's contents as of HEAD, or undefined when HEAD has no such file.
//
// The point is to read the committed version of something the working tree may have since
// rewritten. A generated artifact is the motivating case: comparing a freshly generated file
// against the copy on disk proves nothing, because the same run just wrote that copy. The
// committed ancestor is the only version anyone else could have.
//
// Undefined covers every "there is no committed ancestor" case together — a newly added file, a
// path outside the repository, a detached or empty HEAD, git unavailable — because callers treat
// them identically: there is no prior version, so there is nothing to compare against.
//
// The path is resolved relative to its own repository, so this works unchanged inside a submodule.
// `git show HEAD:<path>` takes a repository-relative path, and an absolute one from the caller
// would silently miss.
export function getFileAtHead(
    filePath: string,
    directory: string,
): string | undefined {
    const repositoryRoot = capture(
        'git',
        ['rev-parse', '--show-toplevel'],
        directory,
    );
    if (repositoryRoot.length === 0) {
        return undefined;
    }

    const relativePath = NodePath.relative(
        repositoryRoot,
        NodePath.resolve(filePath),
    );
    // Outside this repository: `git show` would resolve it against the wrong tree.
    if (relativePath.startsWith('..')) {
        return undefined;
    }

    const result = NodeChildProcess.spawnSync(
        'git',
        ['show', `HEAD:${relativePath}`],
        { cwd: directory, encoding: 'utf8' },
    );
    if (result.status !== 0) {
        return undefined;
    }
    return result.stdout;
}
