// Dependencies - Nexus
import type {
    CommandArgumentDeclaredFlagsType,
    CommandArgumentFlagDeclarationInterface,
    CommandArgumentPositionalAnyValueType,
    CommandArgumentsAcceptedType,
    CommandArgumentsDeclarationInterface,
} from '@nexus/source/command-line/CommandArguments';
import {
    commandArgumentsHelp,
    commandArgumentsUsage,
    declareCommandArguments,
    readCommandArguments,
    refuseCommandArguments,
} from '@nexus/source/command-line/CommandArguments';
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { Log } from '@nexus/source/log/Log';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { StandardError } from '@nexus/source/system/StandardError';
import { StandardOutput } from '@nexus/source/system/StandardOutput';
import { blockStandardStreams } from '@nexus/source/system/StandardStreams';
import { ProcessBugBoundaryInstallation, unhandledReport } from '@nexus/source/system/process/ProcessBugBoundary';
import { ProcessRefusalError } from '@nexus/source/system/process/ProcessRefusal';
import { armProcessStopSignalsForHeldChildren } from '@nexus/source/system/process/ProcessStopSignals';
import { StopWatch } from '@nexus/source/time/StopWatch';

/*
 * One node in a command tree. A node with `run` is invocable; a node with only `subcommands` is a
 * namespace the user drills into; a node with both is invocable and has deeper verbs beneath it.
 *
 * `run` may be synchronous or async. The dispatcher awaits whatever it returns, so a command that
 * has nothing to await does not have to wear an `async` it does not need, and a caller can never
 * forget to await one that does.
 *
 * The argument stays required in the type even though a command is free to declare `run()` and
 * ignore it: TypeScript already allows a function of fewer parameters where more are expected, so
 * `run() {}` satisfies this, while making the parameter optional would instead widen the type and
 * reject the sixty-odd CLIs that declare `run(commandArguments: string[])`. A sibling invoking
 * another command directly passes `[]` rather than nothing.
 */
export interface CommandLineInterfaceCommandInterface {
    description: string;
    usage?: string;
    subcommands?: Record<string, CommandLineInterfaceCommandInterface>;
    run?: (commandArguments: string[]) => void | Promise<void>;

    /*
     * What the command takes, on a command made with declaredCommand: its usage line and its help are written from
     * this, and its run reads its arguments against it before anything else.
     */
    arguments?: CommandArgumentsDeclarationInterface;

    /*
     * Printed inside the exit footer's parentheses next to the elapsed time, when this command
     * finishes successfully and the CLI declares a `successGlyph`. Lets a command surface its own
     * breakdown (a per-step timing split, a count) without the exit handler needing to know which
     * command ran.
     */
    formatSuccessFooterSuffix?: () => string;

    /*
     * The glyph printed on success. Its presence is what opts a command into the exit footer at
     * all; a command without one runs silently. Failure is universally the skull, so only the
     * success half is declared here.
     */
    successGlyph?: string;

    /*
     * Whether this run prints its own verdict line, so the exit footer stays out. A command whose child
     * ends with a footer of its own (cohere's, under `s c`) would otherwise end with two verdicts, and
     * the second, timing the wrapper rather than the work, is the one a reader trusts last.
     */
    printsItsOwnFooter?: () => boolean;
}

/*
 * How a command path is spelled by the user. A tree is addressed with spaces (`doctor checkup`),
 * which is the shape the help, the usage lines, and per-command `--help` all speak.
 */
export const CommandPathSeparator = ' ';

/*
 * What a CLI reads its arguments from, writes to and ends the process with. The process's own unless a test passes a
 * stand-in, so a test can run a CLI and read what it printed without patching the console or process.exit. The
 * process's own reads the arguments of the process in effect, so a CLI run under runWithProcess reads the stand-in's,
 * and ends the process by a refusal (system/process/ProcessRefusal.ts), which runCommandLineInterface ends through
 * Process.end, since the CLI has written why before it calls exit.
 */
export interface CommandLineInterfaceSystemInterface {
    // The arguments after the program and the script, as Process.arguments answers them.
    readonly commandLineArguments: () => string[];
    // Writes text and ends the line, as console.log does.
    readonly writeOutput: (text: string) => void;
    // Writes text and ends the line, as console.error does.
    readonly writeError: (text: string) => void;
    readonly exit: (code: number) => never;
}

export const ProcessCommandLineInterfaceSystem: CommandLineInterfaceSystemInterface = {
    commandLineArguments: function() {
        return [...Process.arguments()];
    },
    writeOutput: function(text) {
        StandardOutput.writeLine(text);
    },
    writeError: function(text) {
        Log.error(text);
    },
    exit: function(code) {
        throw new ProcessRefusalError(`the command line ended with exit code ${String(code)}`, code);
    },
};

// A resolved command plus the path taken to reach it, so callers can name what they found.
interface ResolvedCommandInterface {
    command: CommandLineInterfaceCommandInterface;
    // The canonical path segments, after any alias expansion ('doctor', 'checkup')
    pathSegments: string[];
    // Arguments left over once the path was consumed
    remainingArguments: string[];
}

export abstract class CommandLineInterface {
    // The human-facing title, shown as the help header ('AhraOS', 'Structure').
    abstract title: string;
    abstract commands: Record<string, CommandLineInterfaceCommandInterface>;
    readonly system: CommandLineInterfaceSystemInterface;

    constructor(system: CommandLineInterfaceSystemInterface = ProcessCommandLineInterfaceSystem) {
        this.system = system;
    }

    /*
     * Short spellings of a command path: `{ c: 'compile', dc: 'doctor checkup' }`.
     *
     * An alias maps to a full space-separated path, so it can reach a nested verb, not just a
     * top-level one. Aliases are resolved before the tree walk and are never themselves commands,
     * which keeps the command tree the single description of what exists and leaves aliases as a
     * pure typing convenience layered on top.
     *
     * Empty by default. A CLI with no shorthand overrides nothing.
     */
    aliases: Record<string, string> = {};

    /*
     * Printed above the command list in help. A CLI with a logo or a tagline overrides this
     * instead of overriding showHelp() wholesale, so it keeps the shared command rendering.
     */
    helpHeader(): string {
        return '';
    }

    /*
     * Groups commands under labelled sections in help: `{ Compile: ['compile', 'compile no-cache'] }`.
     *
     * Keys are section titles, values are canonical command paths in the order they should print.
     * A command absent from every category still prints, under `uncategorizedHelpSectionTitle`, so
     * adding a command can never silently drop it from help. That last part is the whole reason the
     * fallback exists: a hand-maintained category list and a command tree drift, and the drift is
     * invisible precisely when it matters.
     *
     * Empty by default, which prints one flat list.
     */
    helpCategories(): Record<string, string[]> {
        return {};
    }

    // The section uncategorized commands land in, when helpCategories() is non-empty.
    uncategorizedHelpSectionTitle = 'Other';

    /*
     * The command a user actually types, used to build every usage line.
     *
     * Three sources, in order: a subclass override, then the COMMAND_LINE_INTERFACE_IDENTIFIER
     * environment variable a launcher sets (which is how a sub-CLI learns it is reached as `a b`
     * rather than as `ab`), then the lowercased title for a CLI invoked directly.
     *
     * The indirection exists because the alternative is hardcoding one program's name in the base
     * class, which then prints that name in every other program's help and hands the user a command
     * that does not exist.
     */
    get identifier(): string {
        return EnvironmentVariables.get('COMMAND_LINE_INTERFACE_IDENTIFIER') ?? this.title.toLowerCase();
    }

    /*
     * Expand a leading alias into its canonical path segments.
     *
     * Only the first argument is considered: an alias is a spelling of a command path, not a
     * general text substitution, so a value that happens to match an alias name ('s lint c') is
     * left alone as data.
     */
    protected expandAliases(commandLineArguments: string[]): string[] {
        const firstArgument = commandLineArguments[0];
        if(!firstArgument) {
            return commandLineArguments;
        }

        const aliasTarget = this.aliases[firstArgument];
        if(!aliasTarget) {
            return commandLineArguments;
        }

        return [...aliasTarget.split(CommandPathSeparator).filter(Boolean), ...commandLineArguments.slice(1)];
    }

    /*
     * Walk the command tree as far as the arguments describe, returning the deepest command found.
     *
     * Walking greedily (rather than checking a fixed two levels) is what lets the tree nest to any
     * depth without the dispatcher knowing how deep any particular CLI goes.
     */
    protected resolveCommand(commandLineArguments: string[]): ResolvedCommandInterface | null {
        const firstSegment = commandLineArguments[0];
        if(!firstSegment) {
            return null;
        }

        const firstCommand = this.commands[firstSegment];
        if(!firstCommand) {
            return null;
        }

        let command: CommandLineInterfaceCommandInterface = firstCommand;
        const pathSegments: string[] = [firstSegment];
        let argumentIndex = 1;

        while(argumentIndex < commandLineArguments.length) {
            const nextSegment = commandLineArguments[argumentIndex];
            const nextCommand = nextSegment ? command.subcommands?.[nextSegment] : undefined;
            if(!nextSegment || !nextCommand) {
                break;
            }
            command = nextCommand;
            pathSegments.push(nextSegment);
            argumentIndex += 1;
        }

        return {
            command,
            pathSegments,
            remainingArguments: commandLineArguments.slice(argumentIndex),
        };
    }

    // Every canonical command path in the tree, depth-first, as space-separated strings.
    protected allCommandPaths(): string[] {
        const paths: string[] = [];

        function walk(commands: Record<string, CommandLineInterfaceCommandInterface>, prefixSegments: string[]) {
            for(const [name, command] of Object.entries(commands)) {
                const pathSegments = [...prefixSegments, name];
                paths.push(pathSegments.join(CommandPathSeparator));
                if(command.subcommands) {
                    walk(command.subcommands, pathSegments);
                }
            }
        }
        walk(this.commands, []);

        return paths;
    }

    // Look up a command by its canonical space-separated path, for help rendering.
    protected commandAtPath(path: string): CommandLineInterfaceCommandInterface | undefined {
        return this.resolveCommand(path.split(CommandPathSeparator).filter(Boolean))?.command;
    }

    async run(): Promise<void> {
        const commandLineArguments = this.expandAliases(this.system.commandLineArguments());
        const commandIdentifier = commandLineArguments[0] ?? '';

        // Help
        if(
            !commandIdentifier ||
            commandIdentifier === 'help' ||
            commandIdentifier === '--help' ||
            commandIdentifier === '-h'
        ) {
            this.showHelp();
            return;
        }

        const resolved = this.resolveCommand(commandLineArguments);
        if(!resolved) {
            this.system.writeError(`Unknown command: ${commandIdentifier}`);
            this.showHelp();
            this.system.exit(1);
        }

        /*
         * `--help` or `-h` among the remaining arguments prints usage instead of routing into run(),
         * where the flag would be ignored at best and treated as data at worst. Checked against what
         * is left after the path walk, so `<binary> a b --help` documents `a b`. Only the arguments
         * before a bare `--` are checked: what follows it belongs to the command it is handed to, so
         * `job -- df -h /` runs `df -h /` rather than printing the job's usage.
         */
        const doubleDashIndex = resolved.remainingArguments.indexOf('--');
        const commandOwnArguments =
            doubleDashIndex === -1
                ? resolved.remainingArguments
                : resolved.remainingArguments.slice(0, doubleDashIndex);
        if(commandOwnArguments.includes('--help') || commandOwnArguments.includes('-h')) {
            this.showCommandHelp(resolved.command, resolved.pathSegments);
            return;
        }

        if(resolved.command.run) {
            this.startExitFooter(resolved.command);
            await resolved.command.run(resolved.remainingArguments);
            return;
        }

        /*
         * A command with subcommands but no run of its own is a namespace. Show its own subcommand list
         * rather than the full parent help, which would list sibling commands the user was not
         * asking about.
         */
        if(resolved.command.subcommands) {
            this.showCommandHelp(resolved.command, resolved.pathSegments);
            return;
        }

        this.system.writeError(
            `Usage: ${this.identifier} ${resolved.pathSegments.join(CommandPathSeparator)} <subcommand>`,
        );
        this.showHelp();
        this.system.exit(1);
    }

    /*
     * Arm the success/failure footer for a command that declares a glyph, unless this run prints its
     * own (printsItsOwnFooter).
     *
     * This hangs on process 'exit' rather than wrapping the await, because a command that ends the
     * process itself (which several do, to propagate a child process's status) never returns to the
     * dispatcher. The exit hook fires either way, so the footer cannot be skipped by the very
     * failures it exists to report.
     */
    protected startExitFooter(command: CommandLineInterfaceCommandInterface): void {
        if(!command.successGlyph || command.printsItsOwnFooter?.()) {
            return;
        }

        const duration = new StopWatch();
        duration.start();

        // An arrow function so `this` stays the CLI instance, which owns the duration formatter.
        process.on('exit', () => {
            duration.stop('exit');
            const elapsedInMilliseconds = Math.round(duration.elapsedAtStopInMilliseconds());
            const passed = (process.exitCode ?? 0) === 0;
            const symbol = passed ? `✓ ${command.successGlyph}` : '✗ ☠️';
            const suffix = passed ? (command.formatSuccessFooterSuffix?.() ?? '') : '';
            StandardError.writeLine(`${symbol} (${this.formatFooterDuration(elapsedInMilliseconds)}${suffix})`);
        });
    }

    /*
     * How the footer spells an elapsed duration. Overridable because a CLI that already has a house
     * duration format should not grow a second one that disagrees with it.
     */
    protected formatFooterDuration(elapsedInMilliseconds: number): string {
        if(elapsedInMilliseconds < 1000) {
            return `${elapsedInMilliseconds}ms`;
        }
        return `${(elapsedInMilliseconds / 1000).toFixed(1)}s`;
    }

    // Usage for one command: its description, its usage line, and its subcommands.
    showCommandHelp(command: CommandLineInterfaceCommandInterface, pathSegments: string[]): void {
        const commandPath = pathSegments.join(CommandPathSeparator);

        this.system.writeOutput('');
        this.system.writeOutput(`${commandPath}: ${command.description}`);
        if(command.arguments) {
            this.system.writeOutput(commandArgumentsHelp(command.arguments));
        }
        else if(command.usage) {
            this.system.writeOutput(`Usage: ${this.identifier} ${commandPath} ${command.usage}`);
        }

        if(command.subcommands) {
            this.system.writeOutput('');
            this.system.writeOutput('Subcommands:');
            for(const [subcommandName, subcommand] of Object.entries(command.subcommands)) {
                const subcommandUsage = subcommand.usage ? ` ${subcommand.usage}` : '';
                this.system.writeOutput(
                    this.formatHelpColumns(`  ${subcommandName}${subcommandUsage}`, 40, subcommand.description),
                );
            }
        }
        this.system.writeOutput('');
    }

    // Reverse the alias map: canonical path -> the short spellings that reach it.
    protected aliasesByCommandPath(): Record<string, string[]> {
        const aliasesByPath: Record<string, string[]> = {};
        for(const [alias, commandPath] of Object.entries(this.aliases)) {
            (aliasesByPath[commandPath] ??= []).push(alias);
        }
        return aliasesByPath;
    }

    // One help line for a command: its path, its aliases, its usage, and its description.
    protected formatHelpLine(commandPath: string, command: CommandLineInterfaceCommandInterface): string {
        const aliases = this.aliasesByCommandPath()[commandPath];
        const aliasText = aliases?.length ? ` (${aliases.join(', ')})` : '';
        const usageText = command.usage ? ` ${command.usage}` : '';
        return this.formatHelpColumns(`  ${commandPath}${aliasText}${usageText}`, 52, command.description);
    }

    /*
     * A term and its description in two columns. A term too wide for its column puts the description
     * on the next line at the column's indent, because padEnd pads nothing once the term is already
     * that wide and the two would otherwise run together with no space between them.
     */
    protected formatHelpColumns(term: string, width: number, description: string): string {
        if(term.length < width) {
            return term.padEnd(width) + description;
        }
        return `${term}\n${' '.repeat(width)}${description}`;
    }

    showHelp(): void {
        const lines: string[] = [];

        const header = this.helpHeader();
        if(header) {
            lines.push(header);
        }
        else {
            lines.push('');
            lines.push(this.title);
        }

        lines.push('');
        lines.push(`Usage: ${this.identifier} <command> [...arguments]`);
        lines.push('');

        const categories = this.helpCategories();

        if(Object.keys(categories).length === 0) {
            lines.push('Commands:');
            for(const [name, command] of Object.entries(this.commands)) {
                lines.push(this.formatHelpLine(name, command));

                /*
                 * Only inline subcommands when the parent also has its own run(). A pure-namespace
                 * command (subcommands but no run) is a category; the user drills into it to see
                 * the list, which keeps the parent help readable when categories are large.
                 */
                if(command.subcommands && command.run) {
                    for(const [subcommandName, subcommand] of Object.entries(command.subcommands)) {
                        lines.push(this.formatHelpLine(`${name} ${subcommandName}`, subcommand));
                    }
                }
            }
        }
        else {
            const categorizedPaths = new Set(Object.values(categories).flat());

            for(const [categoryTitle, commandPaths] of Object.entries(categories)) {
                const categoryLines: string[] = [];
                for(const commandPath of commandPaths) {
                    const command = this.commandAtPath(commandPath);
                    if(command) {
                        categoryLines.push(this.formatHelpLine(commandPath, command));
                    }
                }
                // Skip a category whose commands have all been removed, rather than printing an
                // empty heading.
                if(categoryLines.length > 0) {
                    lines.push(`  ${categoryTitle}:`);
                    lines.push(...categoryLines);
                    lines.push('');
                }
            }

            /*
             * Anything the categories missed. This is a correctness net, not a convenience: a
             * command added to the tree but forgotten in helpCategories would otherwise be
             * invisible in help while remaining perfectly runnable.
             *
             * A pure namespace is excluded: it is not invocable, and its children are what the
             * categories list, so printing it here would repeat a heading the user cannot run. A
             * namespace whose children are all uncategorized still surfaces, because each of those
             * children lands here on its own.
             */
            // Each path is paired with the command the filter already resolved, so formatting below
            // reads the command it was selected by instead of looking the path up a second time
            const uncategorized = this.allCommandPaths().flatMap((commandPath) => {
                if(categorizedPaths.has(commandPath)) {
                    return [];
                }
                const command = this.commandAtPath(commandPath);
                return command?.run ? [{ commandPath, command }] : [];
            });
            if(uncategorized.length > 0) {
                // Reuse the section the categories already opened, rather than opening a second one.
                const existingSectionIndex = lines.indexOf(`  ${this.uncategorizedHelpSectionTitle}:`);
                const uncategorizedLines = uncategorized.map((entry) =>
                    this.formatHelpLine(entry.commandPath, entry.command),
                );

                if(existingSectionIndex >= 0) {
                    // Append to the existing section, which ends at its trailing blank line.
                    let insertAtIndex = existingSectionIndex + 1;
                    while(insertAtIndex < lines.length && lines[insertAtIndex] !== '') {
                        insertAtIndex += 1;
                    }
                    lines.splice(insertAtIndex, 0, ...uncategorizedLines);
                }
                else {
                    lines.push(`  ${this.uncategorizedHelpSectionTitle}:`);
                    lines.push(...uncategorizedLines);
                    lines.push('');
                }
            }
        }

        lines.push(`Per-command help: ${this.identifier} <command> --help`);
        lines.push('');
        this.system.writeOutput(lines.join('\n'));
    }

    // Print a value as indented JSON, for the `--json` shape most CLIs grow
    protected printJson(data: unknown): void {
        this.system.writeOutput(encodeJson(data, null, 2));
    }
}

// A command as declaredCommand takes it: what it takes, and a run handed the read and a way to refuse after it.
export interface DeclaredCommandInterface<Declaration extends CommandArgumentsDeclarationInterface> extends Omit<
    CommandLineInterfaceCommandInterface,
    'usage' | 'run' | 'arguments'
> {
    arguments: Declaration;
    /*
     * Runs once every argument was read. `refuse` ends the run with a refusal in the reader's own words and usage line,
     * for what only the command can judge: a flag that needs another beside it, an amount that must be more than 0.
     */
    run: (read: CommandArgumentsAcceptedType<Declaration>, refuse: (sentence: string) => never) => void | Promise<void>;
}

/*
 * A command that reads its arguments against its declaration, the declaration written beside it. The read, the
 * refusal and the help happen here and in the dispatcher's help, so a command's run sees only arguments it takes,
 * typed from the declaration, and its usage line and help can't drift from what it reads. A refusal prints and exits
 * 1, before the run starts. The declaration is checked as the command is made, so one no person could call throws as
 * its module loads.
 */
export function declaredCommand<const Declaration extends CommandArgumentsDeclarationInterface>(
    command: DeclaredCommandInterface<Declaration>,
    // How a refusal ends the process, printing it and exiting 1 unless a test passes its own to read it.
    exitWithError: (message: string) => never = Process.exitWithError,
): CommandLineInterfaceCommandInterface & {
    usage: string;
    arguments: Declaration;
    run: (commandArguments: string[]) => Promise<void>;
} {
    const declaration = declareCommandArguments(command.arguments);
    const refuse = function(sentence: string): never {
        exitWithError(refuseCommandArguments(declaration, sentence).problem);
    };
    return {
        ...command,
        usage: commandArgumentsUsage(declaration),
        arguments: declaration,
        run: async function(commandArguments: string[]) {
            const read = readCommandArguments(commandArguments, declaration);
            if(read.outcome === 'Refused') exitWithError(read.problem);
            await command.run(read, refuse);
        },
    };
}

// The declaration a family's command is read against: the command's own, its flags followed by the family's.
export type CommandFamilyDeclarationType<
    Declaration extends CommandArgumentsDeclarationInterface,
    FamilyFlags extends readonly CommandArgumentFlagDeclarationInterface[],
> = Omit<Declaration, 'flags'> & { readonly flags: readonly [...Declaration['flags'], ...FamilyFlags] };

/*
 * What a family's prepare reads: the family's flags, typed, as the person typed them, and the command's positionals,
 * by name, untyped since one prepare serves commands that take different ones.
 */
export interface CommandFamilySharedReadInterface<
    FamilyFlags extends readonly CommandArgumentFlagDeclarationInterface[],
> {
    readonly flags: CommandArgumentDeclaredFlagsType<FamilyFlags>;
    readonly positionals: Readonly<Record<string, CommandArgumentPositionalAnyValueType>>;
}

// A family of commands: the flags each of them takes, and what runs before each run.
export interface CommandFamilyInterface<
    FamilyFlags extends readonly CommandArgumentFlagDeclarationInterface[],
    Prepared,
> {
    readonly flags: FamilyFlags;
    /*
     * Runs once the read is accepted, its relations checked, and before the command's run, once for each run; never
     * for `--help`, which the command line answers first. What it answers, awaited, reaches the run as `prepared`, so
     * the read keeps what was typed while `prepared` holds what was resolved from it. `refuse` ends the run as a run's
     * refusal does, with the command's own usage line.
     */
    readonly prepare: (
        shared: CommandFamilySharedReadInterface<FamilyFlags>,
        refuse: (sentence: string) => never,
    ) => Prepared;
}

// A command as a family takes it: a declared command whose run is also handed what the family prepared.
export interface DeclaredFamilyCommandInterface<
    Declaration extends CommandArgumentsDeclarationInterface,
    FamilyFlags extends readonly CommandArgumentFlagDeclarationInterface[],
    Prepared,
> extends Omit<CommandLineInterfaceCommandInterface, 'usage' | 'run' | 'arguments'> {
    // What the command takes beside the family's flags, which are added after its own.
    arguments: Declaration;
    run: (
        read: CommandArgumentsAcceptedType<CommandFamilyDeclarationType<Declaration, FamilyFlags>>,
        refuse: (sentence: string) => never,
        prepared: Awaited<Prepared>,
    ) => void | Promise<void>;
}

/*
 * A family of declared commands that share flags and a step before each run, such as the flags naming what every
 * command of a program works on and the step resolving them. It answers a function that makes a command as
 * declaredCommand does, with the family's flags after the command's own, read, refused and written into its usage
 * line and help like them, and a run handed what the family's prepare answered. A command joins the family by being
 * made with it, so a command that reads none of the family's flags is made with declaredCommand and refuses them.
 * A command's own flag named as a family flag throws as its module loads, as any flag declared twice does.
 */
export function declaredCommandFamily<
    const FamilyFlags extends readonly CommandArgumentFlagDeclarationInterface[],
    Prepared,
>(family: CommandFamilyInterface<FamilyFlags, Prepared>) {
    return function<const Declaration extends CommandArgumentsDeclarationInterface>(
        command: DeclaredFamilyCommandInterface<Declaration, FamilyFlags, Prepared>,
        // How a refusal ends the process, printing it and exiting 1 unless a test passes its own to read it.
        exitWithError: (message: string) => never = Process.exitWithError,
    ) {
        for(const flag of command.arguments.flags) {
            if(family.flags.some((familyFlag) => familyFlag.name === flag.name)) {
                throw new Error(`${command.arguments.subject} declares --${flag.name}, which its family already takes`);
            }
        }
        const ownFlags: Declaration['flags'] = command.arguments.flags;
        const declaration: CommandFamilyDeclarationType<Declaration, FamilyFlags> = {
            ...command.arguments,
            flags: [...ownFlags, ...family.flags],
        };
        return declaredCommand<CommandFamilyDeclarationType<Declaration, FamilyFlags>>(
            {
                ...command,
                arguments: declaration,
                run: async function(read, refuse) {
                    const prepared = await family.prepare({ flags: read.flags, positionals: read.positionals }, refuse);
                    await command.run(read, refuse, prepared);
                },
            },
            exitWithError,
        );
    };
}

/*
 * Runs the command line when the module calling this, named by its `import.meta.url`, is the program the process was
 * started to run, inside the bug boundary (system/process/ProcessBugBoundary.ts). A command that fails, the world
 * saying no, prints `Error: ` and its message and exits 1; one that hits a bug prints the bug with its stack and exits
 * BugExitCode, 70, so whoever ran it tells the two apart; one that refuses, through Process.exitWithError, has printed
 * why and exits with the refusal's code; and an error or rejection nothing caught anywhere else in the process ends it
 * the same way. Either way the process ends through Process.end, which stops the children it holds
 * and flushes its output first. Once it holds a child, `SIGINT` and `SIGTERM` end it through Process.end too
 * (system/process/ProcessStopSignals.ts), so a stopped command never leaves its children running. A command that
 * finishes or fails while a stop is under way leaves the ending to the stop, so the process ends once, with 130 or
 * 143; its failure, most often the work answering the stop, prints in plain words. A command line's file calls this as
 * it loads, so importing that file, to test it or to read its map, would otherwise read the importer's arguments and
 * run a verb; imported, it runs nothing.
 */
export function runCommandLineInterface(commandLineInterface: CommandLineInterface, moduleUrl: string): void {
    if(!Process.isEntryPoint(moduleUrl)) {
        return;
    }
    // A command prints and then often exits; blocking stdout and stderr is what lets process.exit
    // deliver everything printed before it through a pipe. See StandardStreams.
    blockStandardStreams();
    ProcessBugBoundaryInstallation.installOnce();
    // A command that starts a child answers Ctrl-C by stopping it; one that starts none keeps Node's instant ending.
    armProcessStopSignalsForHeldChildren();
    void commandLineInterface.run().then(
        function() {
            // Finished: the process ends as Node ends it, or as the stop under way ends it.
            return Process.stopping();
        },
        function(error: unknown) {
            const report = unhandledReport(error);
            const stopping = Process.stopping();
            // A refusal wrote its message before it was thrown, so it ends the process with its own code, printing
            // nothing more.
            if(report.kind === 'Refusal') {
                return stopping ?? Process.end(report.exitCode);
            }
            if(stopping !== undefined) {
                Log.error(report.text);
                return stopping;
            }
            // A failure keeps the line every command line has printed for one, `Error: ` and its message.
            Log.error(report.kind === 'Bug' ? report.text : `Error: ${report.text}`);
            return Process.end(report.exitCode);
        },
    );
}
