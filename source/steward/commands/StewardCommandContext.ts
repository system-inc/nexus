// What a step is handed: its signal, the runner's inputs, its command's flags, the project's root and the output
// streams, and a method for each report object a step may add, each written under the step's own name.

// Dependencies - Nexus
import { bytesAreEqual, bytesToHex, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { sha256 } from '@nexus/source/encoding/hashing/BitcoinHashes';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { errorCauseWithoutPath } from '@nexus/source/errors/ErrorNumberException';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { fileSystemFailureCause } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { Json } from '@nexus/source/serialization/Json';
import type { InvocationInterface } from '@nexus/source/steward/commands/StewardCommandArguments';
import type { InputsInterface } from '@nexus/source/steward/commands/StewardCommandInputs';
import { VariableArtifacts, VariableReplay } from '@nexus/source/steward/commands/StewardCommandInputs';
import { StewardCommandNotNow } from '@nexus/source/steward/commands/StewardCommandNotNow';
import { writeText } from '@nexus/source/steward/commands/StewardCommandOutput';
import type {
    ProjectInterface,
    StepInterface,
    StewardEnvironmentInterface,
} from '@nexus/source/steward/commands/StewardCommandProject';
import { StewardCommandRefuse } from '@nexus/source/steward/commands/StewardCommandRefuse';
import { StewardCommandRootLines } from '@nexus/source/steward/commands/StewardCommandRootLines';
import { StewardCommandStepEnded } from '@nexus/source/steward/commands/StewardCommandStepEnded';
import { StewardCommandStepFailed } from '@nexus/source/steward/commands/StewardCommandStepFailed';
import { StewardCommandStepSkipped } from '@nexus/source/steward/commands/StewardCommandStepSkipped';
import { StewardCommandToolStopped } from '@nexus/source/steward/commands/StewardCommandToolStopped';
import type { ToolInterface } from '@nexus/source/steward/commands/StewardCommandTools';
import {
    awaitOutput,
    DefaultHeldOutputBoundMilliseconds,
    toolDirectory,
    ToolOutputKept,
    ToolResult,
    toolVariables,
} from '@nexus/source/steward/commands/StewardCommandTools';
import type {
    ArtifactInterface,
    CommandType as ReportCommand,
    FailureInterface,
    FindingInterface,
    LandingInterface,
    MetricInterface,
    StewardDeclaredEventInterface,
    StewardReportEventInterface,
    StewardReportObjectType,
    UnitEndedInterface,
} from '@nexus/source/steward/report/StewardReportObjects';
import type { StewardReportWriter } from '@nexus/source/steward/report/StewardReportWriter';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';
import { TailBuffer } from '@nexus/source/streams/TailBuffer';
import { GuardedSynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/GuardedSynchronousByteWriter';
import { isFileName, isLowercaseHex, isRelativePath } from '@nexus/source/validation/StringForm';
import { readHead } from '@nexus/source/version-control/GitDirectory';

// How the run's tree under test was made, on the first ask: its directory, the refusal or hold every later ask throws
// again, or the Failure the install answered, which every step that asks records.
export type TreeUnderTestType =
    | { readonly type: 'Made'; readonly directory: string }
    | { readonly type: 'NotMade'; readonly thrown: StewardCommandRefuse | StewardCommandNotNow }
    | { readonly type: 'NotInstalled'; readonly failure: Omit<FailureInterface, 'type' | 'step'> };

// What a step's StewardCommandContext reads and changes of the run it belongs to.
export interface RunStateInterface {
    readonly project: ProjectInterface;
    readonly environment: StewardEnvironmentInterface;
    readonly invocation: InvocationInterface;
    readonly command: ReportCommand;
    readonly inputs: InputsInterface;
    // The project's root as the machine spells it, and each copied tree's once it is copied, the candidate's read-only
    // copy and the work tree, taken out of every text the run writes or says.
    readonly roots: readonly string[];
    readonly writer: StewardReportWriter;
    // The tree a step asked to land, held until every step has passed.
    landing: LandingInterface | undefined;
    // Every generated file a step changed or removed.
    readonly generatedChanged: string[];
    // The name of every artifact a step kept with its bytes, each one file, so a name is kept once a run.
    readonly artifactsKept: Set<string>;
    // Says a Failure on standard error too, since a person's terminal keeps the report back.
    readonly tellFailure: (failure: FailureInterface) => void;
    // The Finding a failure of step is recorded as when it is a measurement that failed on a verify, which never fails
    // the run, and undefined for any other failure, which is recorded as a Failure.
    readonly measurementFailed: (
        step: StepInterface,
        failure: Omit<FailureInterface, 'type' | 'step'>,
    ) => FindingInterface | undefined;
    // The seconds since a moment read on the run's clock's elapsed time.
    readonly secondsSince: (momentInMilliseconds: number) => number;
    // The directory holding the tree the run judges: the checkout when STEWARD_CANDIDATE is unset, and otherwise the
    // candidate's tree, copied on the run's first ask and shared by every ask after it. A tree that can't be copied throws
    // StewardCommandRefuse or StewardCommandNotNow, the same one on every ask.
    readonly candidateTree: () => string;
    // The tree whose code a step runs as the thing under test: the checkout, unless the steward was built from the base
    // and STEWARD_CANDIDATE is set, when it is the run's work tree, made and installed once, on the first ask, through
    // context, and shared by every ask after it, those made while it is still being made among them.
    readonly treeUnderTest: (context: StewardCommandContext) => Promise<TreeUnderTestType>;
}

// Whether name, a path relative to tree's root with forward slashes, is still there as a file, directory or link, the
// link itself and not where it points, so a link reaching out of the tree is judged by its own name. A name that is no
// relative path is never in the tree.
function pathStillExists(tree: string, name: string): boolean {
    if(!isRelativePath(name)) {
        return false;
    }
    const status = File.status(Path.join(tree, ...name.split('/')), { followSymbolicLinks: false });
    return status.outcome === 'Success';
}

// Holds an event to the project's declaration, in the order a reader handed it checks, throwing at the first that
// fails.
export function checkEventDeclared(
    declared: readonly StewardDeclaredEventInterface[],
    event: Omit<StewardReportEventInterface, 'type'>,
): void {
    const match = declared.find((candidate) => candidate.name === event.name);
    if(match === undefined) {
        throw new Error(`steward: the event ${Json.encode(event.name)} isn't one the project declares`);
    }
    for(const field of event.fields) {
        const listed = match.fields.find((candidate) => candidate.name === field.name);
        if(listed === undefined) {
            throw new Error(
                `steward: the event ${event.name} has a field ${Json.encode(field.name)} its declaration doesn't list`,
            );
        }
        const given =
            typeof field.value === 'string' ? 'String' : typeof field.value === 'number' ? 'Number' : 'Boolean';
        if(given !== listed.type) {
            throw new Error(`steward: the event ${event.name}'s field ${field.name} is declared ${listed.type}`);
        }
    }
    for(const declaredField of match.fields) {
        if(!event.fields.some((field) => field.name === declaredField.name)) {
            throw new Error(`steward: the event ${event.name} lacks its declared field ${declaredField.name}`);
        }
    }
}

export class StewardCommandContext {
    // Aborted when the command's deadline passes. A step hands it to whatever it waits on.
    readonly signal: AbortSignal;
    // The STEWARD_ variables, already read by their grammar.
    readonly inputs: InputsInterface;
    // The project's root, an absolute path. Text a step puts in the report names paths relative to it, never this
    // path.
    readonly workingDirectory: string;
    // For a person reading the log, and for what the step's tools say.
    readonly standardOutput: SynchronousByteWriterInterface;
    readonly standardError: SynchronousByteWriterInterface;
    readonly step: StepInterface;
    readonly run: RunStateInterface;
    ended = false;
    failed = false;
    // The refusal or hold candidateTree threw, which ends the run that way whatever the step does with it.
    heldBack: StewardCommandRefuse | StewardCommandNotNow | undefined = undefined;
    // The work tree this context installs into, set only on the context the run hands the project's installUnderTest,
    // whose treeUnderTest and underTest tools answer it rather than wait on the install they are part of.
    readonly installing: string | undefined;
    // Whether this step has recorded the install's Failure, which it records once however often it asks.
    installFailureRecorded = false;

    constructor(
        signal: AbortSignal,
        step: StepInterface,
        run: RunStateInterface,
        standardOutput: SynchronousByteWriterInterface,
        installing?: string,
    ) {
        this.signal = signal;
        this.inputs = run.inputs;
        this.workingDirectory = run.environment.workingDirectory;
        this.standardOutput = standardOutput;
        this.standardError = run.environment.standardError;
        this.step = step;
        this.run = run;
        this.installing = installing;
    }

    // The value of one of the command's flags: its value when it takes one, empty for a switch, and undefined when it
    // wasn't given.
    flag(name: string): string | undefined {
        return this.run.invocation.flags.get(name);
    }

    // Reads one of the variables the project declares in its inputs. Reading a variable the project doesn't declare
    // throws, which fails the step: a declaration that leaves out what the steward reads would mislead whoever trusts
    // it. The STEWARD_ variables are read already, in inputs.
    variable(name: string): string | undefined {
        if(!(this.run.project.inputs ?? []).includes(name)) {
            throw new Error(`the step reads the variable ${name}, which the project doesn't declare in its inputs`);
        }
        return this.run.environment.variables.get(name);
    }

    // The commit the run judges: STEWARD_CANDIDATE, or the checkout's `HEAD`, read from git's own files, when that is
    // unset, and undefined only when `HEAD` can't be read. With no STEWARD_CANDIDATE the tree to judge is the checkout
    // itself, which may hold edits `HEAD` doesn't.
    candidate(): string | undefined {
        return this.inputs.candidate ?? readHead(this.workingDirectory);
    }

    /*
     * The directory holding the tree the run judges. With STEWARD_CANDIDATE unset it is the checkout itself, the
     * project's root. With it set, it is the candidate's tree, copied on the run's first ask from git's own objects in
     * STEWARD_HISTORY's repository, or the checkout's when that is unset, with no git program and no network, into the
     * run's scratch outside the checkout, and every step that asks after it is handed the same tree. Nothing in it is
     * writable, an executable still runs, links are copied as links, and each submodule is copied at its gitlink from
     * objects the history already holds. The run removes it as it ends.
     *
     * A tree that can't be copied throws StewardCommandRefuse (exit 2), naming why: a candidate the history doesn't hold,
     * a path that would reach out of the tree, case twins on a disk that folds case, a bound passed, a gitlink whose
     * commit isn't there. One the machine can't write, or a candidate STEWARD_HISTORY's repository is behind on, throws
     * StewardCommandNotNow (75). Either ends the run as a step's
     * own does, even when the step catches it, since the tree it would have judged was never copied.
     */
    candidateTree(): string {
        if(this.ended) {
            throw new StewardCommandStepEnded();
        }
        try {
            return this.run.candidateTree();
        }
        catch(error) {
            if(error instanceof StewardCommandRefuse || error instanceof StewardCommandNotNow) {
                this.heldBack ??= error;
            }
            throw error;
        }
    }

    /*
     * The directory of the tree whose code a step runs as the thing under test, for a step that reads files there; a
     * tool that runs that code asks runTool for it with underTest. Built from the base, with STEWARD_CANDIDATE naming the
     * candidate, it is the run's work tree, since the checkout then holds the base's tree and running the code there
     * would judge the base. On any other run it is the checkout, and nothing is copied or installed.
     *
     * The work tree is made once per run, on the first ask, and every ask after it shares it, one made while the first
     * is still being made waiting for it. It is the candidate's tree copied from git's own objects into the run's
     * scratch, as candidateTree copies it, then made writable directory by directory: every file stays read-only, so a
     * step can't change by writing what a later step judges, while a step can add what it makes, such as a build's
     * output or a cache. The project's installUnderTest then installs the tree's dependencies into it. The run removes it
     * as it ends, and its path is taken out of every text the run writes or says, as the project's root is.
     *
     * A tree that can't be copied, or written, throws as candidateTree does and ends the run that way. An install the
     * box can't do, such as a dependency its store lacks, throws StewardCommandNotNow and ends the run so. An install
     * that failed records its Failure in the step, once, and throws StewardCommandStepFailed, and every later ask is
     * answered the same way.
     */
    async treeUnderTest(): Promise<string> {
        if(this.ended) {
            throw new StewardCommandStepEnded();
        }
        if(this.installing !== undefined) {
            return this.installing;
        }
        const made = await this.run.treeUnderTest(this);
        switch(made.type) {
            case 'Made':
                return made.directory;
            case 'NotMade':
                this.heldBack ??= made.thrown;
                throw made.thrown;
            case 'NotInstalled':
                if(!this.installFailureRecorded) {
                    this.installFailureRecorded = true;
                    this.failure(made.failure);
                }
                throw new StewardCommandStepFailed();
        }
    }

    /*
     * The set of things a step judges, its modules, packages or test files, read by read from a tree's own
     * configuration (contract/Commands.md, Inputs, wall 4). Built from the base with a candidate, the set is the base's
     * together with what the candidate adds: read from the checkout, the base's tree, and from the candidate's, it is
     * every name the base's set holds that still exists in the candidate's tree, in the base's order, then every name
     * the candidate's set holds that the base's doesn't, in the candidate's order, none twice. A candidate that drops a
     * name from its configuration while keeping what it names is still judged on it, so a change can't excuse itself
     * from a test by delisting it. Otherwise the set is read once from the tree the run judges and answered as read.
     *
     * stillExists says whether a name the base's set holds is still in the candidate's tree. Absent, a name is a path
     * relative to the tree's root, with forward slashes, that is still there as a file, directory or link, the link
     * itself and not where it points; a name that is no relative path is never there. A tree that can't be copied
     * throws as candidateTree does.
     */
    judgedSet(
        read: (tree: string) => readonly string[],
        stillExists: (tree: string, name: string) => boolean = pathStillExists,
    ): string[] {
        const candidateTree = this.candidateTree();
        if(this.inputs.builtFrom !== 'Base' || this.inputs.candidate === undefined) {
            return [...read(candidateTree)];
        }
        const baseNames = read(this.workingDirectory);
        const candidateNames = read(candidateTree);
        const judged = new Set<string>();
        for(const name of baseNames) {
            if(stillExists(candidateTree, name)) {
                judged.add(name);
            }
        }
        const named = new Set(baseNames);
        for(const name of candidateNames) {
            if(!named.has(name)) {
                judged.add(name);
            }
        }
        return [...judged];
    }

    // Writes one object while the step is open.
    private write(object: StewardReportObjectType): void {
        if(this.ended) {
            throw new StewardCommandStepEnded();
        }
        this.run.writer.write(object);
    }

    // Closes the StewardCommandContext to writing once its step is over, answering whether the step recorded a Failure.
    end(): boolean {
        this.ended = true;
        return this.failed;
    }

    // Records one unit of the step's work finished: a test file, a target's build. A Replayed unit is refused when
    // STEWARD_REPLAY is None, since that run reads nothing kept and every unit runs.
    unit(unit: Omit<UnitEndedInterface, 'type' | 'step'>): void {
        if(unit.outcome === 'Replayed' && this.inputs.replay === 'None') {
            throw new Error(
                `steward: the unit ${Json.encode(unit.name)} says it was replayed, and ${VariableReplay} is None, so every unit runs`,
            );
        }
        this.write({ ...unit, type: 'UnitEnded', step: this.step.name });
    }

    // Records a number the step counted, such as the tests it ran.
    count(name: string, value: number): void {
        this.write({ type: 'Count', name, value, step: this.step.name });
    }

    // Records something a check reported about the project's own files.
    finding(finding: Omit<FindingInterface, 'type' | 'step'>): void {
        this.write({ ...finding, type: 'Finding', step: this.step.name });
    }

    // Records why the step failed, and answers StewardCommandStepFailed for the step to throw. It is the way to fail a
    // step: a helper that fails through it hands its caller an error, so the caller stops there instead of going on to
    // publish or land what the failed check was guarding. Once the step has ended it throws StewardCommandStepEnded.
    fail(failure: Omit<FailureInterface, 'type' | 'step'>): StewardCommandStepFailed {
        this.failure(failure);
        return new StewardCommandStepFailed();
    }

    // Answers StepSkipped for the step to throw, ending it Skipped with reason, in words for people, saying why the step
    // doesn't belong to this run, and the run goes on to the next step. The reason is recorded as one line, each run of
    // control, format or line-breaking characters a single space, and a reason that says nothing that way is recorded
    // as the step giving none. Once the step has ended it throws StewardCommandStepEnded.
    skip(reason: string): StewardCommandStepSkipped {
        if(this.ended) {
            throw new StewardCommandStepEnded();
        }
        return new StewardCommandStepSkipped(reason);
    }

    // Records why the step failed and returns, so a step that names each of several failures, such as every failing
    // test, records them all before it ends. A step that records a Failure ends Failed even when it returns, since a
    // report that says why a step failed is never read as a pass. A step that fails once, or a helper that fails for
    // its caller, uses fail instead, whose answer stops the caller.
    failure(failure: Omit<FailureInterface, 'type' | 'step'>): void {
        const written: FailureInterface = { ...failure, type: 'Failure', step: this.step.name };
        // The step fails even when the writer refuses the Failure, so a step that catches the refusal still can't pass.
        if(!this.ended) {
            this.failed = true;
        }
        // On a verify a measurement that failed is reported and fails nothing, so it is a Finding and not a Failure.
        const measured = this.run.measurementFailed(this.step, failure);
        if(measured !== undefined) {
            this.write(measured);
            return;
        }
        this.write(written);
        this.run.tellFailure(written);
    }

    // Records one measurement. It must be a metric the project declares, with the same unit and the same direction,
    // so a number compared by name across runs always means the same thing.
    metric(metric: Omit<MetricInterface, 'type'>): void {
        const declared = (this.run.project.metrics ?? []).find((candidate) => candidate.name === metric.name);
        if(declared === undefined) {
            throw new Error(`steward: the metric ${Json.encode(metric.name)} isn't one the project declares`);
        }
        if(declared.unit !== metric.unit || declared.better !== metric.better) {
            throw new Error(
                `steward: the metric ${Json.encode(metric.name)} is declared in ${declared.unit}, ${
                    declared.better
                } is better, and was given in ${metric.unit}, ${metric.better} is better`,
            );
        }
        this.write({ ...metric, type: 'Metric' });
    }

    // Records an event of the project's own. It must match an event the project declares: its name, every field listed
    // with the type declared, and no declared field missing, as a runner holding the declaration would require.
    event(event: Omit<StewardReportEventInterface, 'type'>): void {
        checkEventDeclared(this.run.project.events ?? [], event);
        this.write({ ...event, type: 'Event' });
    }

    // Records something the command produced to keep or publish, with its sha256 as handed, and writes no file: for an
    // Artifact naming what was published elsewhere. What a step has the bytes of it keeps through keepArtifact.
    artifact(artifact: Omit<ArtifactInterface, 'type' | 'step'>): void {
        this.write({ ...artifact, type: 'Artifact', step: this.step.name });
    }

    /*
     * Keeps something release made, with its bytes, handed as they are or as the path of a file holding them, read
     * from the project's root when relative. Its Artifact's sha256 and byte count are read from those bytes, never
     * handed. With STEWARD_ARTIFACTS set the bytes are written there under name too (contract/Commands.md, Inputs): the
     * file is written whole first, beside its name and renamed into place, and the Artifact is recorded only once it is
     * there, and an Artifact the report refuses takes its file away again, so the directory holds no file without its
     * Artifact and the report no kept Artifact without its file. With it unset only the Artifact is recorded.
     *
     * name is one file name, no slash, not `.` or `..`, and a name already kept this run is refused, naming it, since
     * it names one file. where is the public address the bytes were published to, when they were. An Artifact that
     * names what was published elsewhere, with no bytes in hand, is recorded through artifact instead, and writes no
     * file.
     */
    keepArtifact(name: string, content: Uint8Array | { readonly path: string }, where?: string): void {
        if(this.ended) {
            throw new StewardCommandStepEnded();
        }
        if(this.run.command !== 'Release') {
            throw new Error('steward: only release keeps an artifact with its bytes');
        }
        if(!isFileName(name)) {
            throw new Error(
                `steward: an artifact's name is one file name, with no slash and not . or .., and was given ${Json.encode(name)}`,
            );
        }
        if(this.run.artifactsKept.has(name)) {
            throw new Error(`steward: the artifact ${name} was kept already in this run, and a name is one file`);
        }
        const bytes = content instanceof Uint8Array ? content : this.readArtifact(name, content.path);
        const artifact = {
            name,
            bytes: bytes.length,
            sha256: bytesToHex(sha256(bytes)),
            ...(where !== undefined ? { where } : {}),
        };
        if(this.inputs.artifacts === undefined) {
            this.artifact(artifact);
            this.run.artifactsKept.add(name);
            return;
        }
        const path = Path.join(Path.absolute(this.inputs.artifacts, this.workingDirectory), name);
        // Atomic, so a runner reading the directory never meets half a file, and only if missing, so a file the
        // directory already held is never taken for this run's.
        const written = File.write(path, bytes, { atomic: true, onlyIfMissing: true });
        if(written.outcome === 'Failure') {
            throw new Error(
                `steward: the artifact ${name} can't be written in ${VariableArtifacts}: ${fileSystemFailureCause(written)}`,
            );
        }
        try {
            this.artifact(artifact);
        }
        catch(error) {
            rethrowIfBug(error);
            const removed = File.remove(path);
            if(removed.outcome === 'Failure') {
                throw new Error(
                    `steward: the artifact ${name} was refused by the report, and its file in ${VariableArtifacts} can't be removed: ${fileSystemFailureCause(removed)}`,
                    { cause: error },
                );
            }
            throw error;
        }
        this.run.artifactsKept.add(name);
    }

    // The bytes of the file at path, read from the project's root when relative, for the artifact name.
    private readArtifact(name: string, path: string): Uint8Array {
        const read = File.readBytes(Path.absolute(path, this.workingDirectory));
        if(read.outcome === 'Failure') {
            throw new Error(`steward: the artifact ${name}'s file can't be read: ${fileSystemFailureCause(read)}`);
        }
        return read.bytes;
    }

    // Records what the next run compares against, handed back to it in STEWARD_BASELINE, as JSON text. A report holds
    // one Baseline.
    baseline(json: string): void {
        this.write({ type: 'Baseline', value: json });
    }

    // Asks the runner to land tree in place of the candidate, with message, when the project changes what lands. Only
    // a verify run of a Land event that runs every step lands, and only once every step passed, so the landing is held
    // and written after the last step; any other run throws.
    landing(tree: string, message: string): void {
        if(this.ended) {
            throw new StewardCommandStepEnded();
        }
        if(this.run.command !== 'Verify') {
            throw new Error('steward: only verify lands a change');
        }
        if(this.run.inputs.event !== 'Land') {
            throw new Error(
                `steward: only a Land event lands a change, and this run's event is ${this.run.inputs.event}`,
            );
        }
        if(this.run.invocation.steps.length > 0) {
            // A landing speaks for the whole change, and a verify of named steps has judged only some of it.
            throw new Error('steward: a verify of named steps lands nothing, since it judged only part of the change');
        }
        if(!isLowercaseHex(tree, 40)) {
            throw new Error(`steward: a landing's tree is 40 lowercase hex digits, and was given ${Json.encode(tree)}`);
        }
        if(this.run.landing !== undefined) {
            throw new Error('steward: a run lands one tree, and a landing was given already');
        }
        this.run.landing = { type: 'Landing', tree, message };
    }

    // Writes one generated file, path relative to the project's root with forward slashes, when its bytes differ from
    // what is there, and records a Finding with rule Generated for it. Any file that changed fails generate once every
    // step has run, so a runner on a clean checkout fails on drift while a person running it by hand gets the whole
    // tree fixed in one run.
    generated(path: string, content: string | Uint8Array): void {
        if(this.ended) {
            throw new StewardCommandStepEnded();
        }
        if(this.run.command !== 'Generate') {
            throw new Error('steward: only generate writes generated files');
        }
        this.checkGeneratedPath(path);
        const full = Path.join(this.workingDirectory, ...path.split('/'));
        const bytes = typeof content === 'string' ? utf8ToBytes(content) : content;
        // A file not there is written new, and one gone between the read and the look at its mode takes the default.
        let mode = 0o644;
        const existing = File.readBytes(full);
        if(existing.outcome === 'Success') {
            if(bytesAreEqual(existing.bytes, bytes)) {
                return;
            }
            const status = File.status(full);
            if(status.outcome === 'Success') {
                mode = status.permissions & 0o777;
            }
            else if(status.code !== 'ENOENT') {
                throw new Error(`steward: reading ${path}: ${fileSystemFailureCause(status)}`);
            }
        }
        else if(existing.code !== 'ENOENT') {
            throw new Error(`steward: reading ${path}: ${fileSystemFailureCause(existing)}`);
        }
        const directory = Directory.create(Path.directory(full));
        if(directory.outcome === 'Failure') {
            throw new Error(`steward: making the directory for ${path}: ${fileSystemFailureCause(directory)}`);
        }
        // The mode is set after the write too, since a write over a file already there keeps the mode it had.
        const written = File.write(full, bytes, { permissions: mode });
        const permitted = written.outcome === 'Success' ? File.setPermissions(full, mode) : written;
        if(permitted.outcome === 'Failure') {
            throw new Error(`steward: writing ${path}: ${fileSystemFailureCause(permitted)}`);
        }
        this.run.generatedChanged.push(path);
        this.write({
            type: 'Finding',
            step: this.step.name,
            file: path,
            rule: 'Generated',
            message: 'generated again, and its bytes changed: commit it',
        });
    }

    /*
     * Removes a generated file the generators no longer make, path relative to the project's root with forward
     * slashes, when it is there, and records a Finding with rule Generated for it, as generated does for a file whose
     * bytes changed. A directory the removal leaves empty is removed too, up to the project's root, so a generated
     * directory that no longer holds anything doesn't stay behind as one. A path that names nothing changes nothing,
     * and one that names a directory is refused: generate removes files one at a time, by name.
     */
    removeGenerated(path: string): void {
        if(this.ended) {
            throw new StewardCommandStepEnded();
        }
        if(this.run.command !== 'Generate') {
            throw new Error('steward: only generate removes generated files');
        }
        this.checkGeneratedPath(path);
        const full = Path.join(this.workingDirectory, ...path.split('/'));
        const status = File.status(full, { followSymbolicLinks: false });
        if(status.outcome === 'Failure') {
            if(status.code === 'ENOENT') {
                return;
            }
            throw new Error(`steward: reading ${path}: ${fileSystemFailureCause(status)}`);
        }
        if(status.type === 'Directory') {
            throw new Error(`steward: ${path} is a directory, and generate removes files one at a time, by name`);
        }
        const removed = File.remove(full);
        if(removed.outcome === 'Failure') {
            throw new Error(`steward: removing ${path}: ${fileSystemFailureCause(removed)}`);
        }
        // A directory is removed only when it is empty, so the walk up stops at the first that still holds something,
        // or that can't be removed, and never reaches past the project's root.
        for(
            let directory = Path.directory(full);
            directory !== this.workingDirectory && directory.startsWith(this.workingDirectory + Path.separator);
            directory = Path.directory(directory)
        ) {
            const emptied = Directory.remove(directory, { onlyIfEmpty: true });
            if(emptied.outcome === 'Failure' || !emptied.removed) {
                break;
            }
        }
        this.run.generatedChanged.push(path);
        this.write({
            type: 'Finding',
            step: this.step.name,
            file: path,
            rule: 'Generated',
            message: 'no generator makes it any more, so it was removed: commit its removal',
        });
    }

    private checkGeneratedPath(path: string): void {
        if(!isRelativePath(path)) {
            throw new Error(
                `steward: a generated file's path is relative to the project's root, with no empty, . or .. segment, and was given ${Json.encode(path)}`,
            );
        }
    }

    /*
     * Runs an outside program in a directory under the project's root, or under the tree under test for a tool marked
     * underTest, and answers how it ended and what it said. What it says is passed on to the step's standard error as
     * it comes, line by line with the project's root and the work tree's taken out, so a person reading the log sees
     * why, and its end is kept in the result for a Failure's lines. The program is stopped when the command's deadline
     * passes.
     *
     * A program that isn't on the path throws StewardCommandRefuse, naming it, since nothing was judged; so does a run
     * whose Environment was handed no ToolRunner. A program that ran and exited with another code than 0 is no error:
     * the result says it failed, and the step words why. Only a program that couldn't be started, a stop or a deadline
     * throws, and a tool marked underTest whose tree can't be made, which throws as treeUnderTest does and isn't run.
     *
     * Once the program exits, runTool waits for its output to end for at most the tool's held output bound, since a
     * program it left running may hold that output open without end. Past the bound it stops reading, keeps what was
     * said, and the result's heldOutput says so. It never signals what the program left running.
     */
    async runTool(tool: ToolInterface): Promise<ToolResult> {
        if(this.run.environment.tools === undefined) {
            throw new StewardCommandRefuse(
                `this steward was handed no way to run outside tools, so it can't run ${tool.name}`,
            );
        }
        let directory = toolDirectory(this.workingDirectory, tool);
        const variables = toolVariables(this.run.environment.variables, tool);
        const program = this.run.environment.tools.find(tool.name);
        if(program === undefined) {
            throw new StewardCommandRefuse(`${tool.name} isn't on the path, and this steward needs it`);
        }
        // The tree under test is asked for only once the tool is known to run, so a tool the box lacks makes no tree.
        if(tool.underTest === true) {
            directory = toolDirectory(await this.treeUnderTest(), tool);
        }

        const kept = new TailBuffer(ToolOutputKept);
        const said = new StewardCommandRootLines(this.run.roots, kept, this.standardError);
        // A writer the step hands in may throw, and a runner writes to it as the tool's output arrives, where a throw
        // would reach no one; the first throw is kept and said once the tool has ended.
        const output = new GuardedSynchronousByteWriter(tool.standardOutput ?? said);
        const errors = new GuardedSynchronousByteWriter(said);
        // The tool runs under the step's signal, stopped early too when the step's own stop is aborted.
        const stopTool = new AbortController();
        const stopWithStep = (): void => {
            stopTool.abort(this.signal.reason);
        };
        const stopWithTool = function(): void {
            stopTool.abort(tool.stop?.reason);
        };
        this.signal.addEventListener('abort', stopWithStep, { once: true });
        tool.stop?.addEventListener('abort', stopWithTool, { once: true });
        if(this.signal.aborted) {
            stopWithStep();
        }
        else if(tool.stop?.aborted === true) {
            stopWithTool();
        }
        const beginInMilliseconds = this.run.environment.clock.elapsedInMilliseconds();
        let failure: unknown;
        let code = -1;
        let heldOutput = false;
        try {
            const exit = await this.run.environment.tools.run(stopTool.signal, {
                path: program,
                arguments: [...(tool.arguments ?? [])],
                directory,
                variables,
                standardInput: tool.standardInput ?? new Uint8Array(0),
                standardOutput: output,
                standardError: errors,
            });
            code = exit.code;
            heldOutput = await awaitOutput(
                exit,
                tool.heldOutputBoundMilliseconds ?? DefaultHeldOutputBoundMilliseconds,
            );
        }
        catch(error) {
            rethrowIfBug(error);
            failure = error;
        }
        finally {
            this.signal.removeEventListener('abort', stopWithStep);
            tool.stop?.removeEventListener('abort', stopWithTool);
        }
        said.flush();
        const contents = kept.contents();
        const result = new ToolResult(
            tool.name,
            code,
            contents.bytes,
            contents.dropped,
            this.run.secondsSince(beginInMilliseconds),
            heldOutput,
        );
        if(heldOutput) {
            // Every reader has stopped by now, so this line follows the tool's last words rather than crossing them.
            writeText(this.standardError, `${result.heldOutputMessage()}\n`);
        }
        if(this.signal.aborted) {
            throw new StewardCommandToolStopped(this.signal.reason, result);
        }
        if(stopTool.signal.aborted) {
            throw new StewardCommandToolStopped(stopTool.signal.reason, result);
        }
        const writerFailure = output.failure ?? errors.failure;
        if(writerFailure !== undefined) {
            throw new StewardCommandToolStopped(
                new Error(`${tool.name}'s output couldn't be handed on: ${errorMessage(writerFailure.thrown)}`, {
                    cause: writerFailure.thrown,
                }),
                result,
            );
        }
        if(failure !== undefined) {
            throw new StewardCommandToolStopped(
                new Error(`${tool.name} couldn't be run: ${errorCauseWithoutPath(failure)}`),
                result,
            );
        }
        return result;
    }
}
