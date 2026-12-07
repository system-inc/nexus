// The report's objects, version 1 of contract/Report.md: every type a command prints, each a plain object whose
// `type` names it, so a steward can only build a report the contract knows how to read. Field names are spelled
// out here (operatingSystem, not os); the writer and the reader map them to the report's own spelling.

// The command a report was printed by.
export type CommandType = 'Verify' | 'Measure' | 'Release' | 'Generate' | 'Explain';

// What kind of work a step does. Steps line up across projects by phase, never by name.
export type PhaseType =
    'Prepare' | 'Preflight' | 'Build' | 'Check' | 'Test' | 'Measure' | 'Package' | 'Publish' | 'Deploy';

// The phases in the order a command runs them.
export const PhaseOrder: readonly PhaseType[] = [
    'Prepare',
    'Preflight',
    'Build',
    'Check',
    'Test',
    'Measure',
    'Package',
    'Publish',
    'Deploy',
];

// How a step or one unit of its work ended. Passed and Failed close the open step of the same name and phase,
// Skipped means it didn't run and is never counted as passed, and Replayed means its verdict was read from a
// kept one whose inputs all match, which counts as passed.
export type StepOutcomeType = 'Passed' | 'Failed' | 'Skipped' | 'Replayed';

// A command's whole outcome, the one its exit code names.
export type OutcomeType = 'Passed' | 'Failed' | 'Refused' | 'NotNow' | 'TimedOut';

// Which way a metric improves, so a runner can tell a regression from a gain.
export type BetterType = 'Lower' | 'Higher';

// Whether a metric was taken this run, and if not, why not, so a number not taken is never read as last time's.
export type MeasurementType = 'Measured' | 'Unchanged' | 'NotQuiet';

// The type a declaration says one of an event's fields holds.
export type FieldType = 'String' | 'Number' | 'Boolean';

/*
 * A run event: what started the run, as a runner says it in STEWARD_EVENT and Begin names it, never an event a
 * project records. Land judges a candidate before it lands, Proof judges a candidate for a merge that may never land
 * and lands nothing, Fill judges the base itself to warm what's kept, Cut judges the base itself as the commit a
 * release will be cut from and lands nothing, Push runs after a change landed, and Ask is a run asked for by hand, the
 * run event when none is given.
 */
export type StewardRunEventType = 'Land' | 'Proof' | 'Fill' | 'Cut' | 'Push' | 'Ask';

// The run events in the order Commands.md's Inputs lists them, the order a refusal names them in.
export const StewardRunEvents: readonly StewardRunEventType[] = ['Land', 'Proof', 'Fill', 'Cut', 'Push', 'Ask'];

// The first object of every report, and only there. Its format and version are this library's, StewardReport
// version 1, so they are written for the caller and never set by hand.
export interface BeginInterface {
    readonly type: 'Begin';
    readonly command: CommandType;
    // The project's own name for itself.
    readonly project: string;
    // What the steward judged, as 40 lowercase hex digits. Absent when the steward couldn't read one.
    readonly commit?: string;
    // The commit the candidate is judged against, STEWARD_BASE, as 40 lowercase hex digits. Absent when the runner
    // set none.
    readonly base?: string;
    // The commit the steward itself was built from, as 40 lowercase hex digits. Absent when the steward couldn't read
    // it.
    readonly builtFrom?: string;
    // On a Verify run of named steps, the steps asked, in the order they ran: at least one, at most 256, none twice.
    // Absent on a run of every step, so a report of some steps never reads as a whole verify.
    readonly steps?: readonly string[];
    // Why the steward ran, STEWARD_EVENT. Absent when the runner set none, or the run was refused for an input it
    // couldn't read. A Proof names itself here, so no reader mistakes it for a land's green.
    readonly event?: StewardRunEventType;
}

// What the steward read from the machine it ran on, never what it was told. A fact it couldn't read is absent,
// never guessed.
export interface MachineInterface {
    readonly type: 'Machine';
    readonly model?: string;
    readonly chip?: string;
    readonly cores?: number;
    readonly memoryBytes?: number;
    readonly operatingSystem?: string;
    readonly operatingSystemVersion?: string;
    // The one-minute load average when the command began.
    readonly load?: number;
    // Each toolchain's name to the version it reported.
    readonly toolchains?: ReadonlyMap<string, string>;
}

// Opens a step. Steps don't nest.
export interface StepStartedInterface {
    readonly type: 'StepStarted';
    // The project's own word for the step, unique within the report.
    readonly name: string;
    readonly phase: PhaseType;
}

// One piece of a step's work.
export interface PartInterface {
    readonly name: string;
    readonly seconds: number;
    // True when the part ran beside the one before it rather than after.
    readonly beside?: boolean;
}

// Closes a step, or stands alone for a step skipped or replayed without starting.
export interface StepEndedInterface {
    readonly type: 'StepEnded';
    readonly name: string;
    readonly phase: PhaseType;
    readonly outcome: StepOutcomeType;
    // How long the step took, or for a skipped or replayed step, what deciding took.
    readonly seconds: number;
    // The step's own pieces, when it names any.
    readonly parts?: readonly PartInterface[];
    // Why a Skipped step didn't run, in words, and only on a Skipped step: `not asked` for a step a run of named steps
    // wasn't asked.
    readonly reason?: string;
    // What part of the tree the step judged, and why, in words, present only when it judged less than the whole: never
    // on a Skipped step, and only in a report whose Begin names Proof or Ask, or no event, which means Ask.
    readonly scope?: string;
}

// Which shard of how many a unit ran as, index counting from 1 up to of.
export interface ShardInterface {
    readonly index: number;
    readonly of: number;
}

// A unit's slowest piece.
export interface SlowestInterface {
    readonly name: string;
    readonly seconds: number;
}

// One unit of a step's work finished: a test file, a target's build, a generated file.
export interface UnitEndedInterface {
    readonly type: 'UnitEnded';
    // A step this report started or ended before this object.
    readonly step: string;
    readonly name: string;
    readonly outcome: StepOutcomeType;
    readonly seconds: number;
    // Why the unit ran rather than replayed, in words.
    readonly why?: string;
    readonly shard?: ShardInterface;
    readonly slowest?: SlowestInterface;
}

// A number the project counted, such as tests run.
export interface CountInterface {
    readonly type: 'Count';
    readonly name: string;
    readonly value: number;
    // The step it was counted in, when it was counted in one.
    readonly step?: string;
}

// The three count names every project means the same by, so a runner reads them knowing nothing of the project: the
// tests a step ran that passed, failed and were skipped, one of each per step that runs tests (Report.md, Count).
export const StewardTestCountNames = {
    passed: 'TestsPassed',
    failed: 'TestsFailed',
    skipped: 'TestsSkipped',
} as const;

// One measurement, compared by name across runs.
export interface MetricInterface {
    readonly type: 'Metric';
    readonly name: string;
    // Present exactly when measured is Measured.
    readonly value?: number;
    readonly unit: string;
    readonly better: BetterType;
    readonly measured: MeasurementType;
}

// Something a check reported about the project's own files, or a measurement that failed on a verify, which is
// reported and never fails the run.
export interface FindingInterface {
    readonly type: 'Finding';
    readonly step: string;
    // The file it is about, a path relative to the project's root, absent when it is about none.
    readonly file?: string;
    // Line and column count from 1: a line only with a file, and a column only with a line.
    readonly line?: number;
    readonly column?: number;
    // MeasurementFailed for a measurement that failed.
    readonly rule: string;
    readonly message: string;
    // The tool's own last lines about it, bounded as a Failure's.
    readonly lines?: readonly string[];
}

// Why a step failed, in the steward's words or the tool's.
export interface FailureInterface {
    readonly type: 'Failure';
    readonly step: string;
    // The unit it failed in.
    readonly where?: string;
    readonly test?: string;
    // A path relative to the project's root.
    readonly file?: string;
    readonly line?: number;
    // The failure in words, cut by the writer past 4,000 characters.
    readonly message: string;
    // The tool's own last lines about it, kept by the writer to the last 30.
    readonly lines?: readonly string[];
    // The command a person runs from the project's root to see this failure alone.
    readonly rerun?: string;
}

// Something the command produced to keep or publish.
export interface ArtifactInterface {
    readonly type: 'Artifact';
    readonly step: string;
    // A file name: no slash, and not `.` or `..`.
    readonly name: string;
    readonly bytes: number;
    readonly sha256: string;
    // The public address it was published to, when it was.
    readonly where?: string;
}

// JSON the project wants handed back on its next run. A reader keeps it and never reads inside it, so it holds
// the value's JSON text rather than a decoded value.
export interface BaselineInterface {
    readonly type: 'Baseline';
    readonly value: string;
}

// One field of an event: a string of at most 400 characters, a number a 64-bit float holds finite, or a boolean.
export interface EventFieldInterface {
    // A small letter, then up to 63 letters and digits.
    readonly name: string;
    readonly value: string | number | boolean;
}

// An event a project records in its report, of its own making, never what started the run.
export interface StewardReportEventInterface {
    readonly type: 'Event';
    // PascalCase: a capital letter, then up to 63 letters and digits.
    readonly name: string;
    // Kept in the order given, since a reader handed a declaration names the first that fails.
    readonly fields: readonly EventFieldInterface[];
}

// One step a command runs.
export interface DeclaredStepInterface {
    readonly name: string;
    readonly phase: PhaseType;
    // What the step checks or does, in words, for --help and explain. Absent when the project gives none.
    readonly description?: string;
}

// One command a project holds, with its steps in the order they run.
export interface DeclaredCommandInterface {
    readonly command: Exclude<CommandType, 'Explain'>;
    readonly steps: readonly DeclaredStepInterface[];
}

// One metric a project measures.
export interface DeclaredMetricInterface {
    readonly name: string;
    readonly unit: string;
    readonly better: BetterType;
}

// One field of a declared event.
export interface DeclaredFieldInterface {
    readonly name: string;
    readonly type: FieldType;
}

// One event the declaration lists, an event the project may record, with its fields' types. A reader handed
// declared events refuses a recorded event that doesn't match one.
export interface StewardDeclaredEventInterface {
    readonly name: string;
    readonly fields: readonly DeclaredFieldInterface[];
}

// The module systems an install names a module from: Go as go.sum names it, Npm as a lockfile names it, Git a submodule
// by its path in the tree.
export type ModuleSystemType = 'Go' | 'Npm' | 'Git';

// One module of an install's closure, with its exact version. A Git module's name is its path and its version the commit
// it is pinned at.
export interface InstallModuleInterface {
    readonly system: ModuleSystemType;
    readonly name: string;
    readonly version: string;
}

// What a box holds before the job starts, so the steward builds and runs offline. Both lists are sorted by code
// points with none repeated, the modules by system, then name, then version, so the same install is always the same
// text.
export interface InstallInterface {
    // The files the install was derived from, each a path in the grammar a runner copies a path by. At most 512.
    readonly paths: readonly string[];
    // Every module the closure holds. At most 8,192.
    readonly modules: readonly InstallModuleInterface[];
}

// What the project checks and needs, for people and for explain. The second object of an Explain report, and in
// no other.
export interface DeclarationInterface {
    readonly type: 'Declaration';
    // The commands the project holds, each with its steps in order. A command it doesn't hold is absent.
    readonly commands: readonly DeclaredCommandInterface[];
    // Each toolchain it needs to the version.
    readonly toolchains: ReadonlyMap<string, string>;
    // The variables it reads, the STEWARD_ ones and its own.
    readonly inputs: readonly string[];
    readonly metrics: readonly DeclaredMetricInterface[];
    // The project's own events, at most 32.
    readonly events: readonly StewardDeclaredEventInterface[];
    // Base when the project's steward must be built from the base, so a change can't exempt itself. Absent when
    // either build will do.
    readonly builtFrom?: 'Base';
    // What a box holds before the job starts. Absent when the project declares none.
    readonly install?: InstallInterface;
}

// A step of the Measure phase that ended Skipped on a run that lands, and why, a line.
export interface MeasureSkippedInterface {
    readonly step: string;
    readonly reason: string;
}

// On a Verify run of a Land event whose every step that judges the change passed, the tree to land in place of the
// candidate and its message, and each Measure step that skipped.
export interface LandingInterface {
    readonly type: 'Landing';
    // 40 lowercase hex digits.
    readonly tree: string;
    readonly message: string;
    // Each step of the Measure phase that ended Skipped, in the order they ended, with its reason. Present only when
    // one did, and naming exactly those.
    readonly measureSkipped?: readonly MeasureSkippedInterface[];
}

// The last object of a report, and only there.
export interface EndInterface {
    readonly type: 'End';
    // The one the exit code names.
    readonly outcome: OutcomeType;
    // The command's whole time.
    readonly seconds: number;
    // Why, in words: present exactly when outcome is Refused, NotNow or TimedOut, since those runs judged nothing
    // and have no Failure to say it.
    readonly reason?: string;
}

// One object of a report. The set is closed, so a reader that dispatches on `type` covers every one.
export type StewardReportObjectType =
    | BeginInterface
    | MachineInterface
    | StepStartedInterface
    | StepEndedInterface
    | UnitEndedInterface
    | CountInterface
    | MetricInterface
    | FindingInterface
    | FailureInterface
    | ArtifactInterface
    | BaselineInterface
    | StewardReportEventInterface
    | DeclarationInterface
    | LandingInterface
    | EndInterface;

// The type of one of the report's objects, as its `type` field spells it.
export type ObjectType = StewardReportObjectType['type'];
