// A steward's command line: a command, then its flags (contract/Commands.md, Arguments), and the help that says them.

// Dependencies - Nexus
import type {
    CommandArgumentFlagDeclarationInterface,
    CommandArgumentPositionalDeclarationInterface,
} from '@nexus/source/command-line/CommandArguments';
import { readCommandArguments } from '@nexus/source/command-line/CommandArguments';
import { Json } from '@nexus/source/serialization/Json';
import { declarationOf, describeSteps } from '@nexus/source/steward/commands/StewardCommandExplain';
import { FirstParentStepName } from '@nexus/source/steward/commands/StewardCommandFirstParent';
import { checkToolchainVersions } from '@nexus/source/steward/commands/StewardCommandMachine';
import { writeText } from '@nexus/source/steward/commands/StewardCommandOutput';
import type {
    CommandInterface,
    FlagInterface,
    ProjectInterface,
} from '@nexus/source/steward/commands/StewardCommandProject';
import type { CommandType as ReportCommand } from '@nexus/source/steward/report/StewardReportObjects';
import { PhaseOrder } from '@nexus/source/steward/report/StewardReportObjects';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';

// The flags Run itself reads. A project's flag may not take one of their names.
export const FlagReport = 'report';

export const FlagHelp = 'help';

export const FlagVersion = 'version';

export const FlagDryRun = 'dry-run';

// Verify's flag naming one step to run, given once a step (contract/Commands.md, verify, Running named steps).
export const FlagStep = 'step';

// The --report destination that prints the report framed on standard output.
export const ReportToLog = 'Log';

// The commands as a person types them, in the order the contract lists them.
export const CommandWords: readonly {
    readonly word: string;
    readonly command: ReportCommand;
    readonly description: string;
}[] = [
    { word: 'verify', command: 'Verify', description: 'is this change good?' },
    { word: 'measure', command: 'Measure', description: "how fast is it, on the project's named reference?" },
    { word: 'release', command: 'Release', description: 'build, sign, package, publish' },
    { word: 'generate', command: 'Generate', description: 'rebuild everything derived, then fail on drift' },
    {
        word: 'explain',
        command: 'Explain',
        description: 'what this project checks and needs; a report in plain words',
    },
];

// A flag's name: small letters and digits, words joined by single dashes.
const flagNamePattern = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/u;

// What the arguments asked for. Parsing reads as far as it can past a problem, so a refused run still knows its
// command and where its report goes, and can write a report that says Refused.
export interface InvocationInterface {
    // Absent when the arguments name no command this library knows.
    command: ReportCommand | undefined;
    word: string;
    // The project's command, absent for explain and for a command the project doesn't hold.
    held: CommandInterface | undefined;
    help: boolean;
    // Absent when no --report was given.
    reportDestination: string | undefined;
    // The flags given, each name to its value, empty for a switch.
    readonly flags: Map<string, string>;
    // The steps a verify was asked to run alone, through --step, in the order given; empty runs every step.
    readonly steps: string[];
    // Explain's argument, the report to read; empty when none was given.
    path: string;
    // Why the command can't run at all, and the first argument refused.
    commandProblem: string | undefined;
    argumentProblem: string | undefined;
}

// Every flag a command takes: its project's own and the ones release reads. --report and --help are taken by every
// command and handled apart.
export function commandFlags(
    command: ReportCommand | undefined,
    held: CommandInterface | undefined,
): readonly FlagInterface[] {
    const flags: FlagInterface[] = [];
    if(command === 'Release') {
        flags.push(
            { name: FlagVersion, takesValue: true, help: 'the version this release publishes, which it needs' },
            { name: FlagDryRun, takesValue: false, help: 'do every step but Publish, recording Publish Skipped' },
        );
    }
    if(held?.flags !== undefined) {
        flags.push(...held.flags);
    }
    return flags;
}

// The project's own command for a report command, absent when it doesn't hold it.
export function heldCommand(project: ProjectInterface, command: ReportCommand): CommandInterface | undefined {
    switch(command) {
        case 'Verify':
            return project.verify;
        case 'Measure':
            return project.measure;
        case 'Release':
            return project.release;
        case 'Generate':
            return project.generate;
        case 'Explain':
            return undefined;
    }
}

function commandList(): string {
    return CommandWords.map((known) => known.word).join(', ');
}

// A project's flag the reader can declare: a name the project's own validation would pass, not yet taken by another.
// A flag that isn't one is left out here and refused by validateProject, naming it, before any step runs.
function declarableFlag(flag: FlagInterface, taken: ReadonlySet<string>): boolean {
    return flagNamePattern.test(flag.name) && !taken.has(flag.name);
}

// The --report destination named among arguments the reader refused, which answers no flags beside a refusal: the
// first --report=<destination>, or --report and the argument after it when that is no flag. A refused run still
// writes its report, so it goes where it was asked.
function reportDestinationGiven(argumentsGiven: readonly string[]): string | undefined {
    for(const [index, argument] of argumentsGiven.entries()) {
        if(argument === '--') {
            return undefined;
        }
        if(argument.startsWith(`--${FlagReport}=`)) {
            const destination = argument.slice(`--${FlagReport}=`.length);
            return destination === '' ? undefined : destination;
        }
        if(argument === `--${FlagReport}`) {
            const next = argumentsGiven[index + 1];
            return next === undefined || next === '' || next.startsWith('-') ? undefined : next;
        }
    }
    return undefined;
}

// Reads a command and then its flags. Every flag takes --name value or --name=value, a switch takes --name alone, and
// an argument no flag names is refused, naming it, never ignored.
export function parseStewardCommandArguments(
    project: ProjectInterface,
    argumentsGiven: readonly string[],
): InvocationInterface {
    const parsed: InvocationInterface = {
        command: undefined,
        word: '',
        held: undefined,
        help: false,
        reportDestination: undefined,
        flags: new Map(),
        steps: [],
        path: '',
        commandProblem: undefined,
        argumentProblem: undefined,
    };
    const first = argumentsGiven[0];
    if(first === undefined) {
        parsed.commandProblem = `no command was given; name one of ${commandList()}`;
        return parsed;
    }
    if(first === `--${FlagHelp}`) {
        parsed.help = true;
        // With no command there is nothing for another argument to belong to, and help that passed over it would tell a
        // person it was taken.
        const beside = argumentsGiven[1];
        if(beside !== undefined) {
            parsed.commandProblem = `--help with no command takes nothing beside it, and was given ${Json.encode(beside)}; name the command first, as steward <command> --help`;
        }
        return parsed;
    }
    parsed.word = first;
    parsed.command = CommandWords.find((known) => known.word === first)?.command;
    if(parsed.command === undefined) {
        parsed.commandProblem = `${Json.encode(first)} is no command; name one of ${commandList()}`;
        return parsed;
    }
    if(parsed.command !== 'Explain') {
        parsed.held = heldCommand(project, parsed.command);
        if(parsed.held === undefined) {
            parsed.commandProblem = `this project doesn't hold ${parsed.word}`;
        }
    }

    const flags: CommandArgumentFlagDeclarationInterface[] = [
        { name: FlagHelp, takes: 'Nothing', help: 'say what this command takes, and run nothing' },
        { name: FlagReport, takes: 'Text', valueName: 'destination', help: 'where the report goes: Log, or a path' },
    ];
    if(parsed.command === 'Verify') {
        flags.push({
            name: FlagStep,
            takes: 'Text',
            valueName: 'name',
            repeatable: true,
            help: 'run only the step named',
        });
    }
    const taken = new Set(flags.map((flag) => flag.name));
    for(const flag of commandFlags(parsed.command, parsed.held)) {
        if(declarableFlag(flag, taken)) {
            taken.add(flag.name);
            flags.push(
                flag.takesValue
                    ? { name: flag.name, takes: 'Text', valueName: 'value', help: flag.help }
                    : { name: flag.name, takes: 'Nothing', help: flag.help },
            );
        }
    }
    const positionals: CommandArgumentPositionalDeclarationInterface[] =
        parsed.command === 'Explain'
            ? [{ name: 'report', optional: true, help: 'a report to say in plain words' }]
            : [];
    const read = readCommandArguments(argumentsGiven.slice(1), {
        subject: `steward ${parsed.word}`,
        flags,
        positionals,
    });
    if(read.outcome === 'Refused') {
        parsed.argumentProblem = read.problem;
        parsed.reportDestination = reportDestinationGiven(argumentsGiven.slice(1));
        return parsed;
    }
    const path = read.positionals.report;
    parsed.path = typeof path === 'string' ? path : '';
    for(const flag of flags) {
        const value = read.flags[flag.name];
        if(flag.name === FlagHelp) {
            parsed.help = value === true;
        }
        else if(flag.name === FlagReport) {
            parsed.reportDestination = typeof value === 'string' ? value : undefined;
        }
        else if(flag.name === FlagStep) {
            if(typeof value === 'object') {
                for(const name of value) {
                    parsed.steps.push(String(name));
                }
            }
        }
        else if(value === true) {
            parsed.flags.set(flag.name, '');
        }
        else if(typeof value === 'string') {
            parsed.flags.set(flag.name, value);
        }
    }
    // Publishing can't be taken back, so release names the version it publishes before any step runs. Asking for help
    // runs no step, and needs no version.
    if(parsed.command === 'Release' && parsed.held !== undefined && !parsed.help && !parsed.flags.has(FlagVersion)) {
        parsed.argumentProblem ??= 'release needs --version, naming the version it publishes';
    }
    return parsed;
}

// Refuses a project whose declaration a report couldn't hold or a person couldn't call: a step with no name, a name
// used twice, a phase outside the contract's set, or a flag whose name is malformed, repeated or already taken. The
// reason, or undefined when the project reads.
export function validateProject(project: ProjectInterface): string | undefined {
    for(const known of CommandWords) {
        const held = heldCommand(project, known.command);
        if(held === undefined) {
            continue;
        }
        const names = new Set<string>();
        for(const [index, step] of held.steps.entries()) {
            if(step.name === '') {
                return `the project's ${known.word} step ${String(index + 1)} has no name`;
            }
            if(step.name === FirstParentStepName) {
                return `the project's ${known.word} names a step ${step.name}, which is the library's own step's name`;
            }
            if(names.has(step.name)) {
                return `the project's ${known.word} names two steps ${Json.encode(step.name)}, and a report holds each name once`;
            }
            if(!PhaseOrder.includes(step.phase)) {
                return `the project's ${known.word} step ${Json.encode(step.name)} has the phase ${Json.encode(step.phase)}, which isn't one of the contract's`;
            }
            names.add(step.name);
        }
        const flagNames = new Set<string>([FlagReport, FlagHelp]);
        if(known.command === 'Verify') {
            flagNames.add(FlagStep);
        }
        if(known.command === 'Release') {
            flagNames.add(FlagVersion);
            flagNames.add(FlagDryRun);
        }
        for(const flag of held.flags ?? []) {
            if(!flagNamePattern.test(flag.name)) {
                return `the project's ${known.word} flag ${Json.encode(
                    flag.name,
                )} isn't a flag's name: small letters and digits, joined by dashes, given without its leading dashes`;
            }
            if(flagNames.has(flag.name)) {
                return `the project's ${known.word} flag --${flag.name} is taken already, by ${known.word} itself or by another of the project's flags`;
            }
            flagNames.add(flag.name);
        }
    }
    return checkToolchainVersions(project);
}

function capitalized(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

// Says what each command the project holds does, or what one command does and every flag it takes.
export function writeHelp(
    destination: SynchronousByteWriterInterface,
    project: ProjectInterface,
    parsed: InvocationInterface,
): void {
    let text = '';
    if(parsed.command === undefined) {
        text += 'steward <command> [flags]\n\n';
        for(const known of CommandWords) {
            if(known.command === 'Explain' || heldCommand(project, known.command) !== undefined) {
                text += `  ${known.word.padEnd(10)} ${known.description}\n`;
            }
        }
        text += '\nsteward <command> --help says what a command takes.\n';
        writeText(destination, text);
        return;
    }
    for(const known of CommandWords) {
        if(known.command !== parsed.command) {
            continue;
        }
        const usage =
            known.command === 'Explain' ? 'steward explain [<report>] [flags]' : `steward ${known.word} [flags]`;
        text += `${usage}\n\n${capitalized(known.description)}\n`;
        if(known.command === 'Explain') {
            text +=
                '\nWith no report, says what this project checks and needs. With a report, a file or a log holding\n' +
                'frames, says in plain words what ran, what failed and why, and what was measured.\n';
        }
    }
    // The steps are said as explain's declaration holds them, in the order they run, so help and explain never tell a
    // person two different things.
    for(const declared of declarationOf(project).commands) {
        if(declared.command !== parsed.command) {
            continue;
        }
        text += `\nSteps, in order:\n${describeSteps(declared.steps)}`;
        if(declared.steps.length === 0) {
            text += '  none\n';
        }
    }
    text += '\nFlags:\n';
    const lines: (readonly [string, string])[] = [
        [
            '--report <destination>',
            `where the report goes: Log prints it framed on standard output, a path writes\n${' '.repeat(
                30,
            )}it to that file; with none, framed when standard output isn't a terminal`,
        ],
    ];
    if(parsed.command === 'Verify') {
        lines.push([
            `--${FlagStep} <name>`,
            'run only the step named, given once a step; every other is Skipped, not asked',
        ]);
    }
    for(const flag of commandFlags(parsed.command, parsed.held)) {
        lines.push([`--${flag.name}${flag.takesValue ? ' <value>' : ''}`, flag.help]);
    }
    lines.push(['--help', 'say this, and run nothing']);
    for(const [spelled, help] of lines) {
        text += `  ${spelled.padEnd(26)}  ${help}\n`;
    }
    writeText(destination, text);
}
