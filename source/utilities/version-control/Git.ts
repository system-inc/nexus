// ================================================================================================
// Git — changed-file discovery, commit identity, and committed contents
// ================================================================================================
// Shared by base's `b` CLI and structure's `s` CLI to answer "what has changed since HEAD?" for
// the lint/format-on-changed-files commands, "which commit is this?" for stamping a deploy, and
// "what did this file say before the working tree touched it?" for checking a generated artifact
// against the version anyone else could have. Pure git plumbing, no framework specifics — which is
// why it lives on the nexus floor both frameworks stand on.

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// The outcome of one git invocation: what it printed, and whether it worked.
//
// `ok` exists because stdout alone cannot answer the question. A git command that fails prints
// nothing to stdout, and a git command that legitimately has nothing to report also prints
// nothing to stdout — so a bare string return collapses "it broke" and "there is nothing" into
// the same value. Every caller in this file that cares about the difference used to reach past
// the shared runner and call spawnSync itself to read the status; carrying it here is what lets
// them stop.
export interface GitCommandResultInterface {
    stdout: string;
    stderr: string;
    ok: boolean;
}

// Run a git command and report both what it said and whether it succeeded.
//
// An argv array, never a shell string. The arguments here routinely carry values from outside
// this function — a commit sha, a path, a ref — and a shell string would let any of them break
// out into the shell. spawnSync with an array passes them as literal arguments, so a path with
// a space or a ref with a semicolon is data rather than syntax.
//
// stderr is captured rather than inherited so a probing caller (asking a question that is
// allowed to fail, like "is this a repository?") does not spray git's diagnostics across a
// terminal that was in the middle of something else.
export function runGitCommand(commandArguments: string[], directory?: string): GitCommandResultInterface {
    const result = NodeChildProcess.spawnSync('git', commandArguments, {
        cwd: directory,
        encoding: 'utf8',
    });
    return {
        stdout: (result.stdout ?? '').trim(),
        stderr: (result.stderr ?? '').trim(),
        // A spawn that never ran at all (git missing) has a null status, which is a failure and
        // not a zero.
        ok: result.status === 0,
    };
}

// Trimmed stdout, or an empty string on any failure.
//
// The quiet form, for the callers whose question is allowed to have no answer: reading a commit
// subject from a sha that may not exist here, asking for a toplevel outside a repository. Prefer
// `runGitCommand` anywhere the difference between "empty" and "failed" changes what happens next.
export function runGitCommandQuietly(commandArguments: string[], directory?: string): string {
    const result = runGitCommand(commandArguments, directory);
    return result.ok ? result.stdout : '';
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
    if(environmentSha && environmentSha.length > 0) {
        return environmentSha;
    }

    const sha = runGitCommandQuietly(['rev-parse', 'HEAD'], directory);
    if(!/^[0-9a-f]{40}$/.test(sha)) {
        return undefined;
    }

    // `--quiet` exits non-zero when the tree differs from HEAD. `status --porcelain` would also
    // report untracked files, which do not necessarily ship, so diff against HEAD is the tighter
    // question: is the code different from the commit I am about to name?
    const dirty = !runGitCommand(['diff', '--quiet', 'HEAD'], directory).ok;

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
        const changed = runGitCommand(
            ['diff', '--name-only', '--diff-filter=d', '--ignore-submodules=all', 'HEAD'],
            directory,
        );
        const staged = runGitCommand(
            ['diff', '--name-only', '--diff-filter=d', '--ignore-submodules=all', '--cached'],
            directory,
        );
        const untracked = runGitCommand(['ls-files', '--others', '--exclude-standard'], directory);

        // A failed probe is not an empty one, and the two must not look alike. This function
        // feeds lint-and-format-on-changed-files, so reading a git failure as "nothing changed"
        // would skip the checks and report success — the most expensive way this function can
        // be wrong.
        //
        // It warns rather than throws, because the caller is a lint run and the containing walk
        // is best-effort across a tree of submodules: one unreadable submodule should narrow the
        // answer, not abort checking the rest of the repository. The warning is the honest
        // signal that the set below is incomplete; silence would have been the lie.
        for(const failure of [changed, staged, untracked]) {
            if(!failure.ok) {
                console.warn(
                    `getChangedFiles: git failed in ${directory}, results may be incomplete: ` +
                        `${failure.stderr || 'no stderr'}`,
                );
            }
        }

        [changed, staged, untracked].forEach(function (result) {
            result.stdout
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
        if(!NodeFileSystem.existsSync(gitModulesPath)) {
            return;
        }
        const gitModules = NodeFileSystem.readFileSync(gitModulesPath, 'utf8');
        const submodulePaths = [...gitModules.matchAll(/path\s*=\s*(.+)/g)].map(function (matchResult) {
            return matchResult[1]!.trim();
        });
        for(const submodulePath of submodulePaths) {
            const fullPath = NodePath.join(directory, submodulePath);
            if(NodeFileSystem.existsSync(fullPath)) {
                collectFrom(fullPath, prefix ? `${prefix}/${submodulePath}` : submodulePath);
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
// Every file that differs between `baseCommit` and HEAD, across the repository and its
// submodules, or undefined when that question cannot be answered honestly.
//
// The sibling of `getChangedFiles`, for the other machine. `getChangedFiles` diffs the working
// tree against HEAD, which answers "what have I not committed yet" — the right question on a
// laptop and the wrong one on a runner, where a fresh checkout's tree matches HEAD exactly and
// the answer is therefore always empty. Reading that emptiness as "nothing changed" would turn a
// merge gate into a no-op that deploys unexamined code, which is why CI refuses to narrow at all
// today. This function asks the question CI actually means: what did this push change, relative
// to the commit already proven and deployed.
//
// `undefined` is a real answer and the important one. It means "cannot prove what changed", and
// every caller must resolve it to running everything. Absence of evidence is never evidence of
// absence here: the cost of a wrong skip is shipping unexamined code, while the cost of a wrong
// run is a few minutes. Every failure below therefore returns undefined rather than an empty
// array, because an empty array is a positive claim that nothing changed.
//
// The shallow-checkout problem, which is why the base commit is checked for presence rather than
// assumed. `actions/checkout` fetches at `--depth=1` by default (verified in a live run's log:
// `fetch --no-tags --prune --no-recurse-submodules --depth=1`), so a commit more than one step
// back is simply not in the local object store and `git diff <base> HEAD` would fail outright.
// This reports undefined in that case rather than reaching over the network for it; see the note
// at the check itself for why fetching was tried and rejected.
//
// Submodules are deliberately not recursed. `getChangedFiles` walks them because a working-tree
// change inside a submodule is invisible from the parent; here the parent's own diff reports the
// submodule pointer moving, which is exactly the signal that matters — a pointer that moved means
// the submodule's contents changed, and a pointer that did not move means they did not. So
// `--ignore-submodules=all` is omitted on purpose, unlike its sibling: the gitlink entry is
// information rather than noise on this side.
export function getChangedFilesSinceCommit(root: string, baseCommit: string): string[] | undefined {
    if(!/^[0-9a-f]{40}$/.test(baseCommit)) {
        return undefined;
    }

    const headSha = runGitCommandQuietly(['rev-parse', 'HEAD'], root);
    if(!/^[0-9a-f]{40}$/.test(headSha)) {
        return undefined;
    }

    // Nothing to diff: this tree is already the base. A real, positive "nothing changed", and the
    // one case where an empty array is the honest answer rather than a dangerous one.
    if(headSha === baseCommit) {
        return [];
    }

    // Absent from a shallow checkout means undefined, and deliberately not a fetch.
    //
    // Fetching the base commit here would work, and it was written that way first. The problem is
    // when it runs: the changed set is computed once, up front, before any step starts, so the
    // fetch would sit on the critical path of every CI run — paid unconditionally, including on
    // the runs where nothing turns out to be skippable. Spending guaranteed seconds to maybe save
    // some is the wrong trade, and it is the same shape as any other optimization that costs more
    // than it returns on the common case.
    //
    // The caller has a better base commit available anyway. `readDeployedCommits` already asks
    // Cloudflare what is live for every worker in one batch, and what comes back carries both the
    // deployed commit and the deployed fingerprint, a content hash of what actually shipped.
    // That is a stronger claim than any file diff can make, because it cannot be fooled by a
    // commit that touches files without changing what ships.
    if(!commitIsPresentLocally(root, baseCommit)) {
        return undefined;
    }

    // Three dots, not two, and the difference is load-bearing on a branch. `a..b` reports
    // everything that differs between the two commits, which after main has moved on includes
    // other people's work that this push did not touch. `a...b` diffs from the merge base, so it
    // reports only what this line of history introduced. Attributing someone else's change to
    // this push would not cause a wrong skip, but it would cause a wrong narrow, which is the
    // same failure wearing a smaller hat.
    const result = runGitCommand(['diff', '--name-only', '--diff-filter=d', `${baseCommit}...${headSha}`], root);
    if(!result.ok) {
        return undefined;
    }

    return [
        ...new Set(
            result.stdout
                .split('\n')
                .map(function (line) {
                    return line.trim();
                })
                .filter(Boolean),
        ),
    ].sort();
}

// Whether a commit's object is in the local store. `cat-file -e` is the cheap existence check;
// `rev-parse` would succeed on a ref name that resolves to nothing fetched.
function commitIsPresentLocally(root: string, commit: string): boolean {
    return runGitCommand(['cat-file', '-e', `${commit}^{commit}`], root).ok;
}

export function getFileAtHead(filePath: string, directory: string): string | undefined {
    const repositoryRoot = runGitCommandQuietly(['rev-parse', '--show-toplevel'], directory);
    if(repositoryRoot.length === 0) {
        return undefined;
    }

    const relativePath = NodePath.relative(repositoryRoot, NodePath.resolve(filePath));
    // Outside this repository: `git show` would resolve it against the wrong tree.
    if(relativePath.startsWith('..')) {
        return undefined;
    }

    const result = runGitCommand(['show', `HEAD:${relativePath}`], directory);
    if(!result.ok) {
        return undefined;
    }
    return result.stdout;
}
