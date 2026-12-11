// What a project declares about its steward, and what Run reads from the process it runs in. A project's own
// steward holds only its own steps and calls Run:
//
//     process.exitCode = await run(project, Process.arguments(), fromProcess());

// Dependencies - Nexus
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type {
    MachineReaderInterface,
    VersionCommandInterface,
} from '@nexus/source/steward/commands/StewardCommandMachine';
import type { ToolRunnerInterface } from '@nexus/source/steward/commands/StewardCommandTools';
import type {
    DeclaredMetricInterface,
    FailureInterface,
    InstallInterface,
    PhaseType,
    StewardDeclaredEventInterface,
} from '@nexus/source/steward/report/StewardReportObjects';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';
import type { ClockAdapterInterface } from '@nexus/source/time/Clock';

// How a step says it ended when it returns: Passed, or Replayed when its verdict was read from a kept one whose every
// input matches rather than run again, which counts as passed. Returning nothing is Passed. A step that throws
// StewardCommandRefuse or StewardCommandNotNow ends the command that way, and any other throw is Failed. A step fails
// with a reason of its own by throwing what StewardCommandContext.fail answers.
export type StepVerdictType = 'Passed' | 'Replayed';

// One step of a command, with the project's own name for it and the phase it belongs to.
export interface StepInterface {
    // Unique within the command, since a report holds each step name once.
    readonly name: string;
    readonly phase: PhaseType;
    // What the step checks or does, in a line, for --help and explain's declaration. Absent says nothing.
    readonly description?: string;
    readonly run: (context: StewardCommandContext) => Promise<StepVerdictType | undefined>;
}

// One flag a project adds to a command.
export interface FlagInterface {
    // Spelled without its dashes: "quick" is given as --quick.
    readonly name: string;
    // True for a flag given as --name <value> or --name=<value>, false for a switch.
    readonly takesValue: boolean;
    // What the flag does, in a line, for --help.
    readonly help: string;
}

// One command a project holds: its steps, its own flags and its deadline.
export interface CommandInterface {
    // Run in the contract's phase order; within a phase, in the order given here.
    readonly steps: readonly StepInterface[];
    // The project's own flags for this command. None of them may be needed to do the whole job, and an argument no flag
    // names is refused.
    readonly flags?: readonly FlagInterface[];
    // The command's whole time. Past it, every step's signal is aborted and the command ends TimedOut, exit 124. Absent
    // means no deadline.
    readonly deadlineMilliseconds?: number;
}

/*
 * Where a project's install is derived from: the project's root, holding the pins a tree on disk holds, such as a
 * lockfile; the commit explain explains, STEWARD_CANDIDATE, else STEWARD_BASE, else the checkout's `HEAD`, whose tree
 * holds its .gitmodules and pins each submodule; and the git directory holding that commit, STEWARD_HISTORY's
 * repository, or the checkout's own when that is unset. The commit and the directory are absent when the run can't read
 * them, and an install that needs them is refused rather than guessed.
 */
export interface InstallSourceInterface {
    readonly root: string;
    readonly commit: string | undefined;
    readonly gitDirectory: string | undefined;
}

// Everything a project declares about its steward: who it is, what it needs, what it reads, what it measures and
// prints, and the steps of each command it holds. Explain is always held and built in.
export interface ProjectInterface {
    // The project's own name for itself, as Begin carries it.
    readonly name: string;
    // Each toolchain the project needs to its version, for explain's declaration.
    readonly toolchains?: ReadonlyMap<string, string>;
    // How to ask a declared toolchain which version it is, for the report's Machine. Node, declared and not named
    // here, is asked by `node --version`; any other toolchain not named here isn't asked, and the Machine leaves it out.
    readonly toolchainVersions?: ReadonlyMap<string, VersionCommandInterface>;
    // The variables the project reads beyond the STEWARD_ ones, such as a toolchain's root. A step reads one through
    // StewardCommandContext.variable, which reads no variable this list doesn't name.
    readonly inputs?: readonly string[];
    // Every metric the project measures. A step's Metric must be one of them, with the same unit and direction, so a
    // number compared across runs always means the same thing.
    readonly metrics?: readonly DeclaredMetricInterface[];
    // The project's own events. A step's Event must match one, as a runner holding this declaration would require.
    readonly events?: readonly StewardDeclaredEventInterface[];
    // Base when the project's steward must be built from the base, so a change can't exempt itself: a run of a command
    // with steps whose STEWARD_BUILT_FROM isn't Base is refused before any step, and explain, which judges nothing,
    // runs and says so. Absent when either build will do.
    readonly builtFrom?: 'Base';
    // What a box holds before the job starts (contract/Commands.md, explain, The install). A project derives it from its
    // own pins, through a function such as deriveTypeScriptInstall that explain calls as it runs, so no other command reads
    // the pins and an install that can't be derived refuses explain, naming why. An install given as a value is taken as it is.
    // Absent declares none.
    readonly install?: InstallInterface | ((source: InstallSourceInterface) => InstallInterface);
    /*
     * Installs the dependencies of the tree under test into it, from that tree's own lockfile against what the box
     * already holds, never the network, such as pnpmInstallUnderTest. The run calls it once, on a run built from the
     * base with a candidate, when a step first asks for the work tree (StewardCommandContext.treeUnderTest), with the
     * work tree's directory and a context of the step that asked, whose underTest tools run in that tree. It answers
     * nothing once installed, or the Failure every step that asks for the tree records, such as a lockfile that doesn't
     * match its package.json, which is the candidate's fault. It throws StewardCommandNotNow for what the box lacks, a
     * dependency its store doesn't hold among them, and StewardCommandRefuse for what can't be judged; either ends the
     * run that way, and any other throw is a Failure saying it. Absent installs nothing, and the work tree is still
     * writable.
     */
    readonly installUnderTest?: (
        context: StewardCommandContext,
        tree: string,
    ) => Promise<Omit<FailureInterface, 'type' | 'step'> | undefined>;

    // Each command the project holds. A command absent isn't held, and running it is refused, naming it.
    readonly verify?: CommandInterface;
    readonly measure?: CommandInterface;
    readonly release?: CommandInterface;
    readonly generate?: CommandInterface;
}

// Hears the crashes no step's own promise holds. listen starts handing each crash to onCrash and answers how to stop.
export interface CrashWatchInterface {
    readonly listen: (onCrash: (error: unknown) => void) => () => void;
}

// Everything Run reads from the process it runs in. fromProcess reads it from the real process; a test builds one by
// hand, so nothing in this library touches the real process's variables, streams or clock.
export interface StewardEnvironmentInterface {
    readonly standardOutput: SynchronousByteWriterInterface;
    readonly standardError: SynchronousByteWriterInterface;
    // The process's environment variables, each name to its value.
    readonly variables: ReadonlyMap<string, string>;
    // The arguments node itself was started with, before the steward's own entry, such as `--import tsx`: how the
    // steward's own code was loaded, which a run built from the base reads to refuse a judge built from a cache a step
    // can write. fromProcess hands process.execArgv; absent reads none.
    readonly executionArguments?: readonly string[];
    // The project's root, an absolute path: a report's path and every generated file are read from it.
    readonly workingDirectory: string;
    // Decides where a report goes when no --report is given: kept back from a person's terminal, framed onto
    // anything else.
    readonly standardOutputIsTerminal: boolean;
    // The clock the run reads each step's seconds and the command's from, and runs the command's deadline on.
    // fromProcess hands Clock, which asks the clock in effect on every call; a test hands its own clock and moves it,
    // so a deadline passes when the test says.
    readonly clock: ClockAdapterInterface;
    // Reads the machine the run is on, for the report's Machine object. Absent reads nothing, and the report then
    // holds no Machine.
    readonly machine?: MachineReaderInterface;
    // Runs the outside programs a step runs through StewardCommandContext.runTool. Absent runs nothing, and a step that
    // asks is refused, so a test's Environment never starts a real program unless it hands a fake.
    readonly tools?: ToolRunnerInterface;
    // The directory the run makes its own scratch in, outside the project's root, such as the candidate's copied tree,
    // all of it removed as the run ends. fromProcess hands the system's temporary directory. Absent makes none, and a
    // step that asks for the candidate's tree is refused.
    readonly temporaryDirectory?: string;
    // Hears what crashes outside any promise a step returns: an exception nothing caught, a rejection nothing handled,
    // a timer that throws. fromProcess listens to the process for them; absent hears nothing.
    readonly crashes?: CrashWatchInterface;
}
