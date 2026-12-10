/*
 * Running git, and the questions the house asks of a working tree. `Git.run` and `Git.runAsynchronously` run git through
 * Program, answering Program's result with what git wrote, untrimmed, so `-z` output and porcelain lines that open
 * with a space read as git wrote them; `Git.runForBytes` and `Git.runForBytesAsynchronously` answer standard output as the bytes
 * git wrote, for a blob or an archive. They take what the house's hand-written git helpers each built for themselves:
 * input on standard input, variables set over the environment, an output bound sized for git, exit codes that are
 * answers, and a way past a hook's GIT_DIR. runGitCommand is the older call, trimmed, for its callers.
 *
 * Every git here runs through the Program in effect (Program.ts), so a test handed a Program of its own sees each
 * command git would run, and the environment git inherits is the process in effect's (Process.ts).
 */

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { currentProcess, processWorkingDirectory } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import type { ProgramResultType, ProgramRunAsynchronousOptionsInterface } from '@nexus/source/system/ProgramTypes';
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';

export interface GitRunOptionsInterface {
    // The directory git runs in, and finds its repository from. Absent is this process's working directory.
    readonly directory?: string;
    /*
     * What git reads on its standard input, text written as UTF-8 or bytes as they are, then closed: for a verb fed
     * there, as `update-index --index-info`, `patch-id`, `hash-object --stdin` and `cat-file --batch` are. Absent, git
     * reads nothing and meets the end at once.
     */
    readonly input?: { readonly text: string } | { readonly bytes: Uint8Array };
    /*
     * Variables set over the environment git inherits, for this run alone, an undefined value removing one: an index of
     * the caller's own in GIT_INDEX_FILE, a literal pathspec in GIT_LITERAL_PATHSPECS.
     */
    readonly environmentChanges?: DictionaryType<string | undefined>;
    /*
     * Leaves out the inherited variables that point git at one repository (GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE and
     * the rest), so git finds its repository from directory alone. A program a hook starts inherits the hook's, and
     * under them a git told to run in one checkout reads another. environmentChanges may set any of them again.
     */
    readonly ignoringInheritedRepository?: boolean;
    /*
     * The exit codes that answer Success, as Program takes them, for a verb whose code is its answer: `[0, 1]` for
     * `diff --quiet`, 1 a tree that differs; for `cat-file -e`, 1 an object that isn't there; for
     * `merge-base --is-ancestor`, 1 a commit that isn't one. Absent is zero alone.
     */
    readonly acceptedExitCodes?: readonly number[];
    // How long git may run before it is stopped and the answer is TimedOut. Absent is no limit.
    readonly timeoutInMilliseconds?: number;
    // The most bytes each of git's output streams may hold before it is stopped and the answer is OutputTooLarge, or
    // `Infinity` for no bound. Absent is 256 MiB.
    readonly maximumOutputBytes?: number;
}

export interface GitRunAsynchronousOptionsInterface extends GitRunOptionsInterface {
    // Stops git when aborted, by `SIGTERM` to the process this call started and nothing else. The answer is then
    // Stopped.
    readonly stop?: AbortSignal;
}

/*
 * Each call answers Program's result: what git wrote, untrimmed, with the code it exited with, or why it failed, its
 * exit code and standard error with it. A git that isn't installed is NotFound, never an empty success.
 */
export interface GitInterface {
    // Runs git to its end, blocking this process until it exits.
    readonly run: (gitArguments: readonly string[], options?: GitRunOptionsInterface) => ProgramResultType;
    // Runs git to its end without blocking.
    readonly runAsynchronously: (
        gitArguments: readonly string[],
        options?: GitRunAsynchronousOptionsInterface,
    ) => Promise<ProgramResultType>;
    // Runs git as run does, and answers its standard output as the bytes it wrote: a blob, an archive, a pack.
    readonly runForBytes: (
        gitArguments: readonly string[],
        options?: GitRunOptionsInterface,
    ) => ProgramResultType<Uint8Array>;
    // Runs git as runAsynchronously does, and answers its standard output as the bytes it wrote.
    readonly runForBytesAsynchronously: (
        gitArguments: readonly string[],
        options?: GitRunAsynchronousOptionsInterface,
    ) => Promise<ProgramResultType<Uint8Array>>;
}

/*
 * git's own bound on each output stream, well past Program's 1 MiB. What git writes grows with the repository: a
 * `log`, an `ls-files` of a large tree, a diff, a blob. The house's callers of git raise Node's 1 MiB as far as this,
 * so none of them needs to raise it here. A bound is still kept, so a runaway is stopped before it holds the
 * machine's memory.
 */
const defaultMaximumOutputBytes = 256 * 1024 * 1024;

/*
 * The variables that point git at one repository: those git itself clears when it runs a command in another
 * (`git rev-parse --local-env-vars`), less the three that carry configuration (GIT_CONFIG, GIT_CONFIG_PARAMETERS and
 * GIT_CONFIG_COUNT), which say how git runs rather than where, so a sealed test's settings survive; and GIT_NAMESPACE,
 * which narrows the refs a repository shows.
 */
const repositoryVariables: ReadonlySet<string> = new Set([
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_IMPLICIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_GRAFT_FILE',
    'GIT_NO_REPLACE_OBJECTS',
    'GIT_REPLACE_REF_BASE',
    'GIT_SHALLOW_FILE',
    'GIT_PREFIX',
    'GIT_NAMESPACE',
]);

/*
 * What Program is asked to run git with. Ignoring the inherited repository hands Program this process's environment
 * less the repository's variables, which environmentChanges are then made over; otherwise Program makes them over this
 * process's own.
 */
function programOptions(options: GitRunAsynchronousOptionsInterface): ProgramRunAsynchronousOptionsInterface {
    return {
        maximumOutputBytes: options.maximumOutputBytes ?? defaultMaximumOutputBytes,
        ...(options.ignoringInheritedRepository === true
            ? {
                  environment: Object.fromEntries(
                      Object.entries(currentProcess().environmentVariables()).filter(function([name]) {
                          return !repositoryVariables.has(name);
                      }),
                  ),
              }
            : {}),
        ...(options.environmentChanges === undefined ? {} : { environmentChanges: options.environmentChanges }),
        ...(options.directory === undefined ? {} : { directory: options.directory }),
        ...(options.input === undefined ? {} : { input: options.input }),
        ...(options.acceptedExitCodes === undefined ? {} : { acceptedExitCodes: options.acceptedExitCodes }),
        ...(options.timeoutInMilliseconds === undefined
            ? {}
            : { timeoutInMilliseconds: options.timeoutInMilliseconds }),
        ...(options.stop === undefined ? {} : { stop: options.stop }),
    };
}

/*
 * git, run with an argument list and never a shell line, so a path, a ref or a message in it is data rather than
 * syntax.
 *
 * @example
 * const staged = Git.run(['diff', '--cached', '--name-only', '-z'], { directory });
 * if(staged.outcome === 'Failure') return staged;
 * const paths = splitGitRecords(staged.standardOutput);
 *
 * @example
 * const differs = Git.run(['diff', '--quiet', 'HEAD'], { directory, acceptedExitCodes: [0, 1] });
 * if(differs.outcome === 'Success' && differs.exitCode === 1) return 'Dirty';
 *
 * @example
 * const blob = Git.runForBytes(['cat-file', 'blob', objectName], { directory });
 */
export const Git: GitInterface = {
    run: function(gitArguments: readonly string[], options: GitRunOptionsInterface = {}): ProgramResultType {
        return Program.run('git', gitArguments, programOptions(options));
    },
    runAsynchronously: async function(
        gitArguments: readonly string[],
        options: GitRunAsynchronousOptionsInterface = {},
    ): Promise<ProgramResultType> {
        return Program.runAsynchronously('git', gitArguments, programOptions(options));
    },
    runForBytes: function(
        gitArguments: readonly string[],
        options: GitRunOptionsInterface = {},
    ): ProgramResultType<Uint8Array> {
        return Program.runForBytes('git', gitArguments, programOptions(options));
    },
    runForBytesAsynchronously: async function(
        gitArguments: readonly string[],
        options: GitRunAsynchronousOptionsInterface = {},
    ): Promise<ProgramResultType<Uint8Array>> {
        return Program.runForBytesAsynchronously('git', gitArguments, programOptions(options));
    },
};

/*
 * The records of git's `-z` output: what it wrote between zero bytes, each path or field whole, never quoted, so a
 * name holding a newline, a tab or a letter past ASCII reads as it is. Most verbs end every record with a zero byte
 * (`ls-files -z`, `diff -z`, `status -z`) and `log -z` puts one between records, so one zero byte at the end closes
 * the last record rather than opening an empty one. An empty record between two is kept: `log -z --format=%b` writes
 * one for a commit with no body.
 */
export function splitGitRecords(text: string): string[] {
    if(text === '') {
        return [];
    }
    const records = text.split('\0');
    if(text.endsWith('\0')) {
        records.pop();
    }
    return records;
}

/*
 * The outcome of one git invocation: what it printed, and whether it worked.
 *
 * `ok` exists because stdout alone cannot answer the question. A git command that fails prints
 * nothing to stdout, and a git command that legitimately has nothing to report also prints
 * nothing to stdout, so a bare string return collapses "it broke" and "there is nothing" into
 * the same value.
 */
export interface GitCommandResultInterface {
    stdout: string;
    stderr: string;
    ok: boolean;
}

/*
 * Run a git command and report both what it said and whether it succeeded.
 *
 * An argument list, never a shell string. The arguments here routinely carry values from outside
 * this function, a commit sha, a path, a ref, and a shell string would let any of them break out
 * into the shell. Git.run passes them as literal arguments, so a path with a space or a ref with
 * a semicolon is data rather than syntax.
 *
 * stderr is captured rather than inherited so a probing caller (asking a question that is
 * allowed to fail, like "is this a repository?") does not spray git's diagnostics across a
 * terminal that was in the middle of something else.
 *
 * A caller that does not care why a command failed reads `.stdout`, which is usually the empty
 * string on failure; a caller that needs to tell "it broke" from "there is nothing" reads `.ok`.
 * Both streams are trimmed, which suits a one-line answer and breaks `-z` output and porcelain
 * lines that open with a space; Git.run answers them untrimmed, with input, environment changes
 * and why it failed.
 *
 * Its output bound is Node's own 1 MiB, which its callers were written against, where Git.run's
 * is 256 MiB.
 */
export function runGitCommand(commandArguments: string[], directory?: string): GitCommandResultInterface {
    const result = Git.run(commandArguments, {
        ...(directory === undefined ? {} : { directory }),
        maximumOutputBytes: 1024 * 1024,
    });
    return {
        stdout: result.standardOutput.trim(),
        stderr: result.standardError.trim(),
        // A git that never ran at all (git missing) is a failure, never an empty success.
        ok: result.outcome === 'Success',
    };
}

/*
 * The commit this working tree is on, as a full 40-character sha, or undefined when it cannot be
 * determined (not a repository, git unavailable).
 *
 * `GITHUB_SHA` wins when set, because in CI the checkout is often detached or shallow and the
 * environment variable is the authoritative answer for what is being built. Falls back to asking
 * git directly, which is the local case.
 *
 * A dirty tree returns undefined rather than the sha: the sha would name a commit whose code is
 * not what is about to be deployed, and a confidently wrong answer is worse here than no answer.
 * Callers stamping a deploy should treat undefined as "cannot attribute this build".
 */
export function getCurrentGitCommitSha(directory: string): string | undefined {
    const environmentSha = currentProcess().environmentVariables().GITHUB_SHA;
    if(environmentSha && environmentSha.length > 0) {
        return environmentSha;
    }

    const sha = runGitCommand(['rev-parse', 'HEAD'], directory).stdout;
    if(!/^[0-9a-f]{40}$/.test(sha)) {
        return undefined;
    }

    // `--quiet` exits non-zero when the tree differs from `HEAD`. `status --porcelain` would also
    // report untracked files, which do not necessarily ship, so diff against `HEAD` is the tighter
    // question: is the code different from the commit I am about to name?
    const dirty = !runGitCommand(['diff', '--quiet', 'HEAD'], directory).ok;

    return dirty ? undefined : sha;
}

// Every file changed since `HEAD` across the repo and its submodules: unstaged, staged, and
// untracked (git-ignored files excluded via --exclude-standard, deletions excluded via
// --diff-filter=d). Submodule paths come from .gitmodules and are prefixed so the returned
// paths are relative to `root`. Sorted + de-duplicated.
export function getChangedFiles(root: string): string[] {
    const files = new Set<string>();

    /*
     * Two properties matter here, and both fail silently when they are missing.
     *
     * It recurses through nested submodules at every level rather than reading the root
     * `.gitmodules` once. Submodules nest: a change inside a submodule of a submodule is
     * invisible to a single-level walk, and this file lives in exactly that position, so a
     * shallow walk cannot even report edits to itself. Every consumer of this function
     * (lint-on-changed-files, format verify) would skip those files without saying so.
     *
     * It returns files only, never directories. Asked about a directory that is itself a
     * submodule, `git diff --name-only` in the parent reports the submodule's path rather than
     * the files inside it, which puts a directory into a list whose contract is files. A caller
     * that hashes these paths would hash a directory and either throw or hash nothing, and
     * hashing nothing reads as "unchanged" — the worst answer this function can give.
     * `--ignore-submodules=all` drops those entries and the recursion supplies the real files.
     */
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

        /*
         * A failed probe is not an empty one, and the two must not look alike. This function
         * feeds lint-and-format-on-changed-files, so reading a git failure as "nothing changed"
         * would skip the checks and report success — the most expensive way this function can
         * be wrong.
         *
         * It warns rather than throws, because the caller is a lint run and the containing walk
         * is best-effort across a tree of submodules: one unreadable submodule should narrow the
         * answer, not abort checking the rest of the repository. The warning is the honest
         * signal that the set below is incomplete; silence would have been the lie.
         */
        for(const failure of [changed, staged, untracked]) {
            if(!failure.ok) {
                StandardError.writeLine(
                    `getChangedFiles: git failed in ${directory}, ` +
                        `results may be incomplete: ${failure.stderr || 'no stderr'}`,
                );
            }
        }

        [changed, staged, untracked].forEach(function(result) {
            result.stdout
                .split('\n')
                .filter(Boolean)
                .forEach(function(file) {
                    files.add(prefix ? `${prefix}/${file}` : file);
                });
        });

        // Descend into this level's own submodules. Reading `.gitmodules` at every level rather
        // than only at the root is the whole fix: each submodule declares its own children, and
        // nothing but recursion finds a submodule two levels down.
        const gitModules = File.readText(Path.join(directory || '.', '.gitmodules'));
        if(gitModules.outcome === 'Failure' && gitModules.failure === 'Missing') {
            return;
        }
        Assert.succeeded(gitModules, 'a .gitmodules git keeps in a checkout this process reads is readable to it');
        // `flatMap` lets a match with no captured path contribute nothing instead of a blank entry
        const submodulePaths = [...gitModules.text.matchAll(/path\s*=\s*(.+)/g)].flatMap(function(matchResult) {
            const [, submodulePath] = matchResult;
            return submodulePath === undefined ? [] : [submodulePath.trim()];
        });
        for(const submodulePath of submodulePaths) {
            const fullPath = Path.join(directory || '.', submodulePath);
            if(File.exists(fullPath)) {
                collectFrom(fullPath, prefix ? `${prefix}/${submodulePath}` : submodulePath);
            }
        }
    }

    collectFrom(root, '');

    return [...files].sort();
}

// Whether a commit's object is in the local store. `cat-file -e` is the cheap existence check;
// `rev-parse` would succeed on a ref name that resolves to nothing fetched.
function commitIsPresentLocally(root: string, commit: string): boolean {
    return runGitCommand(['cat-file', '-e', `${commit}^{commit}`], root).ok;
}

/*
 * Every file that differs between `baseCommit` and `HEAD`, across the repository and its
 * submodules, or undefined when that question cannot be answered honestly.
 *
 * The sibling of `getChangedFiles`, for the other machine. `getChangedFiles` diffs the working
 * tree against `HEAD`, which answers "what have I not committed yet" — the right question on a
 * laptop and the wrong one on a runner, where a fresh checkout's tree matches `HEAD` exactly and
 * the answer is therefore always empty. Reading that emptiness as "nothing changed" would turn a
 * merge gate into a no-op that deploys unexamined code, which is why CI refuses to narrow at all
 * today. This function asks the question CI actually means: what did this push change, relative
 * to the commit already proven and deployed.
 *
 * `undefined` is a real answer and the important one. It means "cannot prove what changed", and
 * every caller must resolve it to running everything. Absence of evidence is never evidence of
 * absence here: the cost of a wrong skip is shipping unexamined code, while the cost of a wrong
 * run is a few minutes. Every failure below therefore returns undefined rather than an empty
 * array, because an empty array is a positive claim that nothing changed.
 *
 * The shallow-checkout problem, which is why the base commit is checked for presence rather than
 * assumed. `actions/checkout` fetches at `--depth=1` by default (verified in a live run's log:
 * `fetch --no-tags --prune --no-recurse-submodules --depth=1`), so a commit more than one step
 * back is simply not in the local object store and `git diff <base> HEAD` would fail outright.
 * This reports undefined in that case rather than reaching over the network for it; see the note
 * at the check itself for why fetching was tried and rejected.
 *
 * Submodules are deliberately not recursed. `getChangedFiles` walks them because a working-tree
 * change inside a submodule is invisible from the parent; here the parent's own diff reports the
 * submodule pointer moving, which is exactly the signal that matters — a pointer that moved means
 * the submodule's contents changed, and a pointer that did not move means they did not. So
 * `--ignore-submodules=all` is omitted on purpose, unlike its sibling: the gitlink entry is
 * information rather than noise on this side.
 */
export function getChangedFilesSinceCommit(root: string, baseCommit: string): string[] | undefined {
    if(!/^[0-9a-f]{40}$/.test(baseCommit)) {
        return undefined;
    }

    const headSha = runGitCommand(['rev-parse', 'HEAD'], root).stdout;
    if(!/^[0-9a-f]{40}$/.test(headSha)) {
        return undefined;
    }

    // Nothing to diff: this tree is already the base. A real, positive "nothing changed", and the
    // one case where an empty array is the honest answer rather than a dangerous one.
    if(headSha === baseCommit) {
        return [];
    }

    /*
     * Absent from a shallow checkout means undefined, and deliberately not a fetch.
     *
     * Fetching the base commit here would work, and it was written that way first. The problem is
     * when it runs: the changed set is computed once, up front, before any step starts, so the
     * fetch would sit on the critical path of every CI run — paid unconditionally, including on
     * the runs where nothing turns out to be skippable. Spending guaranteed seconds to maybe save
     * some is the wrong trade, and it is the same shape as any other optimization that costs more
     * than it returns on the common case.
     *
     * The caller has a better base commit available anyway. `readDeployedCommits` already asks
     * Cloudflare what is live for every worker in one batch, and what comes back carries both the
     * deployed commit and the deployed fingerprint, a content hash of what actually shipped.
     * That is a stronger claim than any file diff can make, because it cannot be fooled by a
     * commit that touches files without changing what ships.
     */
    if(!commitIsPresentLocally(root, baseCommit)) {
        return undefined;
    }

    /*
     * Three dots, not two, and the difference is load-bearing on a branch. `a..b` reports
     * everything that differs between the two commits, which after main has moved on includes
     * other people's work that this push did not touch. `a...b` diffs from the merge base, so it
     * reports only what this line of history introduced. Attributing someone else's change to
     * this push would not cause a wrong skip, but it would cause a wrong narrow, which is the
     * same failure wearing a smaller hat.
     */
    const result = runGitCommand(['diff', '--name-only', '--diff-filter=d', `${baseCommit}...${headSha}`], root);
    if(!result.ok) {
        return undefined;
    }

    return [
        ...new Set(
            result.stdout
                .split('\n')
                .map(function(line) {
                    return line.trim();
                })
                .filter(Boolean),
        ),
    ].sort();
}

/*
 * A file's contents as of `HEAD`, or undefined when `HEAD` has no such file.
 *
 * The point is to read the committed version of something the working tree may have since
 * rewritten. A generated artifact is the motivating case: comparing a freshly generated file
 * against the copy on disk proves nothing, because the same run just wrote that copy. The
 * committed ancestor is the only version anyone else could have.
 *
 * Undefined covers every "there is no committed ancestor" case together — a newly added file, a
 * path outside the repository, a detached or empty `HEAD`, git unavailable — because callers treat
 * them identically: there is no prior version, so there is nothing to compare against.
 *
 * The path is resolved relative to its own repository, so this works unchanged inside a submodule.
 * `git show HEAD:<path>` takes a repository-relative path, and an absolute one from the caller
 * would silently miss.
 */
export function getFileAtHead(filePath: string, directory: string): string | undefined {
    const repositoryRoot = runGitCommand(['rev-parse', '--show-toplevel'], directory).stdout;
    if(repositoryRoot.length === 0) {
        return undefined;
    }

    const relativePath = Path.relative(Path.absolute(filePath || '.', processWorkingDirectory()), repositoryRoot);
    // Outside this repository: `git show` would resolve it against the wrong tree.
    if(relativePath.startsWith('..')) {
        return undefined;
    }

    const result = runGitCommand(['show', `HEAD:${relativePath === '.' ? '' : relativePath}`], directory);
    if(!result.ok) {
        return undefined;
    }
    return result.stdout;
}

// The files and directories git keeps while an operation is stopped partway. Each is resolved
// through `git rev-parse --git-path` rather than joined onto `.git`, because a submodule or a
// linked worktree keeps its git directory somewhere else.
const operationInProgressMarkers = [
    { gitPath: 'MERGE_HEAD', description: 'a merge is in progress' },
    { gitPath: 'REBASE_HEAD', description: 'a rebase is in progress' },
    { gitPath: 'rebase-merge', description: 'a rebase is in progress' },
    { gitPath: 'rebase-apply', description: 'a rebase or am is in progress' },
    { gitPath: 'CHERRY_PICK_HEAD', description: 'a cherry-pick is in progress' },
    { gitPath: 'REVERT_HEAD', description: 'a revert is in progress' },
    { gitPath: 'BISECT_LOG', description: 'a bisect is in progress' },
];

// How many paths to name per kind of change before summarizing the rest as a count
const maximumHazardPathsNamed = 5;

// Function to summarize one kind of change as "3 unresolved conflicts: a, b, c"
function describeHazardPaths(label: string, paths: string[]): string {
    const named = paths.slice(0, maximumHazardPathsNamed).join(', ');
    const remainder =
        paths.length > maximumHazardPathsNamed ? `, and ${paths.length - maximumHazardPathsNamed} more` : '';
    return `${paths.length} ${label}: ${named}${remainder}`;
}

/*
 * Every reason it would be unsafe to run a checkout or pull in a repository: uncommitted or untracked
 * changes, unresolved conflicts, an operation stopped partway, or not being a repository at all. An
 * empty array means the tree is clean and at rest. It fails closed: anything it cannot read counts as
 * a reason. It only ever reads.
 *
 * For a script that reaches into another repository (Structure's `s gu` checks out and pulls inside
 * the API, nexus and base checkouts). A checkout or pull run over someone's in-progress work drags it
 * onto another branch, or fails halfway and leaves the tree worse than it found it.
 *
 * Status is read as porcelain v2, because runGitCommand trims its output and every v1 line can open
 * with a space (` M file`) that trimming would eat from the first line. A v2 line opens with its kind,
 * `1` or `2` for a change, `u` for an unmerged path, `?` for an untracked one, so trimming cannot
 * reach a field. Untracked files count: a new file someone has not added yet is in-progress work too.
 * Unresolved conflicts are read from status, not only from MERGE_HEAD, because a stash pop or a
 * `checkout --merge` leaves conflicts with no marker at all.
 *
 * `excludedPathspecs` leaves paths out of the change check, for output the calling script itself
 * writes into that repository and is about to write again, so its own exhaust never blocks its next
 * run. It never excludes anything from the operation-in-progress check.
 */
export function listWorkingTreeHazards(repositoryDirectory: string, excludedPathspecs: string[] = []): string[] {
    if(File.missing(repositoryDirectory)) {
        return ['the directory does not exist'];
    }
    if(!runGitCommand(['rev-parse', '--git-dir'], repositoryDirectory).ok) {
        return ['it is not a git repository'];
    }

    const hazards: string[] = [];

    const status = runGitCommand(
        [
            'status',
            '--porcelain=v2',
            '--untracked-files=all',
            '--',
            '.',
            ...excludedPathspecs.map(function(pathspec) {
                return `:(exclude)${pathspec}`;
            }),
        ],
        repositoryDirectory,
    );
    if(!status.ok) {
        hazards.push('git status could not be read');
    }
    else {
        const unmergedPaths: string[] = [];
        const untrackedPaths: string[] = [];
        const changedPaths: string[] = [];
        for(const line of status.stdout.split('\n')) {
            const fields = line.split(' ');
            // The path follows a fixed number of fields for each kind of line, and may hold spaces itself
            if(fields[0] === '1') {
                changedPaths.push(fields.slice(8).join(' '));
            }
            else if(fields[0] === '2') {
                // A rename or copy: the new path, then a tab, then the path it came from
                changedPaths.push(fields.slice(9).join(' ').split('\t')[0] ?? '');
            }
            else if(fields[0] === 'u') {
                unmergedPaths.push(fields.slice(10).join(' '));
            }
            else if(fields[0] === '?') {
                untrackedPaths.push(line.slice(2));
            }
        }
        if(unmergedPaths.length > 0) {
            hazards.push(describeHazardPaths('unresolved conflicts', unmergedPaths));
        }
        if(changedPaths.length > 0) {
            hazards.push(describeHazardPaths('uncommitted changes', changedPaths));
        }
        if(untrackedPaths.length > 0) {
            hazards.push(describeHazardPaths('untracked files', untrackedPaths));
        }
    }

    // Operations stopped partway, which can hold a tree that reads clean (a merge with nothing left to
    // resolve, a rebase paused at an edit step). One rev-parse answers every marker, one resolved path
    // per line, in the order asked.
    const markers = runGitCommand(
        [
            'rev-parse',
            ...operationInProgressMarkers.flatMap(function(marker) {
                return ['--git-path', marker.gitPath];
            }),
        ],
        repositoryDirectory,
    );
    if(!markers.ok) {
        hazards.push('the git directory could not be read');
    }
    else {
        const root = Path.absolute(repositoryDirectory || '.', processWorkingDirectory());
        const markerPaths = markers.stdout.split('\n');
        const descriptions = new Set<string>();
        operationInProgressMarkers.forEach(function(marker, markerIndex) {
            const markerPath = markerPaths[markerIndex];
            if(markerPath && File.exists(Path.absolute(markerPath, root))) {
                descriptions.add(marker.description);
            }
        });
        hazards.push(...descriptions);
    }

    return hazards;
}
