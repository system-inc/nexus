// One node in a command tree. A node with `run` is invocable; a node with only `subcommands` is a
// namespace the user drills into; a node with both is invocable and has deeper verbs beneath it.
export interface CommandLineInterfaceCommandInterface {
    description: string;
    usage?: string;
    subcommands?: Record<string, CommandLineInterfaceCommandInterface>;
    run?: (commandArguments: string[]) => Promise<void>;
}

export abstract class CommandLineInterface {
    // The human-facing title, shown as the help header ('AhraOS', 'Structure').
    abstract title: string;
    abstract commands: Record<string, CommandLineInterfaceCommandInterface>;

    /*
     * The command a user actually types, used to build every usage line.
     *
     * Three sources, in order: a subclass override, then the CommandLineInterfaceIdentifier
     * environment variable a launcher sets (which is how a sub-CLI learns it is reached as `a b`
     * rather than as `ab`), then the lowercased title for a CLI invoked directly.
     *
     * The indirection exists because the alternative is hardcoding one program's name in the base
     * class, which then prints that name in every other program's help and hands the user a command
     * that does not exist.
     */
    get identifier(): string {
        return process.env.CommandLineInterfaceIdentifier ?? this.title.toLowerCase();
    }

    async run(): Promise<void> {
        const commandLineArguments = process.argv.slice(2);
        const commandIdentifier = commandLineArguments[0] || '';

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

        // Find the command
        const command = this.commands[commandIdentifier];
        if(!command) {
            console.error(`Unknown command: ${commandIdentifier}`);
            this.showHelp();
            process.exit(1);
        }

        /*
         * `--help` or `-h` anywhere in the remaining arguments prints usage instead of routing into
         * run(), where the flag would be ignored at best and treated as data at worst. Detected
         * before subcommand dispatch, so `<binary> <command> <subcommand> --help` prints the
         * subcommand's usage rather than running it with --help as a positional.
         */
        const remainingArguments = commandLineArguments.slice(1);
        const wantsHelp = remainingArguments.includes('--help') || remainingArguments.includes('-h');

        const subcommandName = commandLineArguments[1];
        const subcommand = subcommandName ? command.subcommands?.[subcommandName] : undefined;

        if(wantsHelp) {
            const target = subcommand ?? command;
            const targetName = subcommand ? `${commandIdentifier} ${subcommandName}` : commandIdentifier;
            console.log('');
            console.log(`${targetName} — ${target.description}`);
            if(target.usage) {
                console.log(`Usage: ${this.identifier} ${targetName} ${target.usage}`);
            }
            if(!subcommand && command.subcommands) {
                console.log('');
                console.log('Subcommands:');
                for(const [subName, subCommandEntry] of Object.entries(command.subcommands)) {
                    const subUsage = subCommandEntry.usage ? ` ${subCommandEntry.usage}` : '';
                    console.log(`  ${subName}${subUsage}`.padEnd(40) + subCommandEntry.description);
                }
            }
            console.log('');
            return;
        }

        // Subcommand dispatch, only after we've confirmed the user isn't asking for help.
        if(subcommand?.run) {
            await subcommand.run(commandLineArguments.slice(2));
            return;
        }

        // Run the command
        if(command.run) {
            await command.run(remainingArguments);
            return;
        }

        // A command with subcommands but no default run is a namespace. Show ITS subcommand list
        // rather than the full parent help, which would list sibling commands the user was not
        // asking about.
        if(command.subcommands) {
            console.log('');
            console.log(`${this.title} ${commandIdentifier} — ${command.description}`);
            if(command.usage) {
                console.log(`Usage: ${this.identifier} ${commandIdentifier} ${command.usage}`);
            }
            console.log('');
            console.log('Subcommands:');
            for(const [subName, subCommand] of Object.entries(command.subcommands)) {
                const subUsage = subCommand.usage ? ` ${subCommand.usage}` : '';
                console.log(`  ${subName}${subUsage}`.padEnd(40) + subCommand.description);
            }
            console.log('');
            return;
        }

        console.error(`Usage: ${this.identifier} ${commandIdentifier} <subcommand>`);
        this.showHelp();
        process.exit(1);
    }

    showHelp(): void {
        const lines: string[] = [];
        lines.push('');
        lines.push(this.title);
        lines.push('');
        lines.push('Commands:');

        for(const [name, command] of Object.entries(this.commands)) {
            const usage = command.usage ? ` ${command.usage}` : '';
            lines.push(`  ${name}${usage}`.padEnd(40) + command.description);

            // Only inline subcommands when the parent also has its own run(). A pure-namespace
            // command (subcommands but no run) is a category; the user drills into it to see the
            // list, which keeps the parent help readable when categories are large.
            if(command.subcommands && command.run) {
                for(const [subName, subCommand] of Object.entries(command.subcommands)) {
                    const subUsage = subCommand.usage ? ` ${subCommand.usage}` : '';
                    lines.push(`  ${name} ${subName}${subUsage}`.padEnd(40) + subCommand.description);
                }
            }
        }

        lines.push('');
        lines.push(`Per-command help: ${this.identifier} <command> --help`);
        lines.push('');
        console.log(lines.join('\n'));
    }

    // Print a value as indented JSON, for the `--json` shape most CLIs grow
    protected printJson(data: unknown): void {
        console.log(JSON.stringify(data, null, 2));
    }
}

// Instantiate and run, with top-level error handling so a rejected promise surfaces as a readable
// line and a non-zero status rather than an unhandled-rejection trace.
export function runCommandLineInterface(commandLineInterface: CommandLineInterface): void {
    commandLineInterface.run().catch(function (error: unknown) {
        console.error('Error:', error instanceof Error ? error.message : String(error));
        process.exit(1);
    });
}
