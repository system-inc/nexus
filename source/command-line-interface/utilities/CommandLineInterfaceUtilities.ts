// Dependencies - Utilities
import { exitProcessWithError } from '../../utilities/process/Process';

// Reads a flag's value in either `--flag value` or `--flag=value` form.
export function commandArgumentFlagValue(commandArguments: string[], flag: string): string | undefined {
    const equalsForm = commandArguments.find(function (argument) {
        return argument.startsWith(flag + '=');
    });
    if(equalsForm) return equalsForm.slice(flag.length + 1);
    const index = commandArguments.indexOf(flag);
    if(index === -1) return undefined;
    return commandArguments[index + 1];
}

// Everything that is not a flag or a flag's value, so a verb can take `<recipient> <message...>`
// while still honoring --from and friends. `valueFlags` names the flags that consume a next token.
export function commandArgumentPositionalValues(commandArguments: string[], valueFlags: string[]): string[] {
    const positionals: string[] = [];
    let flagsEnded = false;
    for(let index = 0; index < commandArguments.length; index++) {
        const argument = commandArguments[index]!;
        // The sentinel itself is consumed, and every token after it is body even if it looks like a flag
        if(!flagsEnded && argument === '--') {
            flagsEnded = true;
            continue;
        }
        if(!flagsEnded && argument.startsWith('--')) {
            // `--flag=value` carries its own value; a bare `--flag` takes the next token
            if(!argument.includes('=') && valueFlags.includes(argument)) index += 1;
            continue;
        }
        positionals.push(argument);
    }
    return positionals;
}

/*
 * Rejects a leading `--flag` the verb does not know, guarding against silent flag-swallow.
 *
 * Without this, commandArgumentPositionalValues drops an unrecognized flag and lets its value fall
 * through into the positionals, so a fat-fingered `--text-file /tmp/x.md` becomes literal message
 * body and is delivered with zero signal.
 *
 * Scanning stops at the first bare `--`, since everything after the sentinel is body. A message that
 * must start with `--` passes it after the sentinel or via --body-file. Call this before
 * commandArgumentPositionalValues, and list every flag the verb accepts in `knownFlags`.
 */
export function rejectUnknownCommandArgumentFlags(
    commandArguments: string[],
    knownFlags: string[],
    verb: string,
): void {
    for(const argument of commandArguments) {
        if(argument === '--') break;
        if(!argument.startsWith('--')) continue;
        // Split a `--flag=value` down to the flag name before matching
        const flagName = argument.includes('=') ? argument.slice(0, argument.indexOf('=')) : argument;
        if(knownFlags.includes(flagName)) continue;
        exitProcessWithError(
            `${verb}: unknown flag '${flagName}' — valid flags: ${knownFlags.join(', ')}. ` +
                `(If this is meant as message text, pass the body via --body-file <path>, ` +
                `or put a bare -- before it to end flag parsing.)`,
        );
    }
}

// Resolves an enum value ignoring case and punctuation, so `message`, `tool-call`, and `toolcall`
// all land. Lets `--kind`, `--archetype` and friends accept any casing and fail loud on a miss.
export function resolveCommandArgumentEnumValue<EnumObject extends Record<string, string>>(
    enumObject: EnumObject,
    value: string | undefined,
): EnumObject[keyof EnumObject] | undefined {
    if(!value) return undefined;
    const normalized = value.replace(/[^a-z0-9]/gi, '').toLowerCase();
    for(const candidate of Object.values(enumObject)) {
        if(candidate.replace(/[^a-z0-9]/gi, '').toLowerCase() === normalized) {
            return candidate as EnumObject[keyof EnumObject];
        }
    }
    return undefined;
}
