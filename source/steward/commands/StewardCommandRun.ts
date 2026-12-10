// Runs the standard command a command line names, writes its report, and answers the exit code (contract/Commands.md):
// the skeleton every project's steward runs on, so a project's own steward holds only its own steps and calls run.

// Dependencies - Nexus
import { recordIfBug, rethrowIfBug } from '@nexus/source/errors/Bug';
import { errorCauseWithoutPath, isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureCause } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import type { InvocationInterface } from '@nexus/source/steward/commands/StewardCommandArguments';
import {
    FlagDryRun,
    FlagStep,
    parseStewardCommandArguments,
    ReportToLog,
    validateProject,
    writeHelp,
} from '@nexus/source/steward/commands/StewardCommandArguments';
import {
    candidateMissingFromHistory,
    historyGitDirectory,
} from '@nexus/source/steward/commands/StewardCommandCheckout';
import type { RunStateInterface, TreeUnderTestType } from '@nexus/source/steward/commands/StewardCommandContext';
import { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import {
    declarationOf,
    describeDeclaration,
    explainReportAt,
} from '@nexus/source/steward/commands/StewardCommandExplain';
import { FirstParentStepName, orderedSteps } from '@nexus/source/steward/commands/StewardCommandFirstParent';
import type { InputsInterface } from '@nexus/source/steward/commands/StewardCommandInputs';
import {
    judgeCacheProblem,
    readInputs,
    VariableBase,
    VariableBuiltFrom,
    VariableCandidate,
    VariableEvent,
    VariableHistory,
    VariableReplay,
} from '@nexus/source/steward/commands/StewardCommandInputs';
import { readMachine } from '@nexus/source/steward/commands/StewardCommandMachine';
import { StewardCommandNotNow } from '@nexus/source/steward/commands/StewardCommandNotNow';
import { LineGuard, plain, writeText } from '@nexus/source/steward/commands/StewardCommandOutput';
import type {
    CommandInterface,
    ProjectInterface,
    StepInterface,
    StepVerdictType,
    StewardEnvironmentInterface,
} from '@nexus/source/steward/commands/StewardCommandProject';
import { StewardCommandRefuse } from '@nexus/source/steward/commands/StewardCommandRefuse';
import { StewardCommandStepSkipped } from '@nexus/source/steward/commands/StewardCommandStepSkipped';
import type {
    CommandType as ReportCommand,
    DeclarationInterface,
    FailureInterface,
    FindingInterface,
    InstallInterface,
    LandingInterface,
    MachineInterface,
    MeasureSkippedInterface,
    OutcomeType,
} from '@nexus/source/steward/report/StewardReportObjects';
import type { StewardReportObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import { relativeToRoots } from '@nexus/source/steward/report/StewardReportRoots';
import { StewardReportWriter } from '@nexus/source/steward/report/StewardReportWriter';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';
import { Process } from '@nexus/source/system/Process';
import { oneLine } from '@nexus/source/text/String';
import { commonDirectoryOf, gitDirectoryOf, readHead } from '@nexus/source/version-control/GitDirectory';
import type { TreeCopyBoundsInterface } from '@nexus/source/version-control/GitObjects';
import { copyCommitTree, makeCopiedTreeWritable } from '@nexus/source/version-control/GitObjects';
import { GitTreeCopyWriteFailed } from '@nexus/source/version-control/GitTreeCopyWriteFailed';

// Each outcome's exit code, contract/Commands.md's Exit codes.
export const ExitCodes: ReadonlyMap<OutcomeType, number> = new Map<OutcomeType, number>([
    ['Passed', 0],
    ['Failed', 1],
    ['Refused', 2],
    ['NotNow', 75],
    ['TimedOut', 124],
]);

// Why a step a verify of named steps wasn't asked is Skipped, as Report.md's StepEnded spells it.
const notAsked = 'not asked';

// The reason a step that skipped itself is recorded with when its own reason, cleaned to one line, says nothing.
const skippedWithoutAReason = 'the step skipped itself and gave no reason';

// The bounds a copy of the candidate's tree holds (contract/Commands.md, Where a candidate is copied): how many files it
// copies, a directory and a link each counting one, how many bytes their contents take together, how many bytes a path
// takes, and how many directories deep it goes. Past any, the run is refused, naming the bound.
export const CandidateCopyFilesMost = 200_000;
export const CandidateCopyBytesMost = 8 * 1024 * 1024 * 1024;
export const CandidateCopyPathBytesMost = 4096;
export const CandidateCopyDepthMost = 128;

export const CandidateCopyBounds: TreeCopyBoundsInterface = {
    files: CandidateCopyFilesMost,
    bytes: CandidateCopyBytesMost,
    pathBytes: CandidateCopyPathBytesMost,
    depth: CandidateCopyDepthMost,
};

// The names the candidate's tree is copied under in the run's scratch: read-only for candidateTree, and writable, with
// its dependencies installed, as the work tree a step runs the candidate's code in.
const candidateTreeName = 'candidate';
const workTreeName = 'under-test';

// The variables that point git at another repository, index or object store than the one it finds from where it runs,
// left out of the git that writes the work tree's index, so it writes the work tree's own.
const gitPlaceVariables: readonly string[] = [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_COMMON_DIR',
];

// How the run's one copy of the candidate's tree ended: the tree's directory, or the refusal or hold every later ask
// throws again.
type CandidateCopiedType =
    | { readonly type: 'Copied'; readonly directory: string }
    | { readonly type: 'NotCopied'; readonly thrown: StewardCommandRefuse | StewardCommandNotNow };

// Whether the disk holding directory folds case: a file made there under a lowercase name is found under the same name
// in uppercase. The probe is removed before it answers, and a probe that can't be made, looked at or removed answers
// that failure.
function diskFoldsCase(directory: string): FileSystemResultType<{ readonly foldsCase: boolean }> {
    const probe = Path.join(directory, 'case-probe');
    const made = File.write(probe, '', { onlyIfMissing: true });
    if(made.outcome === 'Failure') {
        return made;
    }
    const looked = File.status(Path.join(directory, 'CASE-PROBE'), { followSymbolicLinks: false });
    const removed = File.remove(probe);
    if(looked.outcome === 'Failure' && looked.code !== 'ENOENT') {
        return looked;
    }
    if(removed.outcome === 'Failure') {
        return removed;
    }
    return { outcome: 'Success', foldsCase: looked.outcome === 'Success' };
}

// Whether path is root or lies under it, each read through its links first, so a scratch reached by a link into the
// checkout counts as inside. A path whose links can't be read is compared as it is given.
function liesWithin(path: string, root: string): boolean {
    const resolve = function(given: string): string {
        const resolved = File.realPath(given);
        return resolved.outcome === 'Success' ? resolved.realPath : given;
    };
    const resolvedPath = resolve(path);
    const resolvedRoot = resolve(root);
    return resolvedPath === resolvedRoot || resolvedPath.startsWith(resolvedRoot + Path.separator);
}

// Removes a run's scratch, a copied tree in it given its write permission back first so it can be removed, and answers
// why it couldn't be, or undefined once it is gone.
function scratchRemovalFailure(scratch: string): string | undefined {
    try {
        makeCopiedTreeWritable(scratch);
    }
    catch(error) {
        // makeCopiedTreeWritable throws the system's own error for a directory it can't look at, change or list.
        if(isErrorNumberException(error) && typeof error.code === 'string') {
            return errorCauseWithoutPath(error);
        }
        throw error;
    }
    const removed = Directory.remove(scratch);
    return removed.outcome === 'Failure' ? fileSystemFailureCause(removed) : undefined;
}

// Why the candidate's dependencies weren't installed, when the project's install under test threw.
function installThrewMessage(thrown: unknown): string {
    return `the candidate's dependencies can't be installed: ${errorMessage(thrown)}`;
}

// Why the run is refused, when the project's function deriving its install threw.
function installNotDerivedMessage(thrown: unknown): string {
    return `the install can't be derived: ${errorMessage(thrown)}`;
}

function exitCodeOf(outcome: OutcomeType): number {
    return ExitCodes.get(outcome) ?? 1;
}

// The project's root as the machine may spell it in a tool's words: as it was handed, and as the path its links
// resolve to, such as macOS's /private/var for /var, when that differs.
function rootsOf(root: string): string[] {
    const roots = [root];
    // A root that can't be resolved is spelled only as it was handed.
    const resolved = File.realPath(root);
    if(resolved.outcome === 'Success' && resolved.realPath !== root) {
        roots.push(resolved.realPath);
    }
    return roots;
}

// Opens the report's destination: framed on standard output for Log, or when none is named and standard output isn't a
// terminal; plain lines in a file for a path; kept back from a person's terminal otherwise, through a writer that
// still holds every object to the contract. A file is emptied as it opens and each line added to its end as it is
// written, so nothing is left open for the run to close.
function openReport(
    destination: string | undefined,
    environment: StewardEnvironmentInterface,
    output: LineGuard,
): { readonly writer: StewardReportWriter; readonly problem: undefined } | { readonly problem: string } {
    if(destination === undefined && environment.standardOutputIsTerminal) {
        const keptBack: SynchronousByteWriterInterface = {
            write: function() {
                // A person's terminal is kept from the report, which the writer still holds to the contract.
            },
        };
        return { writer: StewardReportWriter.toFile(keptBack), problem: undefined };
    }
    if(destination === undefined || destination === ReportToLog) {
        return { writer: StewardReportWriter.toLog(output.lineStart), problem: undefined };
    }
    const path = Path.isAbsolute(destination) ? destination : Path.join(environment.workingDirectory, destination);
    const emptied = File.write(path, '');
    if(emptied.outcome === 'Failure') {
        return {
            problem: `the report's file ${encodeJson(destination)} can't be written: ${fileSystemFailureCause(emptied)}`,
        };
    }
    const file: SynchronousByteWriterInterface = {
        write: function(bytes: Uint8Array): void {
            // The report's writer takes this writer's throw as the report broken, and says it.
            const appended = File.append(path, bytes);
            if(appended.outcome === 'Failure') {
                throw new Error(fileSystemFailureCause(appended));
            }
        },
    };
    return { writer: StewardReportWriter.toFile(file), problem: undefined };
}

// How a step's run settled: it returned a verdict, it threw, or the command's deadline passed first.
type StepSettledType =
    | { readonly kind: 'Returned'; readonly verdict: StepVerdictType | undefined }
    | { readonly kind: 'Threw'; readonly thrown: unknown }
    | { readonly kind: 'Deadline' }
    | { readonly kind: 'Crashed'; readonly error: unknown };

// A deadline in words: milliseconds under a second, seconds past it.
function durationText(milliseconds: number): string {
    if(milliseconds < 1000) {
        return `${String(milliseconds)}ms`;
    }
    return `${String(milliseconds / 1000)}s`;
}

// One run of one command: what it was asked, where its report goes, and what its steps left for after the last of them.
class CommandRun implements RunStateInterface {
    readonly project: ProjectInterface;
    readonly environment: StewardEnvironmentInterface;
    readonly output: LineGuard;
    readonly writer: StewardReportWriter;
    readonly invocation: InvocationInterface;
    readonly command: ReportCommand;
    readonly held: CommandInterface | undefined;
    // The project's root as the machine spells it, with each copied tree's put before it once that is copied.
    roots: readonly string[];
    readonly startInMilliseconds: number;
    inputs: InputsInterface = { event: 'Ask', replay: 'Kept', builtFrom: 'Candidate' };
    landing: LandingInterface | undefined = undefined;
    // The first step that ended Failed, named in the reason every step skipped after it holds. Absent while none has.
    failedAt: string | undefined = undefined;
    // The first step outside the Measure phase that ended Skipped, whatever skipped it, which holds back a landing.
    // Absent while none has.
    firstSkipped: string | undefined = undefined;
    // Each step of the Measure phase that ended Skipped, in the order they ended, with its reason, which a landing
    // names.
    readonly measureSkipped: MeasureSkippedInterface[] = [];
    // The first message of each measurement that failed on a verify, by step, the reason its step is Skipped with.
    readonly measurementFailures = new Map<string, string>();
    // Whether a step of the project's own ended Passed or Replayed, a measurement on a verify not counting. A run in
    // which none did judged nothing, and is refused rather than passed.
    judged = false;
    // The Declaration an explain run wrote, so the words it says hold the same install as its report.
    declared: DeclarationInterface | undefined = undefined;
    readonly generatedChanged: string[] = [];
    readonly artifactsKept = new Set<string>();
    // The first object the skeleton couldn't write. A report that doesn't read whole is no report, so a run that would
    // pass doesn't.
    reportFailure: unknown = undefined;
    // Hands a crash to the step running now, and is absent between steps.
    stepCrashed: ((error: unknown) => void) | undefined = undefined;
    // Whether a crash came while no step ran: the run then ends Failed, whatever its steps said.
    crashedOutside = false;
    // Why a run that judged nothing ended: the first refusal, hold or deadline, written as End's reason, since such a
    // run has no Failure to say it.
    endReason: string | undefined = undefined;
    // The machine read as the run began, and the way to stop what is still being read. Both absent for a run that
    // reads no machine.
    machineRead: Promise<MachineInterface | undefined> | undefined = undefined;
    readonly stopMachineRead = new AbortController();
    // The run's own scratch, made in the environment's temporary directory on first use and removed as the run ends.
    // Absent until something needs it.
    scratch: string | undefined = undefined;
    // How the candidate's tree was copied, on the first ask. Absent until a step asks.
    candidateCopied: CandidateCopiedType | undefined = undefined;
    // The work tree being made, or made, on the first ask: held as the promise, set before anything is awaited, so an
    // ask made while it is still being made waits for the same one. Absent until a step asks.
    workTreeMade: Promise<TreeUnderTestType> | undefined = undefined;

    constructor(
        project: ProjectInterface,
        environment: StewardEnvironmentInterface,
        output: LineGuard,
        writer: StewardReportWriter,
        invocation: InvocationInterface,
        command: ReportCommand,
        roots: readonly string[],
    ) {
        this.project = project;
        this.environment = environment;
        this.output = output;
        this.writer = writer;
        this.invocation = invocation;
        this.command = command;
        this.held = invocation.held;
        this.roots = roots;
        this.startInMilliseconds = environment.clock.elapsedInMilliseconds();
    }

    // Hands a crash no step's promise held to the step running now, or, between steps, fails the run.
    crashed(error: unknown): void {
        if(this.stepCrashed !== undefined) {
            this.stepCrashed(error);
            return;
        }
        if(!this.crashedOutside) {
            this.crashedOutside = true;
            writeText(
                this.environment.standardError,
                `steward ${this.invocation.word}: crashed outside any step, so the run fails: ${this.relative(errorMessage(error))}\n`,
            );
        }
    }

    // The tree the run judges: the checkout when STEWARD_CANDIDATE is unset, and otherwise the candidate's tree, copied
    // once, on the first ask, and handed to every ask after it, as is a refusal or hold that ended the copy.
    candidateTree(): string {
        if(this.inputs.candidate === undefined) {
            return this.environment.workingDirectory;
        }
        this.candidateCopied ??= this.copyCandidate(this.inputs.candidate, candidateTreeName);
        if(this.candidateCopied.type === 'NotCopied') {
            throw this.candidateCopied.thrown;
        }
        return this.candidateCopied.directory;
    }

    // Copies the candidate's tree from git's own objects in STEWARD_HISTORY's repository, or the checkout's when that is
    // unset, into the run's scratch under name, read-only. What the tree or the history gets wrong refuses the run; what
    // the machine can't write holds it for later.
    copyCandidate(candidate: string, name: string): CandidateCopiedType {
        const root = this.environment.workingDirectory;
        const gitDirectory = this.historyGitDirectory();
        const source = this.inputs.history === undefined ? "the checkout's history" : VariableHistory;
        if(gitDirectory === undefined) {
            return {
                type: 'NotCopied',
                thrown: new StewardCommandRefuse(
                    `the checkout holds no git directory and ${VariableHistory} is unset, so the candidate ${candidate} can't be copied`,
                ),
            };
        }
        const missing = candidateMissingFromHistory(root, this.inputs.history, candidate);
        if(missing !== undefined) {
            return { type: 'NotCopied', thrown: missing };
        }
        let scratch: string;
        try {
            scratch = this.runScratch();
        }
        catch(error) {
            if(error instanceof StewardCommandRefuse || error instanceof StewardCommandNotNow) {
                return { type: 'NotCopied', thrown: error };
            }
            throw error;
        }
        const probed = diskFoldsCase(scratch);
        if(probed.outcome === 'Failure') {
            return {
                type: 'NotCopied',
                thrown: new StewardCommandNotNow(
                    `the run's scratch can't be probed for whether its disk tells case apart: ${fileSystemFailureCause(probed)}`,
                ),
            };
        }
        const directory = Path.join(scratch, name);
        try {
            copyCommitTree(gitDirectory, candidate, directory, {
                bounds: CandidateCopyBounds,
                foldsCase: probed.foldsCase,
            });
        }
        catch(error) {
            rethrowIfBug(error);
            if(error instanceof GitTreeCopyWriteFailed) {
                return {
                    type: 'NotCopied',
                    thrown: new StewardCommandNotNow(
                        `the candidate ${candidate}'s tree can't be copied in the run's scratch: ${errorMessage(error)}`,
                    ),
                };
            }
            return {
                type: 'NotCopied',
                thrown: new StewardCommandRefuse(
                    `the candidate ${candidate}'s tree can't be copied from ${source}: ${errorMessage(error)}`,
                ),
            };
        }
        // A copied tree's path is said nowhere, as the project's root isn't, so a step that names a path inside it, or a
        // tool that runs there, reads relative to it.
        this.roots = [...rootsOf(directory), ...this.roots];
        this.writer.setRoots(this.roots);
        return { type: 'Copied', directory };
    }

    // The git directory the candidate is copied from: STEWARD_HISTORY's repository's, or the checkout's own when that is
    // unset, or undefined when there is none.
    historyGitDirectory(): string | undefined {
        const root = this.environment.workingDirectory;
        return this.inputs.history === undefined
            ? gitDirectoryOf(root)
            : historyGitDirectory(root, this.inputs.history);
    }

    // The tree a step runs the candidate's code in: the checkout, unless the steward was built from the base and a
    // candidate is named, when it is the work tree, made on the first ask through context and shared by every ask after
    // it, as is the refusal, hold or Failure that ended making it.
    treeUnderTest(context: StewardCommandContext): Promise<TreeUnderTestType> {
        if(this.inputs.builtFrom !== 'Base' || this.inputs.candidate === undefined) {
            return Promise.resolve({ type: 'Made', directory: this.environment.workingDirectory });
        }
        this.workTreeMade ??= this.makeWorkTree(context, this.inputs.candidate);
        return this.workTreeMade;
    }

    /*
     * Makes the work tree: the candidate's tree copied as candidateTree's is, then every directory in it given its
     * owner's write permission while every file stays read-only, then made a git checkout of the candidate
     * (makeWorkTreeCheckout), then its dependencies installed through the project's installUnderTest. Both are handed a
     * context of the step that asked whose underTest tools run in the tree. The copy takes the tree's path out of every
     * text the run writes or says before either runs, so nothing they say names it.
     */
    async makeWorkTree(context: StewardCommandContext, candidate: string): Promise<TreeUnderTestType> {
        const copied = this.copyCandidate(candidate, workTreeName);
        if(copied.type === 'NotCopied') {
            return { type: 'NotMade', thrown: copied.thrown };
        }
        try {
            makeCopiedTreeWritable(copied.directory);
        }
        catch(error) {
            // makeCopiedTreeWritable throws the system's own error for a directory it can't look at, change or list.
            if(isErrorNumberException(error) && typeof error.code === 'string') {
                return {
                    type: 'NotMade',
                    thrown: new StewardCommandNotNow(
                        `the candidate ${candidate}'s tree can't be made writable in the run's scratch: ${errorCauseWithoutPath(error)}`,
                    ),
                };
            }
            throw error;
        }
        const making = new StewardCommandContext(
            context.signal,
            context.step,
            this,
            context.standardOutput,
            copied.directory,
        );
        let failure: Omit<FailureInterface, 'type' | 'step'> | undefined;
        try {
            const notCheckout = await this.makeWorkTreeCheckout(making, candidate, copied.directory);
            if(notCheckout !== undefined) {
                return { type: 'NotMade', thrown: notCheckout };
            }
            const install = this.project.installUnderTest;
            if(install === undefined) {
                return { type: 'Made', directory: copied.directory };
            }
            try {
                failure = await install(making, copied.directory);
            }
            catch(error) {
                // The install is the project's own code, so a bug it throws is recorded as the install's Failure, as
                // any other throw of it is, as a step's own throw is its Failure (contract/Commands.md, When a run
                // judges nothing).
                if(
                    !recordIfBug(error, function(bug) {
                        failure = { message: installThrewMessage(bug) };
                    })
                ) {
                    if(error instanceof StewardCommandRefuse || error instanceof StewardCommandNotNow) {
                        return { type: 'NotMade', thrown: error };
                    }
                    failure = { message: installThrewMessage(error) };
                }
            }
        }
        finally {
            // Whatever git or the install left running writes nothing more under the step's name.
            making.end();
        }
        if(making.heldBack !== undefined) {
            return { type: 'NotMade', thrown: making.heldBack };
        }
        if(failure === undefined && making.failed) {
            failure = { message: "the candidate's dependencies can't be installed, and the install said why above" };
        }
        if(failure !== undefined) {
            return { type: 'NotInstalled', failure };
        }
        return { type: 'Made', directory: copied.directory };
    }

    /*
     * Makes the work tree at directory a git checkout of the candidate, so a step that asks git about its own
     * repository is answered about the candidate: a .git of its own whose `HEAD` names the candidate, whose objects are
     * borrowed through alternates from the history the tree was copied from, with that history's shallow list when it
     * has one, and whose index git itself writes, `git read-tree <candidate>` run as a tool in the tree. Nothing is
     * written into the history. Answers the hold or refusal that ends the run, or undefined once the checkout is made:
     * a box without git, or whose git can't write the index, holds it.
     */
    async makeWorkTreeCheckout(
        making: StewardCommandContext,
        candidate: string,
        directory: string,
    ): Promise<StewardCommandRefuse | StewardCommandNotNow | undefined> {
        const gitDirectory = this.historyGitDirectory();
        if(gitDirectory === undefined) {
            return new StewardCommandRefuse(
                `the history the candidate ${candidate} was copied from can't be found again, so the work tree can't borrow its objects`,
            );
        }
        if(this.environment.tools?.find('git') === undefined) {
            return new StewardCommandNotNow(
                `git isn't on the path, and the work tree is made a git checkout of the candidate ${candidate} with it`,
            );
        }
        const common = commonDirectoryOf(gitDirectory);
        const files = new Map<string, string>([
            ['HEAD', `${candidate}\n`],
            ['config', '[core]\n\trepositoryformatversion = 0\n\tbare = false\n'],
            [
                'objects/info/alternates',
                `${Path.absolute('objects', Path.absolute(common, Process.workingDirectory()))}\n`,
            ],
        ]);
        const shallow = File.readText(Path.join(common, 'shallow'));
        if(shallow.outcome === 'Success') {
            files.set('shallow', shallow.text);
        }
        const dotGit = Path.join(directory, '.git');
        for(const [path, text] of files) {
            const written = File.write(Path.join(dotGit, ...path.split('/')), text, { createDirectories: true });
            if(written.outcome === 'Failure') {
                return new StewardCommandNotNow(
                    `the work tree's git can't be written in the run's scratch: ${fileSystemFailureCause(written)}`,
                );
            }
        }
        const references = Directory.create(Path.join(dotGit, 'refs', 'heads'));
        if(references.outcome === 'Failure') {
            return new StewardCommandNotNow(
                `the work tree's git can't be written in the run's scratch: ${fileSystemFailureCause(references)}`,
            );
        }
        let result;
        try {
            result = await making.runTool({
                name: 'git',
                arguments: ['read-tree', candidate],
                underTest: true,
                unset: gitPlaceVariables,
            });
        }
        catch(error) {
            if(error instanceof StewardCommandRefuse || error instanceof StewardCommandNotNow) {
                return error;
            }
            throw error;
        }
        if(result.failed()) {
            const said = result.lines()?.at(-1);
            return new StewardCommandNotNow(
                `git read-tree exited ${String(result.exitCode)}, so the work tree's index wasn't written${said === undefined ? '' : `: ${said}`}`,
            );
        }
        return undefined;
    }

    // The run's own scratch, made on first use in the temporary directory the environment names, which must lie
    // outside the project's root, since nothing the run judges is written into the checkout.
    runScratch(): string {
        if(this.scratch !== undefined) {
            return this.scratch;
        }
        const temporary = this.environment.temporaryDirectory;
        if(temporary === undefined) {
            throw new StewardCommandRefuse(
                'this steward was handed no temporary directory, so it has no scratch of its own',
            );
        }
        if(liesWithin(temporary, this.environment.workingDirectory)) {
            throw new StewardCommandRefuse(
                "the temporary directory lies inside the project's root, and the run's scratch is kept outside the checkout",
            );
        }
        const made = Directory.createTemporary(Path.join(temporary, 'steward-run-'));
        if(made.outcome === 'Failure') {
            throw new StewardCommandNotNow(`the run's scratch can't be made: ${fileSystemFailureCause(made)}`);
        }
        this.scratch = made.path;
        return this.scratch;
    }

    // Removes the run's scratch as the run ends, a copied tree in it given its write permission back first so it can
    // be removed. What can't be removed is said on standard error, and changes no outcome, since it judged nothing.
    removeScratch(): void {
        if(this.scratch === undefined) {
            return;
        }
        const kept = scratchRemovalFailure(this.scratch);
        if(kept !== undefined) {
            writeText(
                this.environment.standardError,
                `steward ${this.invocation.word}: the run's scratch can't be removed: ${kept}\n`,
            );
        }
        this.scratch = undefined;
    }

    // Keeps the first reason a run ended without judging, and later ones only on standard error.
    because(reason: string): void {
        this.endReason ??= reason;
    }

    // Text a step built, readied for a person's terminal: the project's root taken out, as the report's writer takes
    // it out, and every control character shown rather than obeyed.
    relative(text: string): string {
        return plain(relativeToRoots(text, this.roots));
    }

    // Writes Begin, refuses what can't run, and runs the command, answering its outcome. run writes End.
    async execute(): Promise<OutcomeType> {
        // The machine is read as the run begins, beside reading the inputs and the checkout, and waited for just before
        // the first step, since the report holds it before any step's object. A run refused before any step stops the
        // reads and writes no Machine, and explain, which runs no step, reads none.
        if(this.held !== undefined && this.command !== 'Explain' && this.environment.machine !== undefined) {
            this.machineRead = readMachine(
                this.stopMachineRead.signal,
                this.environment.machine,
                this.project,
                this.environment.clock,
            );
        }
        try {
            return await this.judge();
        }
        finally {
            this.stopMachineRead.abort();
        }
    }

    // Reads the inputs, writes Begin, and answers Refused for the first problem with the run, or explains, or runs the
    // steps. Every problem a run is refused for before any step is known before Begin is written, so Begin names the
    // steps asked only on a run that goes on to run them.
    judge(): Promise<OutcomeType> {
        const read = readInputs(this.environment.variables, this.environment.workingDirectory);
        this.inputs = read.inputs;
        // The commit judged is the runner's candidate when it names one, and otherwise the checkout's own `HEAD`, absent
        // when it can't be read rather than guessed. A candidate set but unreadable is refused below, and the
        // checkout's `HEAD` was never what the runner asked to judge, so Begin names neither.
        const commit = this.environment.variables.has(VariableCandidate)
            ? read.inputs.candidate
            : readHead(this.environment.workingDirectory);
        // The steward was built from the base when the runner says so, and otherwise from the code it judges.
        const builtFrom = read.inputs.builtFrom === 'Base' ? read.inputs.base : commit;
        // Begin names the event the runner set, so a proof's report never reads as a land's. One the inputs couldn't be
        // read for is named nowhere, as the base isn't, since the inputs read in its place are none.
        const event =
            read.problem === undefined && this.environment.variables.has(VariableEvent) ? read.inputs.event : undefined;
        // The FirstParent step exists only on Land or Proof with a base: on any other run there is no merge to hold the
        // candidate to.
        const steps =
            this.held === undefined
                ? []
                : orderedSteps(
                      this.held,
                      (this.inputs.event === 'Land' || this.inputs.event === 'Proof') && this.inputs.base !== undefined,
                  );
        const problems = [
            this.invocation.commandProblem,
            this.invocation.argumentProblem,
            validateProject(this.project),
            read.problem,
            judgeCacheProblem(
                this.inputs.builtFrom,
                this.environment.variables,
                this.environment.executionArguments ?? [],
            ),
            this.builtFromProblem(),
            this.askedProblem(steps),
            this.proofProblem(steps),
        ];
        const accepted = problems.every((problem) => problem === undefined);
        const asked = steps.filter((step) => this.invocation.steps.includes(step.name)).map((step) => step.name);
        this.write({
            type: 'Begin',
            command: this.command,
            project: this.project.name,
            ...(commit !== undefined ? { commit } : {}),
            ...(read.inputs.base !== undefined ? { base: read.inputs.base } : {}),
            ...(builtFrom !== undefined ? { builtFrom } : {}),
            ...(accepted && asked.length > 0 ? { steps: asked } : {}),
            ...(event !== undefined ? { event } : {}),
        });
        if(this.command === 'Explain') {
            problems.push(this.writeDeclaration(accepted));
        }
        for(const problem of problems) {
            if(problem !== undefined) {
                writeText(this.environment.standardError, `steward ${this.invocation.word}: refused: ${problem}\n`);
                this.because(problem);
                return Promise.resolve('Refused');
            }
        }
        if(this.command === 'Explain') {
            return Promise.resolve(this.explain());
        }
        return this.runSteps(steps);
    }

    // Refuses a run of a command with steps for a project whose steward must be built from the base when the runner
    // didn't build it from the base, so a change can't exempt itself by building the steward that judges it. Explain
    // judges nothing and is how a runner learns the project needs a base build, so it is never refused for this.
    builtFromProblem(): string | undefined {
        if(this.command === 'Explain' || this.project.builtFrom !== 'Base' || this.inputs.builtFrom === 'Base') {
            return undefined;
        }
        return `this project's steward must be built from the base, and ${VariableBuiltFrom} isn't Base`;
    }

    // Refuses a --step naming a step this run doesn't hold: the library's own FirstParent holds only on Land or Proof
    // with a base, so naming it on any other run is refused like any other name the verify doesn't hold.
    askedProblem(steps: readonly StepInterface[]): string | undefined {
        for(const name of this.invocation.steps) {
            if(steps.some((step) => step.name === name)) {
                continue;
            }
            if(name === FirstParentStepName) {
                return `--${FlagStep} ${name} names the library's own step, which runs only on Land or Proof with ${VariableBase} set, and this run is not one`;
            }
            return `--${FlagStep} ${encodeJson(name)} names no step ${this.invocation.word} holds`;
        }
        return undefined;
    }

    // Refuses a Proof that would run a step that ships, one of the Publish or Deploy phase, naming the first in the
    // order the steps run: a proof judges a merge that may never land, so it never pushes and never writes the base's
    // history. A step the run won't run refuses nothing: one a verify of named steps didn't ask, or a dry run's Publish.
    proofProblem(steps: readonly StepInterface[]): string | undefined {
        if(this.inputs.event !== 'Proof') {
            return undefined;
        }
        for(const step of steps) {
            if(step.phase !== 'Publish' && step.phase !== 'Deploy') {
                continue;
            }
            if(this.invocation.steps.length > 0 && !this.invocation.steps.includes(step.name)) {
                continue;
            }
            if(this.publishesNothing(step)) {
                continue;
            }
            return `${VariableEvent} is Proof, which never pushes or releases, and ${step.name} is a step of the ${step.phase} phase, which ships`;
        }
        return undefined;
    }

    // Whether step is the Publish of a release's dry run, which is skipped rather than run.
    publishesNothing(step: StepInterface): boolean {
        return this.command === 'Release' && step.phase === 'Publish' && this.invocation.flags.has(FlagDryRun);
    }

    /*
     * Writes explain's Declaration, with the install the project derives when the run was accepted, and answers why the
     * run is refused when the install can't be derived or the declaration can't hold it. A refused run reads nothing it
     * needn't, so its Declaration holds no install. An install the report can't hold is left out rather than cut, since a cut
     * install would name modules other than the project's. The install is derived at the commit explained:
     * STEWARD_CANDIDATE, else STEWARD_BASE, which an Ask of one commit names, else the checkout's `HEAD`; and from
     * STEWARD_HISTORY's repository, or the checkout's own git directory when that is unset.
     */
    writeDeclaration(accepted: boolean): string | undefined {
        let install: InstallInterface | undefined;
        let problem: string | undefined;
        if(accepted && this.project.install !== undefined) {
            const root = this.environment.workingDirectory;
            try {
                install =
                    typeof this.project.install === 'function'
                        ? this.project.install({
                              root,
                              commit: this.inputs.candidate ?? this.inputs.base ?? readHead(root),
                              gitDirectory:
                                  this.inputs.history === undefined
                                      ? gitDirectoryOf(root)
                                      : historyGitDirectory(root, this.inputs.history),
                          })
                        : this.project.install;
            }
            catch(error) {
                // The install is derived by the project's own code, so a bug it throws refuses the run naming it, as
                // any other throw of it does, and explain still ends with its End.
                if(
                    !recordIfBug(error, function(bug) {
                        problem = installNotDerivedMessage(bug);
                    })
                ) {
                    problem = installNotDerivedMessage(error);
                }
            }
        }
        if(install !== undefined) {
            const withInstall = declarationOf(this.project, install);
            try {
                this.writer.write(withInstall);
                this.declared = withInstall;
                return undefined;
            }
            catch(error) {
                rethrowIfBug(error);
                problem = `the declaration can't hold the install: ${errorMessage(error)}`;
            }
        }
        this.declared = declarationOf(this.project);
        this.write(this.declared);
        return problem;
    }

    // Says the project's declaration in plain words, or, given a report, says that report in plain words. Its own
    // report holds the declaration either way, as every Explain report does; it is Refused when the report it was
    // given doesn't read.
    explain(): OutcomeType {
        if(this.invocation.path === '') {
            this.say(
                describeDeclaration(this.project.name, this.declared ?? declarationOf(this.project)).replace(
                    /\n$/u,
                    '',
                ),
            );
            return 'Passed';
        }
        const explained = explainReportAt(this.invocation.path, this.environment.workingDirectory);
        this.say(explained.words.replace(/\n$/u, ''));
        if(!explained.readable) {
            this.because("the report named didn't read as a report");
            return 'Refused';
        }
        return 'Passed';
    }

    // Runs the command's steps, already in phase order, failing fast: once a step fails, refuses, is held or times out,
    // every later step is recorded Skipped, standing alone.
    async runSteps(steps: readonly StepInterface[]): Promise<OutcomeType> {
        if(this.held === undefined) {
            return 'Refused';
        }
        // On a verify of named steps, the steps asked run in phase order, failing fast among themselves, and every other
        // is Skipped, not asked, wherever it falls, since it was never asked whatever the steps before it did.
        const asked = new Set(this.invocation.steps);
        const commandController = new AbortController();
        const deadline = this.held.deadlineMilliseconds;
        const cancelDeadline =
            deadline !== undefined && deadline > 0
                ? this.environment.clock.schedule(function() {
                      commandController.abort(new Error('the deadline passed'));
                  }, deadline)
                : undefined;
        try {
            await this.writeMachine(commandController.signal);

            let outcome: OutcomeType = 'Passed';
            for(const step of steps) {
                if(outcome === 'Passed' && this.crashedOutside) {
                    outcome = 'Failed';
                }
                if(asked.size > 0 && !asked.has(step.name)) {
                    this.skip(step, notAsked, notAsked);
                }
                else if(outcome !== 'Passed') {
                    // A step skipped after one that failed says which, so a person sees why it didn't run. After a
                    // refusal, a hold, or a deadline that passed between steps, nothing failed, and it says nothing.
                    this.skip(
                        step,
                        this.crashedOutside ? 'the steward crashed outside any step' : 'an earlier step ended the run',
                        (outcome === 'Failed' || outcome === 'TimedOut') && this.failedAt !== undefined
                            ? `after the run failed at ${this.failedAt}`
                            : undefined,
                    );
                }
                else if(this.inputs.event === 'Fill' && step.phase === 'Measure') {
                    this.skip(step, 'a fill measures nothing');
                }
                else if(this.publishesNothing(step)) {
                    this.skip(step, 'a dry run publishes nothing');
                }
                else if(commandController.signal.aborted) {
                    const saying = `the deadline of ${durationText(deadline ?? 0)} passed before ${step.name} began`;
                    writeText(this.environment.standardError, `steward ${this.invocation.word}: ${plain(saying)}\n`);
                    this.skip(step, 'the deadline passed');
                    this.because(saying);
                    outcome = 'TimedOut';
                }
                else {
                    outcome = await this.runStep(commandController.signal, step);
                }
            }

            if(outcome === 'Passed' && !this.judged) {
                // A skip judged nothing, whatever skipped it, so a run in which no step of the project's own passed or
                // replayed never reads green, and neither does a command holding no step.
                const saying =
                    this.held.steps.length === 0
                        ? 'the command holds no step, so the run judged nothing'
                        : 'every step was skipped, so the run judged nothing';
                writeText(this.environment.standardError, `steward ${this.invocation.word}: refused: ${saying}\n`);
                this.because(saying);
                outcome = 'Refused';
            }
            if(outcome === 'Passed' && this.generatedChanged.length > 0) {
                // Every step did its job, so each passed; the tree they found was not the one they left, and that is the
                // command's failure, said file by file in the Findings.
                this.say(
                    `${String(this.generatedChanged.length)} generated files changed, and the report's Generated findings name each; commit them`,
                );
                outcome = 'Failed';
            }
            if(this.landing !== undefined && outcome === 'Passed' && this.firstSkipped !== undefined) {
                // A landing is printed only once every step that judges the change passed, and the runner would
                // otherwise land the candidate without the tree its project asked for, so the run fails. A measurement
                // that skipped holds nothing back.
                writeText(
                    this.environment.standardError,
                    `steward ${this.invocation.word}: a step asked for a landing, and ${plain(this.firstSkipped)} was skipped, so nothing can land\n`,
                );
                outcome = 'Failed';
            }
            if(this.landing !== undefined && outcome === 'Passed') {
                try {
                    // The landing names each measurement that skipped, so a runner sees what it lands without.
                    this.writer.write({
                        ...this.landing,
                        ...(this.measureSkipped.length > 0 ? { measureSkipped: this.measureSkipped } : {}),
                    });
                }
                catch(error) {
                    rethrowIfBug(error);
                    writeText(
                        this.environment.standardError,
                        `steward ${this.invocation.word}: the landing can't be recorded: ${errorMessage(error)}\n`,
                    );
                    outcome = 'Failed';
                }
            }
            return outcome;
        }
        finally {
            cancelDeadline?.cancel();
        }
    }

    // Waits for the machine read as the run began and writes it, before any step's object. Each read is bounded on its
    // own, so the wait is at most the slowest read's bound; a command's deadline that passes first ends the wait with
    // no Machine written, and the steps then meet the deadline themselves.
    async writeMachine(signal: AbortSignal): Promise<void> {
        if(this.machineRead === undefined) {
            return;
        }
        const deadlinePassed = new Promise<undefined>(function(resolve) {
            if(signal.aborted) {
                resolve(undefined);
                return;
            }
            signal.addEventListener(
                'abort',
                function() {
                    resolve(undefined);
                },
                { once: true },
            );
        });
        const machine = await Promise.race([this.machineRead, deadlinePassed]);
        if(machine !== undefined && !signal.aborted) {
            this.write(machine);
        }
        else {
            this.stopMachineRead.abort();
        }
    }

    // Runs one step, so a deadline can end the command even when the step doesn't listen for it and a throw becomes a
    // Failed step rather than a crash with no End. It answers what the step leaves the command's outcome as.
    async runStep(signal: AbortSignal, step: StepInterface): Promise<OutcomeType> {
        this.write({ type: 'StepStarted', name: step.name, phase: step.phase });
        const beginInMilliseconds = this.environment.clock.elapsedInMilliseconds();
        const context = new StewardCommandContext(signal, step, this, this.output);
        const settled = (async function(): Promise<StepSettledType> {
            // Where the catch's record puts a bug, declared before the try so the catch opens with recordIfBug.
            let bug: Error | undefined;
            try {
                return { kind: 'Returned', verdict: await step.run(context) };
            }
            catch(thrown) {
                // A bug, the step's own or one in the steward's code it called, settles the step as any throw does, so
                // it is recorded as the step's Failure with what the crash said and the report is never cut off
                // (contract/Commands.md, When a run judges nothing).
                if(
                    recordIfBug(thrown, function(recorded) {
                        bug = recorded;
                    })
                ) {
                    return { kind: 'Threw', thrown: bug };
                }
                return { kind: 'Threw', thrown };
            }
        })();
        const deadlinePassed = Promise.withResolvers<StepSettledType>();
        const stopWaiting = function(): void {
            deadlinePassed.resolve({ kind: 'Deadline' });
        };
        if(signal.aborted) {
            stopWaiting();
        }
        else {
            signal.addEventListener('abort', stopWaiting, { once: true });
        }
        const crashed = new Promise<StepSettledType>((resolve) => {
            this.stepCrashed = function(error: unknown): void {
                resolve({ kind: 'Crashed', error });
            };
        });
        const first = await Promise.race([settled, deadlinePassed.promise, crashed]);
        signal.removeEventListener('abort', stopWaiting);
        this.stepCrashed = undefined;
        // A step that gave up because the deadline aborted its signal timed out, whatever it threw.
        const timedOut = first.kind === 'Deadline' || (first.kind === 'Threw' && signal.aborted);
        // A step cut off by the deadline may still be running; from here it writes nothing more.
        const stepRecordedFailure = context.end();
        const seconds = this.secondsSince(beginInMilliseconds);
        const deadlineText = durationText(this.held?.deadlineMilliseconds ?? 0);

        if(timedOut) {
            this.writeFailure(step, `the command's deadline of ${deadlineText} passed while this step ran`);
            this.endStep(step, 'Failed', seconds, '');
            writeText(
                this.environment.standardError,
                `steward ${this.invocation.word}: the deadline of ${deadlineText} passed during ${plain(step.name)}\n`,
            );
            this.because(`the deadline of ${deadlineText} passed during ${step.name}`);
            return 'TimedOut';
        }
        if(first.kind === 'Crashed') {
            // The crash came from code the step started and left running, a timer or a promise no one awaited, so the step
            // didn't do its whole job, whatever it would have answered.
            this.writeFailure(step, `the step crashed outside its own work: ${errorMessage(first.error)}`);
            return this.failStep(step, seconds);
        }
        // A candidate's tree that couldn't be copied ends the run as the step's own refusal or hold would, even when the
        // step caught what candidateTree threw, since the tree it would have judged was never copied.
        const thrown = first.kind === 'Threw' ? first.thrown : undefined;
        const heldBack =
            thrown instanceof StewardCommandRefuse || thrown instanceof StewardCommandNotNow
                ? thrown
                : context.heldBack;
        if(heldBack instanceof StewardCommandRefuse) {
            // A refusal judged nothing, so the step is Skipped rather than Failed, and the run is Refused.
            this.endStep(step, 'Skipped', seconds, 'refused');
            writeText(
                this.environment.standardError,
                `steward ${this.invocation.word}: refused by ${plain(step.name)}: ${this.relative(heldBack.reason)}\n`,
            );
            this.because(`refused by ${step.name}: ${heldBack.reason}`);
            return 'Refused';
        }
        if(heldBack instanceof StewardCommandNotNow) {
            this.endStep(step, 'Skipped', seconds, 'not now');
            writeText(
                this.environment.standardError,
                `steward ${this.invocation.word}: not now, said ${plain(step.name)}: ${this.relative(heldBack.reason)}\n`,
            );
            this.because(`not now, said ${step.name}: ${heldBack.reason}`);
            return 'NotNow';
        }
        if(stepRecordedFailure) {
            return this.failStep(step, seconds);
        }
        if(first.kind === 'Threw' && first.thrown instanceof StewardCommandStepSkipped) {
            // The step said it doesn't belong to this run: it ends Skipped with its reason, cleaned to one line as the
            // writer cleans it, and the command goes on. A recorded Failure is met first, since a step that said why it
            // failed ends Failed whatever it throws.
            const cleaned = oneLine(first.thrown.reason);
            const reason = cleaned === '' ? skippedWithoutAReason : cleaned;
            this.endStep(step, 'Skipped', seconds, this.relative(reason), reason);
            return 'Passed';
        }
        if(first.kind === 'Returned' && first.verdict === 'Replayed' && this.inputs.replay === 'None') {
            // A run that reads nothing kept has no verdict to replay, so a step that says it replayed one judged nothing
            // this run can trust, and fails closed.
            this.writeFailure(
                step,
                `the step says its verdict was replayed, and ${VariableReplay} is None, so nothing kept may be replayed`,
            );
            return this.failStep(step, seconds);
        }
        if(
            first.kind === 'Returned' &&
            first.verdict !== undefined &&
            first.verdict !== 'Passed' &&
            first.verdict !== 'Replayed'
        ) {
            // A caller the compiler didn't check, such as plain JavaScript, can answer anything; only a verdict passes.
            this.writeFailure(
                step,
                `the step answered ${encodeJson(String(first.verdict))}, which is no verdict: a step answers Passed, Replayed or nothing`,
            );
            return this.failStep(step, seconds);
        }
        if(first.kind === 'Returned') {
            if(first.verdict === 'Replayed') {
                this.endStep(step, 'Replayed', seconds, '');
                return 'Passed';
            }
            this.endStep(step, 'Passed', seconds, '');
            return 'Passed';
        }
        // The writer takes the project's root out of the message, as it does of every text.
        let message = first.kind === 'Threw' ? errorMessage(first.thrown) : '';
        if(message.trim() === '') {
            message = 'the step failed and gave no reason';
        }
        this.writeFailure(step, message);
        return this.failStep(step, seconds);
    }

    // Ends a step that failed, answering what it leaves the command's outcome as. On a verify a measurement that failed
    // is recorded Skipped, its reason the first error its Finding holds, and fails nothing, since performance is
    // awareness and never a gate; any other failed step is Failed, and fails the run.
    failStep(step: StepInterface, seconds: number): OutcomeType {
        if(this.measuresOnVerify(step)) {
            const reason = oneLine(
                `measurement failed: ${this.measurementFailures.get(step.name) ?? 'the step failed and gave no reason'}`,
            );
            this.endStep(step, 'Skipped', seconds, this.relative(reason), reason);
            return 'Passed';
        }
        this.endStep(step, 'Failed', seconds, '');
        return 'Failed';
    }

    // Whether step measures on a verify, where a measurement never holds back the verdict or the landing.
    measuresOnVerify(step: StepInterface): boolean {
        return this.command === 'Verify' && step.phase === 'Measure';
    }

    // The Finding a failure of step is recorded as when step measures on a verify, keeping its first message as the
    // step's reason, and undefined for any other step, whose failure is a Failure.
    measurementFailed(
        step: StepInterface,
        failure: Omit<FailureInterface, 'type' | 'step'>,
    ): FindingInterface | undefined {
        if(!this.measuresOnVerify(step)) {
            return undefined;
        }
        if(!this.measurementFailures.has(step.name)) {
            this.measurementFailures.set(step.name, failure.message);
        }
        writeText(
            this.environment.standardError,
            `steward ${this.invocation.word}: the measurement ${plain(step.name)} failed, which fails nothing: ${this.relative(failure.message)}\n`,
        );
        return {
            type: 'Finding',
            step: step.name,
            rule: 'MeasurementFailed',
            message: failure.message,
            ...(failure.lines !== undefined ? { lines: failure.lines } : {}),
        };
    }

    writeFailure(step: StepInterface, message: string): void {
        const measured = this.measurementFailed(step, { message });
        if(measured !== undefined) {
            this.write(measured);
            return;
        }
        const failure: FailureInterface = { type: 'Failure', step: step.name, message };
        this.write(failure);
        this.tellFailure(failure);
    }

    // Says a Failure on standard error too, since a person's terminal keeps the report back and would otherwise show a
    // failed step with no reason.
    tellFailure(failure: FailureInterface): void {
        writeText(
            this.environment.standardError,
            `steward ${this.invocation.word}: ${plain(failure.step)} failed: ${this.relative(failure.message)}\n`,
        );
        if(failure.rerun !== undefined) {
            writeText(this.environment.standardError, `  rerun it alone: ${this.relative(failure.rerun)}\n`);
        }
    }

    // Writes a step's end and its line on standard output: name, outcome and seconds, then reason when there is one.
    // recordedReason, given only for a Skipped step, is the reason the report itself holds.
    endStep(
        step: StepInterface,
        outcome: 'Passed' | 'Failed' | 'Skipped' | 'Replayed',
        seconds: number,
        reason: string,
        recordedReason?: string,
    ): void {
        if(outcome === 'Failed') {
            this.failedAt ??= step.name;
        }
        if(outcome === 'Skipped' && step.phase === 'Measure') {
            this.measureSkipped.push({ step: step.name, reason: recordedReason ?? reason });
        }
        else if(outcome === 'Skipped') {
            this.firstSkipped ??= step.name;
        }
        // The steward's own FirstParent step judges where the candidate sits, never the project, and on a verify a
        // measurement is awareness and never a gate, so neither counts as judging.
        if(
            (outcome === 'Passed' || outcome === 'Replayed') &&
            step.name !== FirstParentStepName &&
            !this.measuresOnVerify(step)
        ) {
            this.judged = true;
        }
        this.write({
            type: 'StepEnded',
            name: step.name,
            phase: step.phase,
            outcome,
            seconds,
            ...(recordedReason !== undefined ? { reason: recordedReason } : {}),
        });
        const line = `${plain(step.name)} ${outcome} ${seconds.toFixed(1)}s`;
        this.say(reason === '' ? line : `${line}, ${reason}`);
    }

    // Records a step that didn't run, standing alone with no StepStarted, so the report shows what wasn't judged.
    // recordedReason is the reason the report holds, when the contract names one.
    skip(step: StepInterface, reason: string, recordedReason?: string): void {
        this.endStep(step, 'Skipped', 0, reason, recordedReason);
    }

    // Prints one line for a person on standard output, starting on a fresh line.
    say(text: string): void {
        writeText(this.output.lineStart, `${text}\n`);
    }

    // Writes an object the skeleton itself builds, keeping the first that fails.
    write(object: StewardReportObjectType): void {
        try {
            this.writer.write(object);
        }
        catch(error) {
            rethrowIfBug(error);
            this.noteReportFailure(error);
        }
    }

    noteReportFailure(error: unknown): void {
        if(this.reportFailure === undefined) {
            this.reportFailure = error;
            writeText(
                this.environment.standardError,
                `steward ${this.invocation.word}: the report can't be written whole: ${errorMessage(error)}\n`,
            );
        }
    }

    // The time since a moment read on the clock's elapsed time, in seconds, which the machine setting its clock doesn't
    // change. It is held at zero or above all the same, since a report refuses negative seconds.
    secondsSince(momentInMilliseconds: number): number {
        return Math.max(0, (this.environment.clock.elapsedInMilliseconds() - momentInMilliseconds) / 1000);
    }
}

// Runs the command its arguments name, writes its report, and answers the exit code: 0 Passed, 1 Failed, 2 Refused, 75
// NotNow, 124 TimedOut. It reads nothing of the process but what environment holds.
export async function stewardCommandRun(
    project: ProjectInterface,
    argumentsGiven: readonly string[],
    environmentGiven: StewardEnvironmentInterface,
): Promise<number> {
    const output = new LineGuard(environmentGiven.standardOutput, environmentGiven.standardError);
    // Everything the run writes to standard error, its own words and the programs its steps run, goes through the
    // guard, so a frame on standard output starts a fresh line in a log that joins the two.
    const environment: StewardEnvironmentInterface = { ...environmentGiven, standardError: output.standardError };
    const parsed = parseStewardCommandArguments(project, argumentsGiven);
    const refuse = function(problem: string): number {
        writeText(environment.standardError, `steward: refused: ${problem}\n`);
        return exitCodeOf('Refused');
    };

    // Help beside a command the project doesn't hold, or an argument it doesn't know, isn't help: the run is refused,
    // and where a command is named its report says so below.
    if(parsed.help && parsed.commandProblem === undefined && parsed.argumentProblem === undefined) {
        writeHelp(output.lineStart, project, parsed);
        return exitCodeOf('Passed');
    }
    // With no command there is no Begin to write, so the refusal is said on standard error alone.
    if(parsed.command === undefined) {
        return refuse(parsed.commandProblem ?? 'no command was given');
    }
    if(environment.workingDirectory === '' || !Path.isAbsolute(environment.workingDirectory)) {
        return refuse("the working directory couldn't be read, and it is the project's root");
    }
    const opened = openReport(parsed.reportDestination, environment, output);
    if(opened.problem !== undefined) {
        return refuse(opened.problem);
    }
    const roots = rootsOf(environment.workingDirectory);
    // The writer is the one place every text a report holds passes through, whichever code built it, so the project's
    // root comes out there: a step's own Failure as surely as an error the skeleton words.
    opened.writer.setRoots(roots);

    const commandRun = new CommandRun(project, environment, output, opened.writer, parsed, parsed.command, roots);
    // A crash no step's promise holds fails the step it happens in, or, outside any step, the run, which still ends with
    // its End rather than a report cut off.
    const stopListening = environment.crashes?.listen(function(error) {
        commandRun.crashed(error);
    });
    let outcome: OutcomeType;
    try {
        outcome = await commandRun.execute();
        if(outcome === 'Passed' && commandRun.crashedOutside) {
            outcome = 'Failed';
        }
    }
    finally {
        stopListening?.();
        // The candidate's tree is removed as the run ends, with the rest of the run's scratch.
        commandRun.removeScratch();
    }
    if(outcome === 'Passed' && commandRun.reportFailure !== undefined) {
        outcome = 'Failed';
    }
    commandRun.say(
        `${parsed.word} ${outcome} in ${commandRun.secondsSince(commandRun.startInMilliseconds).toFixed(1)}s`,
    );
    const judgedNothing = outcome === 'Refused' || outcome === 'NotNow' || outcome === 'TimedOut';
    commandRun.write({
        type: 'End',
        outcome,
        seconds: commandRun.secondsSince(commandRun.startInMilliseconds),
        // Every such outcome sets a reason, and a report still says something if one doesn't.
        ...(judgedNothing
            ? { reason: commandRun.endReason ?? 'the run ended without judging, and no reason was kept' }
            : {}),
    });
    try {
        opened.writer.close();
    }
    catch(error) {
        rethrowIfBug(error);
        commandRun.noteReportFailure(error);
    }
    if(outcome === 'Passed' && commandRun.reportFailure !== undefined) {
        outcome = 'Failed';
    }
    return exitCodeOf(outcome);
}
