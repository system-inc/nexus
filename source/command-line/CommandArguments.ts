/*
 * Command Arguments
 *
 * Canonical helpers for parsing and extracting CLI arguments, used by every
 * platform module's `*CommandLineInterface.ts`. Each platform module used to
 * carry its own copy with an identical surface and subtle variations. This file
 * is the single source of truth.
 *
 * The vocabulary, stated once so the rest of the file can rely on it:
 *
 *   argument    any token in argv, whatever its role
 *   flag        a `--`-prefixed named argument, such as `--days`
 *   positional  an argument whose meaning comes from where it sits
 *
 * "Option" is deliberately absent. It is a fuzzy synonym for flag, and this
 * codebase already spends it on generic config bags such as `DailiesOptions`, so
 * reusing it here would make the CLI-specific thing indistinguishable from any
 * other settings object. Every exported name below is spelled in the three terms
 * above, so a reader can tell from the name alone which part of argv it reads.
 *
 * Two functions here look alike and are not. `booleanFlag` reads what the flag
 * carried, so `--key false` and `--key=0` resolve to false. `flagPresent` asks
 * only whether the flag appeared at all, and whatever it carried is irrelevant.
 * Reach for `flagPresent` when the flag is a switch, and for `booleanFlag` when
 * the caller must be able to pass an explicit false.
 *
 * Two readers live here. `readCommandArguments`, under "Reading against declarations", is how a command reads its
 * arguments: against what the command declares, answering either a typed read or a refusal. `commandArgumentFlags`
 * with its accessors and the direct readers after them read flags without knowing which exist, for the commands not
 * yet declaring theirs.
 *
 * Canonical flag syntax is space-separated: `--days 7`. The `--days=7` form
 * still parses so older invocations do not crash, but it is not taught or
 * documented anywhere.
 *
 * Design goals:
 *   - Zero npm dependencies. Only `node:*` and native browser-style globals.
 *   - Platform-agnostic. No hard-coded account keys, no mention of any brand.
 *   - Strict TypeScript. Narrow return types so CLI handlers stay tiny.
 */

// Dependencies - Nexus
import { parseJson } from '@nexus/source/structured-text/json/Json';
import { exitProcessWithError } from '@nexus/source/system/Process';
import { editDistance } from '@nexus/source/text/String';

/**
 * The canonical shape of a parsed flag bag.
 *
 * Keys are flag names (the text after `--`).
 * Values are:
 *   - `string` for a flag that carried a value (`--key value` or `--key=value`)
 *   - `boolean true` for a bare `--key` flag with nothing to consume
 *   - `PendingCommandArgumentFlagValueType` for a bare `--key` that had a
 *     following token which may or may not belong to it. The reading accessor
 *     decides. See `commandArgumentFlags` for why the decision is deferred.
 */
export type CommandArgumentFlagsType = Record<string, string | boolean | PendingCommandArgumentFlagValueType>;

/**
 * A `--flag` followed by a token that could be either the flag's value or a
 * standalone positional. Parsing cannot tell these apart without a schema, so
 * the ambiguity is carried in the bag and resolved by whichever accessor reads
 * the key. Value-readers claim `candidateValue`; presence-readers ignore it and
 * leave the token to `commandArgumentPositionals`.
 */
export type PendingCommandArgumentFlagValueType = {
    pendingCommandArgumentFlagValue: true;
    // The token immediately after the flag, still unclaimed.
    candidateValue: string;
    // Index of `candidateValue` in the original argument array, so positional
    // extraction can identify the exact token rather than matching by text.
    candidateIndex: number;
};

// Narrows a flag bag value to the deferred-decision case.
function isPendingCommandArgumentFlagValue(value: unknown): value is PendingCommandArgumentFlagValueType {
    return typeof value === 'object' && value !== null && 'pendingCommandArgumentFlagValue' in value;
}

/*
 * A token that follows a bare `--flag` is only a candidate value when it is not
 * itself a flag and not the `--` end-of-flags sentinel. Everything else,
 * including negative numbers, paths, and quoted strings that begin with a dash,
 * is treated as a candidate and resolved by the accessor rather than guessed at
 * here from its shape.
 */
function isCandidateFlagValue(argument: string | undefined): argument is string {
    if(argument === undefined) return false;
    if(argument === '--') return false;
    return !argument.startsWith('--');
}

const claimsByFlagBag = new WeakMap<CommandArgumentFlagsType, CommandArgumentClaimsType>();

// Argument parsing

/**
 * Parses a raw argv-style argument array into a flag bag.
 *
 * Accepts:
 *   - `--key value` → `{ key: 'value' }` once a value-reader claims it
 *   - `--key=value` → `{ key: 'value' }`
 *   - `--flag`      → `{ flag: true }`
 *
 * A bare `--flag` followed by a plain token is genuinely ambiguous: `--days 7`
 * means the flag takes 7, while `--dry-run "hello"` means the flag takes nothing
 * and "hello" is a positional. Nothing about the token's shape distinguishes
 * these, so the caller names its boolean flags in `booleanFlagNames` and every
 * other flag takes the following token. Guessing from shape is what this
 * replaces: a positional that is a negative number, a path, or a quoted string
 * beginning with a dash is handled by the declaration, not by inference.
 *
 * Names in `booleanFlagNames` are bare, without the leading dashes: pass
 * `'dry-run'`, not `'--dry-run'`. The bag is keyed the same way, so a declaration
 * and the later read spell the flag identically.
 *
 * A flag named here never consumes a following token no matter what that token
 * looks like. A flag not named here consumes the next token unless that token is
 * itself a flag or the `--` sentinel, in which case the flag reads as `true`.
 *
 * Everything after a bare `--` sentinel is positional and is never parsed as a
 * flag. Use `commandArgumentPositionals` to recover positionals from the same
 * input.
 */
export function commandArgumentFlags(
    commandArguments: string[],
    booleanFlagNames: readonly string[] = [],
): CommandArgumentFlagsType {
    const parsed: CommandArgumentFlagsType = {};
    const claims: CommandArgumentClaimsType = {
        claimedIndexes: new Set<number>(),
        flagNameByCandidateIndex: new Map<number, string>(),
    };
    claimsByFlagBag.set(parsed, claims);

    for(const [index, argument] of commandArguments.entries()) {
        // Everything past the sentinel is positional, so flag parsing stops here
        if(argument === '--') break;
        if(!argument.startsWith('--')) continue;

        const equalsIndex = argument.indexOf('=');
        if(equalsIndex > -1) {
            parsed[argument.substring(2, equalsIndex)] = argument.substring(equalsIndex + 1);
            continue;
        }

        const flagName = argument.substring(2);
        const nextArgument = commandArguments[index + 1];
        // A declared boolean flag never consumes the next token, whatever it looks like
        if(booleanFlagNames.includes(flagName)) {
            parsed[flagName] = true;
            continue;
        }
        if(isCandidateFlagValue(nextArgument)) {
            parsed[flagName] = {
                pendingCommandArgumentFlagValue: true,
                candidateValue: nextArgument,
                candidateIndex: index + 1,
            };
            claims.claimedIndexes.add(index + 1);
            claims.flagNameByCandidateIndex.set(index + 1, flagName);
        }
        else {
            parsed[flagName] = true;
        }
    }
    return parsed;
}

/**
 * Returns every argument that is not a `--` flag, for a verb that reads no flags
 * at all and therefore has no flag bag to consult.
 *
 * A verb that parses flags must use `commandArgumentPositionals` and pass its
 * bag: nothing here can tell that `--limit 5` consumed the "5", so calling this
 * from a flag-reading verb hands back a positional that was really a flag's
 * value.
 */
export function positionalArgumentsWithoutFlags(commandArguments: string[]): string[] {
    const positionals: string[] = [];
    let flagsEnded = false;
    for(const argument of commandArguments) {
        // The sentinel is consumed, and every token after it is positional
        if(!flagsEnded && argument === '--') {
            flagsEnded = true;
            continue;
        }
        if(!flagsEnded && argument.startsWith('--')) continue;
        positionals.push(argument);
    }
    return positionals;
}

/*
 * Bookkeeping for which candidate tokens belong to a flag rather than to the
 * positionals.
 *
 * A candidate starts out claimed by its flag, and a presence-reading accessor
 * releases it. Recording releases on the bag instead of resolving them when a
 * reader happens to run is what makes the outcome independent of read order: a
 * verb that reads its positionals on the line right after `commandArgumentFlags`,
 * as most do, sees the same list as one that reads them last.
 */
type CommandArgumentClaimsType = {
    // Indexes of candidate tokens still attributed to their flag
    claimedIndexes: Set<number>;
    // Flag name for each candidate index, so a release can find its token
    flagNameByCandidateIndex: Map<number, string>;
};

function claimedCandidateIndexes(flags: CommandArgumentFlagsType): Set<number> {
    return claimsByFlagBag.get(flags)?.claimedIndexes ?? new Set<number>();
}

/**
 * Returns every argument that is not a `--` flag or a flag's value, preserving
 * order.
 *
 * `flags` is the bag `commandArgumentFlags` returned for this same argument
 * array, and it is required rather than optional on purpose. Without it this
 * function cannot know which tokens a flag already consumed, so `--limit 5` would
 * put "5" back into the positionals and a verb doing `positionals.join(' ')`
 * would silently act on the wrong input. An optional parameter whose absence
 * produces a quietly wrong answer is the same defect this module exists to
 * remove, so the mistake is made unrepresentable instead of merely discouraged.
 *
 * A token sitting immediately after a bare `--flag` is treated as that flag's
 * value and excluded, unless a presence-reading accessor released it. Releases
 * are recorded on the bag rather than applied when this runs, so the result does
 * not depend on whether the verb reads positionals before or after its flags.
 *
 * Use `positionalArgumentsWithoutFlags` for a verb that takes no flags at all.
 */
export function commandArgumentPositionals(commandArguments: string[], flags: CommandArgumentFlagsType): string[] {
    // A candidate token belongs to its flag unless a presence reader released it
    const claimedIndexes = claimedCandidateIndexes(flags);

    const positionals: string[] = [];
    let flagsEnded = false;
    for(const [index, argument] of commandArguments.entries()) {
        // The sentinel is consumed, and every token after it is positional
        if(!flagsEnded && argument === '--') {
            flagsEnded = true;
            continue;
        }
        if(!flagsEnded && argument.startsWith('--')) continue;
        if(!flagsEnded && claimedIndexes.has(index)) continue;
        positionals.push(argument);
    }
    return positionals;
}

/*
 * Resolves a key for a value-reading accessor. The candidate token is already
 * attributed to this flag, so the pending wrapper is simply unwrapped.
 */
function claimFlagValue(flags: CommandArgumentFlagsType, key: string): string | boolean | undefined {
    const value = flags[key];
    if(!isPendingCommandArgumentFlagValue(value)) return value;
    return value.candidateValue;
}

/*
 * Resolves a key for a presence-reading accessor.
 *
 * The flag reads as a bare `true` and its candidate token is released back to
 * the positionals. This is what keeps `--dry-run "hello world"` from swallowing
 * the message body, and it is driven by the accessor the call site chose rather
 * than by the shape of the token.
 */
function readFlagWithoutClaiming(flags: CommandArgumentFlagsType, key: string): string | boolean | undefined {
    const value = flags[key];
    if(!isPendingCommandArgumentFlagValue(value)) return value;
    claimsByFlagBag.get(flags)?.claimedIndexes.delete(value.candidateIndex);
    return true;
}

// Typed flag extraction

/*
 * Reads a string flag. Returns `fallback` (or `undefined`) if the key is missing, if the underlying
 * value is a bare boolean flag rather than a string, or if the value is empty: an empty flag is no
 * flag, so `--name=` reads the same as leaving `--name` out, as it already does for requiredStringFlag.
 */
export function stringFlag(flags: CommandArgumentFlagsType, key: string, fallback?: string): string | undefined {
    const value = claimFlagValue(flags, key);
    return typeof value === 'string' && value !== '' ? value : fallback;
}

/**
 * Reads a required string flag. Throws a descriptive error if missing.
 * Use this for values a command cannot run without.
 */
export function requiredStringFlag(flags: CommandArgumentFlagsType, key: string): string {
    const value = stringFlag(flags, key);
    if(!value) throw new Error(`Missing required --${key} <value>`);
    return value;
}

/**
 * Reads an optional string flag that must carry a value whenever it appears. Returns `undefined` when
 * the flag is left out, and throws a descriptive error when it is given bare or empty.
 *
 * Use this for a flag a command can run without but cannot act on half-given: a bare `--cpc` as the
 * last argument means the operator meant to set a bid and lost the amount, which `stringFlag` would
 * read as no flag at all and the command would run without it.
 */
export function optionalStringFlag(flags: CommandArgumentFlagsType, key: string): string | undefined {
    const value = stringFlag(flags, key);
    if(value === undefined && Object.hasOwn(flags, key)) {
        throw new Error(`--${key} was given without a value, pass --${key} <value>`);
    }
    return value;
}

/**
 * Reads a number flag, falling back to `fallback` when the key is missing,
 * not a string, or not a finite number.
 */
export function numberFlag(flags: CommandArgumentFlagsType, key: string, fallback: number): number {
    const raw = claimFlagValue(flags, key);
    if(typeof raw !== 'string') return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Reads an optional number flag. Returns `undefined` when missing or
 * unparseable, rather than a default. Use when "not specified" is meaningful.
 */
export function optionalNumberFlag(flags: CommandArgumentFlagsType, key: string): number | undefined {
    const raw = claimFlagValue(flags, key);
    if(typeof raw !== 'string') return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Reads what a boolean flag carried. Accepts `true/false`, `1/0`, `yes/no`
 * case-sensitive. A bare `--flag` resolves to `true`. Anything else falls back.
 *
 * Use this when the caller must be able to pass an explicit false, written as
 * `--flag=false`. When only presence matters, reach for `flagPresent` instead.
 *
 * A following token is never consumed, so this cannot swallow a positional.
 */
export function booleanFlag(flags: CommandArgumentFlagsType, key: string, fallback = false): boolean {
    const raw = readFlagWithoutClaiming(flags, key);
    if(typeof raw === 'boolean') return raw;
    if(raw === 'true' || raw === '1' || raw === 'yes') return true;
    if(raw === 'false' || raw === '0' || raw === 'no') return false;
    return fallback;
}

/**
 * Presence-only flag check. Returns `true` only when the flag was supplied at
 * all (either as a bare `--flag` or as `--flag=<any>`), `false` otherwise.
 *
 * Use this instead of `booleanFlag` when a command cares only about "was this
 * switch present?" and not about parsing truthy/falsy strings. Because any value
 * reads as present, `--flag=false` is true here and false under `booleanFlag`.
 *
 * A following token is never consumed, so this cannot swallow a positional.
 */
export function flagPresent(flags: CommandArgumentFlagsType, key: string): boolean {
    const raw = readFlagWithoutClaiming(flags, key);
    return raw === true || typeof raw === 'string';
}

/**
 * Parses a JSON-valued flag. Returns `undefined` when missing.
 * Throws with a helpful error if the value is present but not valid JSON.
 *
 * Used for complex CLI inputs (targeting specs, ad creatives, etc.) where
 * the caller passes a JSON blob as a single `--key '{"...":"..."}'` argument.
 *
 * The result is `unknown` because the operator typed it: valid JSON says nothing about its shape, so the
 * caller checks the shape it needs.
 */
export function jsonFlag(flags: CommandArgumentFlagsType, key: string): unknown {
    const raw = claimFlagValue(flags, key);
    if(typeof raw !== 'string') return undefined;
    const flagParse = parseJson(raw, `--${key}`);
    if(flagParse.outcome === 'Invalid') {
        throw new Error(flagParse.message);
    }
    return flagParse.value;
}

// Account resolution

/**
 * Generic `--account <key>` resolver, parameterized by the platform's set of
 * valid account keys. Each platform defines its own `AccountKey` union and
 * passes the matching list of valid keys here.
 *
 * Usage:
 *   type StripeAccountKey = 'phi' | 'connected';
 *   const stripeAccountKeys = ['phi', 'connected'] as const;
 *   const account = accountFlag(flags, stripeAccountKeys, 'phi');
 *
 * Behavior:
 *   - No `--account` supplied → returns `fallback`.
 *   - Valid `--account <key>` → returns the key, narrowed to `AccountKeyType`.
 *   - Unknown `--account <key>` → throws with the full list of valid keys.
 */
export function accountFlag<AccountKeyType extends string>(
    flags: CommandArgumentFlagsType,
    validKeys: readonly AccountKeyType[],
    fallback: AccountKeyType,
): AccountKeyType {
    const raw = claimFlagValue(flags, 'account');
    if(typeof raw !== 'string' || raw.length === 0) return fallback;
    // The key is found in the list itself, so the result is one of them by construction
    const validKey = validKeys.find(function(candidate) {
        return candidate === raw;
    });
    if(validKey !== undefined) return validKey;
    throw new Error(`Unknown --account ${raw}. Valid values: ${validKeys.join(', ')}`);
}

// Choice resolution

/**
 * Narrows a command argument to one of a fixed set of values, for a flag or a positional whose type is
 * a literal union. It takes the value rather than a flag bag, so it serves whichever parser read the
 * argument, and `argumentName` is spelled the way the operator types it: `'--model'` for a flag,
 * `'rating'` for a positional.
 *
 * Usage:
 *   const qualities = ['Low', 'Medium', 'High'] as const;
 *   const quality = commandArgumentChoice('--quality', stringFlag(flags, 'quality'), qualities, 'High');
 *
 * Behavior:
 *   - Absent or empty value → returns `fallback`, or `undefined` when none is given.
 *   - A value matching one of `validValues` without regard to case → returns that value as listed, so
 *     `--quality high` reads as `'High'`.
 *   - Anything else → exits naming the valid values, rather than reaching an API as an unchecked string.
 *
 * The match comes from `validValues` itself, so the result is one of them by construction.
 */
export function commandArgumentChoice<const ValueType extends string>(
    argumentName: string,
    value: string | undefined,
    validValues: readonly ValueType[],
    fallback: ValueType,
    // How a refusal ends the process, printing it and exiting 1 unless a test passes its own to read it.
    exitWithError?: (message: string) => never,
): ValueType;
export function commandArgumentChoice<const ValueType extends string>(
    argumentName: string,
    value: string | undefined,
    validValues: readonly ValueType[],
): ValueType | undefined;
export function commandArgumentChoice<const ValueType extends string>(
    argumentName: string,
    value: string | undefined,
    validValues: readonly ValueType[],
    fallback?: ValueType,
    exitWithError: (message: string) => never = exitProcessWithError,
): ValueType | undefined {
    if(value === undefined || value === '') return fallback;
    const lowercaseValue = value.toLowerCase();
    const validValue = validValues.find(function(candidate) {
        return candidate.toLowerCase() === lowercaseValue;
    });
    if(validValue === undefined) {
        exitWithError(`Unknown ${argumentName} ${value}. Valid values: ${validValues.join(', ')}`);
    }
    return validValue;
}

// Direct argument-array readers

// Reads a flag's value in either `--flag value` or `--flag=value` form.
export function commandArgumentFlagValue(commandArguments: string[], flag: string): string | undefined {
    const equalsForm = commandArguments.find(function(argument) {
        return argument.startsWith(`${flag}=`);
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
    // An index loop, because the body advances `index` by hand to skip a bare flag's value and an
    // iterator would ignore that
    for(let index = 0; index < commandArguments.length; index++) {
        const argument = commandArguments[index];
        if(argument === undefined) continue;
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
 * The first `--flag` a verb does not know, or null when it knows every one: the reading
 * rejectUnknownCommandArgumentFlags exits on, for a verb that answers an unknown flag its own way
 * (an exit code of its own, its usage line) instead of exiting the process.
 *
 * Scanning stops at the first bare `--`, since everything after the sentinel is body. A word that
 * doesn't start with `--` is passed over, and a `--flag=value` is matched by its flag alone.
 */
export function unknownCommandArgumentFlag(commandArguments: string[], knownFlags: string[]): string | null {
    for(const argument of commandArguments) {
        if(argument === '--') return null;
        if(!argument.startsWith('--')) continue;
        // Split a `--flag=value` down to the flag name before matching
        const flagName = argument.includes('=') ? argument.slice(0, argument.indexOf('=')) : argument;
        if(!knownFlags.includes(flagName)) return flagName;
    }
    return null;
}

/*
 * Rejects a leading `--flag` the verb does not know, guarding against silent flag-swallow.
 *
 * Without this, commandArgumentPositionalValues drops an unrecognized flag and lets its value fall
 * through into the positionals, so a fat-fingered `--text-file /tmp/x.md` becomes literal message
 * body and is delivered with zero signal.
 *
 * The flag is read by unknownCommandArgumentFlag, so a message that must start with `--` passes it
 * after the sentinel or via --body-file. Call this before commandArgumentPositionalValues, and list
 * every flag the verb accepts in `knownFlags`.
 */
export function rejectUnknownCommandArgumentFlags(
    commandArguments: string[],
    knownFlags: string[],
    verb: string,
): void {
    const flagName = unknownCommandArgumentFlag(commandArguments, knownFlags);
    if(flagName === null) return;
    exitProcessWithError(
        `${verb}: unknown flag '${flagName}' — valid flags: ${knownFlags.join(', ')}. ` +
            `(If this is meant as message text, pass the body via --body-file <path>, ` +
            `or put a bare -- before it to end flag parsing.)`,
    );
}

// Reading against declarations

/*
 * What a flag takes after its name. 'Nothing' makes a switch, given as `--name` alone. Every other kind takes a value,
 * read as that kind: 'Text' as given, 'Number' and 'Integer' as numbers written in digits, and 'Choice' as one of the
 * flag's choices.
 */
export type CommandArgumentFlagTakesType = 'Nothing' | 'Text' | 'Number' | 'Integer' | 'Choice';

// One flag a command declares.
export interface CommandArgumentFlagDeclarationInterface {
    // Spelled bare, without its leading dashes: 'dry-run' is given as --dry-run.
    readonly name: string;
    // What the flag does, in a line, for the help text.
    readonly help: string;
    readonly takes: CommandArgumentFlagTakesType;
    // The values a 'Choice' takes, matched without regard to case and read as spelled here.
    readonly choices?: readonly string[];
    // How usage names the value, as <path>; the kind names it when absent.
    readonly valueName?: string;
    // The flag must be given; a repeatable one at least once.
    readonly required?: boolean;
    // The flag may be given more than once, its values read in the order given, each value once.
    readonly repeatable?: boolean;
    /*
     * The flag may be given alone, reading as true, or with its value in the = form: `--out` or `--out=file.json`.
     * Given alone it never takes the word after it, which then reads as whatever it is, so `--out notes` can't be
     * read two ways.
     */
    readonly valueOptional?: boolean;
    // A 'Text' flag may be given an empty value, read as '', for a flag where empty means to clear what it names.
    readonly emptyAllowed?: boolean;
    // The value is free text, so the argument after the flag is taken even when it starts with a dash.
    readonly dashAllowed?: boolean;
    /*
     * The value is never quoted back. A secret given in the wrong place could be any argument, so a command that
     * declares one quotes nothing a person typed in its refusals but a declared flag's name.
     */
    readonly secret?: boolean;
}

// One positional a command declares, in the order the command takes them.
export interface CommandArgumentPositionalDeclarationInterface {
    // How usage names it, as <name>, and its key in the read.
    readonly name: string;
    // What it is, in a line, for the help text.
    readonly help: string;
    // What it takes, read as a flag's value of that kind is: 'Text' when absent.
    readonly takes?: Exclude<CommandArgumentFlagTakesType, 'Nothing'>;
    // The values a 'Choice' takes, matched without regard to case and read as spelled here.
    readonly choices?: readonly string[];
    // It may be left out. Only positionals after the last required one may be.
    readonly optional?: boolean;
    // It takes every positional left, as a list. Only the last positional may be variadic.
    readonly variadic?: boolean;
    // The fewest and the most a variadic positional takes: at least one unless it is optional, and no most.
    readonly minimum?: number;
    readonly maximum?: number;
    // A 'Text' positional may be given empty, read as '', for a command where empty means none.
    readonly emptyAllowed?: boolean;
    /*
     * It may start with a dash, as free text such as "-5 degrees" may. A flag-shaped argument is still a flag. One
     * taking a number takes a negative number without this.
     */
    readonly dashAllowed?: boolean;
    // It is never quoted back, and as with a secret flag, the command's refusals quote nothing a person typed.
    readonly secret?: boolean;
}

// What a command hands on to another after a bare `--`.
export interface CommandArgumentPassThroughDeclarationInterface {
    // How usage names it, as -- <name>...
    readonly name: string;
    readonly help: string;
    // A `--` with at least one argument after it must be given.
    readonly required?: boolean;
}

// Everything a command declares it takes, which is everything it reads and everything its help says.
export interface CommandArgumentsDeclarationInterface {
    // The command as a person types it, `ahra x post`, which every refusal and usage line begins with.
    readonly subject: string;
    readonly flags: readonly CommandArgumentFlagDeclarationInterface[];
    readonly positionals?: readonly CommandArgumentPositionalDeclarationInterface[];
    // Absent for a command that hands nothing on, which then refuses a bare `--` unless its last positional is free
    // text, where `--` ends the flags.
    readonly passThrough?: CommandArgumentPassThroughDeclarationInterface;
}

// Any value a flag reads as, for a declaration whose names are only known as it runs.
export type CommandArgumentFlagAnyValueType = boolean | string | number | readonly (string | number)[] | undefined;

// Any value a positional reads as, for a declaration whose names are only known as it runs.
export type CommandArgumentPositionalAnyValueType = string | number | readonly (string | number)[] | undefined;

// One value as its declaration's kind reads it, before repetition and absence, for a flag and a positional alike.
type CommandArgumentSingleValueType<Declared> = Declared extends { readonly takes: 'Number' | 'Integer' }
    ? number
    : Declared extends { readonly takes: 'Choice'; readonly choices: readonly (infer Choice extends string)[] }
      ? Choice
      : string;

// What one declared flag reads as: a switch as whether it was given, a repeatable flag as its values in order, a
// flag whose value is optional as true when given alone, and any other as its value, undefined when left out.
export type CommandArgumentFlagValueType<Flag extends CommandArgumentFlagDeclarationInterface> =
    string extends Flag['name']
        ? CommandArgumentFlagAnyValueType
        : Flag extends { readonly takes: 'Nothing' }
          ? boolean
          : Flag extends { readonly repeatable: true }
            ? readonly CommandArgumentSingleValueType<Flag>[]
            : Flag extends { readonly valueOptional: true }
              ? CommandArgumentSingleValueType<Flag> | true | undefined
              : Flag extends { readonly required: true }
                ? CommandArgumentSingleValueType<Flag>
                : CommandArgumentSingleValueType<Flag> | undefined;

// The flags a read holds, by name, each as its declaration reads.
export type CommandArgumentDeclaredFlagsType<Flags extends readonly CommandArgumentFlagDeclarationInterface[]> = {
    readonly [Flag in Flags[number] as Flag['name']]: CommandArgumentFlagValueType<Flag>;
};

// What one declared positional reads as: its kind, a variadic one as a list of it, an optional one undefined when left
// out.
export type CommandArgumentPositionalValueType<Positional extends CommandArgumentPositionalDeclarationInterface> =
    string extends Positional['name']
        ? CommandArgumentPositionalAnyValueType
        : Positional extends { readonly variadic: true }
          ? readonly CommandArgumentSingleValueType<Positional>[]
          : Positional extends { readonly optional: true }
            ? CommandArgumentSingleValueType<Positional> | undefined
            : CommandArgumentSingleValueType<Positional>;

// The positionals a read holds, by name.
export type CommandArgumentDeclaredPositionalsType<
    Positionals extends readonly CommandArgumentPositionalDeclarationInterface[] | undefined,
> = {
    readonly [
        Positional in NonNullable<Positionals>[number] as Positional['name']
    ]: CommandArgumentPositionalValueType<Positional>;
};

// Every argument read, each as its declaration reads it.
export type CommandArgumentsAcceptedType<Declaration extends CommandArgumentsDeclarationInterface> = {
    readonly outcome: 'Read';
    readonly flags: CommandArgumentDeclaredFlagsType<Declaration['flags']>;
    readonly positionals: CommandArgumentDeclaredPositionalsType<Declaration['positionals']>;
    // What came after a declared `--`, unread; empty when none was given.
    readonly passThrough: readonly string[];
};

// A refused read, which carries nothing read.
export type CommandArgumentsRefusedType = {
    readonly outcome: 'Refused';
    // What was refused, said in a sentence, then the usage line, which lists every flag taken.
    readonly problem: string;
};

/*
 * A read: either every argument read, or the first refused, never both. A refusal carries no flags, so a caller
 * can't act on what it read without first being told the read was refused.
 */
export type CommandArgumentsReadType<Declaration extends CommandArgumentsDeclarationInterface> =
    CommandArgumentsAcceptedType<Declaration> | CommandArgumentsRefusedType;

// One flag's value as given, before it is read as the flag's kind, or the sentence refusing it.
type CommandArgumentFlagTextType = { readonly text: string | undefined } | { readonly refusal: string };

// A read built against any declaration, before it is typed by the declaration it was built from.
type CommandArgumentsWideReadType =
    | {
          readonly outcome: 'Read';
          readonly flags: Readonly<Record<string, CommandArgumentFlagAnyValueType>>;
          readonly positionals: Readonly<Record<string, CommandArgumentPositionalAnyValueType>>;
          readonly passThrough: readonly string[];
      }
    | CommandArgumentsRefusedType;

// Declaring

// A flag's name and a positional's: small letters and digits, words joined by single dashes.
const commandArgumentNamePattern = /^[a-z0-9]+(-[a-z0-9]+)*$/u;

// An argument shaped like a flag: two dashes and a letter. Wherever it stands it is read as a flag, never as a value
// or a positional, so a misspelled switch is refused rather than taken as text.
const flagShapedPattern = /^--[A-Za-z]/u;

// A number written in digits, as a 'Number' flag takes it: no exponent, no hexadecimal, no spaces.
const numberPattern = /^-?\d+(\.\d+)?$/u;

const integerPattern = /^-?\d+$/u;

// The fewest a variadic positional takes: what it declares, and otherwise one unless it is optional.
function variadicMinimum(positional: CommandArgumentPositionalDeclarationInterface): number {
    return positional.minimum ?? (positional.optional === true ? 0 : 1);
}

/*
 * What is wrong with the kind a flag's value or a positional is declared to take, said after its name, or undefined
 * when nothing is: a choice needs choices, distinct without regard to case, and only text may be given empty.
 */
function commandArgumentKindDeclarationProblem(
    declared: { readonly choices?: readonly string[]; readonly emptyAllowed?: boolean },
    takes: CommandArgumentFlagTakesType,
    noun: 'flag' | 'positional',
): string | undefined {
    if(takes === 'Choice') {
        if(declared.choices === undefined || declared.choices.length === 0) return 'a choice with no choices';
        const lowercaseChoices = declared.choices.map((choice) => choice.toLowerCase());
        if(lowercaseChoices.includes('')) return 'a choice with an empty choice';
        if(new Set(lowercaseChoices).size !== lowercaseChoices.length) {
            return 'a choice whose choices repeat, without regard to case';
        }
    }
    else if(declared.choices !== undefined) {
        return `choices, which only a ${noun} taking a choice has`;
    }
    if(declared.emptyAllowed === true && takes !== 'Text') return `empty allowed, which only a ${noun} taking text has`;
    return undefined;
}

// What is wrong with one flag's declaration, said after its name, or undefined when nothing is.
function commandArgumentFlagDeclarationProblem(flag: CommandArgumentFlagDeclarationInterface): string | undefined {
    if(flag.takes === 'Nothing') {
        const valueOnly = (
            [
                ['choices', flag.choices],
                ['valueName', flag.valueName],
                ['required', flag.required],
                ['repeatable', flag.repeatable],
                ['valueOptional', flag.valueOptional],
                ['emptyAllowed', flag.emptyAllowed],
                ['dashAllowed', flag.dashAllowed],
                ['secret', flag.secret],
            ] as const
        ).find(([, value]) => value !== undefined && value !== false);
        if(valueOnly !== undefined) {
            return `a switch with ${valueOnly[0]}, which only a flag taking a value has`;
        }
        return undefined;
    }
    const kindProblem = commandArgumentKindDeclarationProblem(flag, flag.takes, 'flag');
    if(kindProblem !== undefined) return kindProblem;
    if(flag.valueOptional === true && (flag.required === true || flag.repeatable === true)) {
        return "a value that may be left off, which a required or repeatable flag can't have";
    }
    return undefined;
}

// What is wrong with one positional's declaration, said after its name, or undefined when nothing is.
function commandArgumentPositionalDeclarationProblem(
    positional: CommandArgumentPositionalDeclarationInterface,
    isLast: boolean,
    optionalSeen: boolean,
): string | undefined {
    const kindProblem = commandArgumentKindDeclarationProblem(positional, positional.takes ?? 'Text', 'positional');
    if(kindProblem !== undefined) return kindProblem;
    if(positional.variadic === true && !isLast) return 'variadic, and only its last positional may be';
    if(optionalSeen && positional.optional !== true && positional.minimum !== 0) {
        return 'required after an optional positional, so the two could not be told apart';
    }
    if(positional.variadic !== true && (positional.minimum !== undefined || positional.maximum !== undefined)) {
        return 'a fewest or a most, which only a variadic positional has';
    }
    if(positional.optional === true && positional.minimum !== undefined) {
        return 'optional and a fewest, so its fewest would say it twice';
    }
    const minimum = variadicMinimum(positional);
    if(!Number.isSafeInteger(minimum) || minimum < 0) return "a fewest that isn't a whole number of none or more";
    if(positional.maximum !== undefined && (!Number.isSafeInteger(positional.maximum) || positional.maximum < 1)) {
        return "a most that isn't a whole number of one or more";
    }
    if(positional.maximum !== undefined && positional.maximum < minimum) return 'a most below its fewest';
    return undefined;
}

// The first thing wrong with a declaration, or undefined when a person can call it.
function commandArgumentsDeclarationProblem(declaration: CommandArgumentsDeclarationInterface): string | undefined {
    const flagNames = new Set<string>();
    for(const flag of declaration.flags) {
        if(!commandArgumentNamePattern.test(flag.name)) {
            return `${declaration.subject} declares a flag named ${JSON.stringify(flag.name)}, and a flag's name is small letters and digits joined by dashes, given without its leading dashes`;
        }
        if(flagNames.has(flag.name)) return `${declaration.subject} declares --${flag.name} twice`;
        flagNames.add(flag.name);
        const flagProblem = commandArgumentFlagDeclarationProblem(flag);
        if(flagProblem !== undefined) return `${declaration.subject} declares --${flag.name} ${flagProblem}`;
    }
    const positionalNames = new Set<string>();
    let optionalSeen = false;
    for(const [index, positional] of (declaration.positionals ?? []).entries()) {
        if(!commandArgumentNamePattern.test(positional.name)) {
            return `${declaration.subject} declares a positional named ${JSON.stringify(positional.name)}, and a positional's name is small letters and digits joined by dashes`;
        }
        if(positionalNames.has(positional.name)) return `${declaration.subject} declares <${positional.name}> twice`;
        positionalNames.add(positional.name);
        const positionalProblem = commandArgumentPositionalDeclarationProblem(
            positional,
            index === (declaration.positionals?.length ?? 0) - 1,
            optionalSeen,
        );
        if(positionalProblem !== undefined) {
            return `${declaration.subject} declares <${positional.name}> ${positionalProblem}`;
        }
        optionalSeen ||= positional.optional === true;
    }
    if(declaration.passThrough !== undefined && !commandArgumentNamePattern.test(declaration.passThrough.name)) {
        return `${declaration.subject} declares a pass-through named ${JSON.stringify(declaration.passThrough.name)}, and its name is small letters and digits joined by dashes`;
    }
    return undefined;
}

/*
 * Checks a declaration and returns it, keeping the literal types a read is typed from. Call it where a command's
 * declaration is written, so a declaration no person could call fails as its module loads rather than on the run that
 * reads it. readCommandArguments checks every declaration it is given the same way.
 *
 * A declaration that can't be called is a mistake in the code, not in what a person typed, so it throws.
 */
export function declareCommandArguments<const Declaration extends CommandArgumentsDeclarationInterface>(
    declaration: Declaration,
): Declaration {
    const problem = commandArgumentsDeclarationProblem(declaration);
    if(problem !== undefined) throw new Error(problem);
    return declaration;
}

// Help

// A flag as usage and help name it: `--dry-run`, `--note <text>`, `--quality Low|High`, `--out[=<path>]`.
function commandArgumentFlagTerm(flag: CommandArgumentFlagDeclarationInterface): string {
    if(flag.takes === 'Nothing') return `--${flag.name}`;
    const value =
        flag.valueName === undefined && flag.takes === 'Choice'
            ? (flag.choices ?? []).join('|')
            : `<${flag.valueName ?? flag.takes.toLowerCase()}>`;
    return flag.valueOptional === true ? `--${flag.name}[=${value}]` : `--${flag.name} ${value}`;
}

// A positional as usage and help name it: `<account>`, or `<words>...` for a variadic one.
function commandArgumentPositionalTerm(positional: CommandArgumentPositionalDeclarationInterface): string {
    return positional.variadic === true ? `<${positional.name}>...` : `<${positional.name}>`;
}

/*
 * What a command takes, in one line after its name: positionals, then flags, then what it hands on. What may be left
 * out is in brackets, and what may repeat is followed by `...`. Usable as a CommandLineInterface command's `usage`.
 */
export function commandArgumentsUsage(declaration: CommandArgumentsDeclarationInterface): string {
    const terms: string[] = [];
    for(const positional of declaration.positionals ?? []) {
        const term = commandArgumentPositionalTerm(positional);
        const leftOut =
            positional.optional === true || (positional.variadic === true && variadicMinimum(positional) === 0);
        terms.push(leftOut ? `[${term}]` : term);
    }
    for(const flag of declaration.flags) {
        const term = commandArgumentFlagTerm(flag);
        terms.push(`${flag.required === true ? term : `[${term}]`}${flag.repeatable === true ? '...' : ''}`);
    }
    if(declaration.passThrough !== undefined) {
        const term = `-- <${declaration.passThrough.name}>...`;
        terms.push(declaration.passThrough.required === true ? term : `[${term}]`);
    }
    return terms.join(' ');
}

// The usage line a refusal ends with and the help begins with: `Usage: post <account> [--dry-run]`.
function commandArgumentsUsageLine(declaration: CommandArgumentsDeclarationInterface): string {
    const usage = commandArgumentsUsage(declaration);
    return usage === '' ? declaration.subject : `${declaration.subject} ${usage}`;
}

// A command's help: its usage line, then each positional, flag and pass-through with what it does, in two columns.
export function commandArgumentsHelp(declaration: CommandArgumentsDeclarationInterface): string {
    const rows: [string, string][] = [
        ...(declaration.positionals ?? []).map((positional): [string, string] => [
            commandArgumentPositionalTerm(positional),
            positional.help,
        ]),
        ...declaration.flags.map((flag): [string, string] => [
            `${commandArgumentFlagTerm(flag)}${flag.repeatable === true ? '...' : ''}`,
            flag.help,
        ]),
    ];
    if(declaration.passThrough !== undefined) {
        rows.push([`-- <${declaration.passThrough.name}>...`, declaration.passThrough.help]);
    }
    const width = Math.max(0, ...rows.map(([term]) => term.length)) + 4;
    const lines = [`Usage: ${commandArgumentsUsageLine(declaration)}`];
    if(rows.length > 0) lines.push('');
    for(const [term, help] of rows) lines.push(`  ${term.padEnd(width)}${help}`.trimEnd());
    return lines.join('\n');
}

// Reading

// A count as an ordinal: 1st, 2nd, 3rd, 4th, 11th, 21st.
function ordinal(count: number): string {
    const lastTwo = count % 100;
    if(lastTwo >= 11 && lastTwo <= 13) return `${String(count)}th`;
    const suffixes: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };
    return `${String(count)}${suffixes[count % 10] ?? 'th'}`;
}

/*
 * The declared flag a person most likely meant by a name the command doesn't take, or undefined when none is close:
 * one a letter or two away (one for a short name), or the only one the name begins.
 */
function closestFlagName(declaration: CommandArgumentsDeclarationInterface, name: string): string | undefined {
    const typed = name.toLowerCase();
    if(typed === '') return undefined;
    let closest: { name: string; distance: number } | undefined;
    for(const flag of declaration.flags) {
        const distance = editDistance(typed, flag.name);
        if(closest === undefined || distance < closest.distance) closest = { name: flag.name, distance };
    }
    const allowed = typed.length <= 4 ? 1 : 2;
    if(closest !== undefined && closest.distance <= allowed) return closest.name;
    const begun = declaration.flags.filter((flag) => flag.name.startsWith(typed));
    return begun.length === 1 ? begun[0]?.name : undefined;
}

// A refusal as a person reads it: the sentence, the flag it most likely meant, then the usage line naming every flag.
function commandArgumentsProblem(
    declaration: CommandArgumentsDeclarationInterface,
    sentence: string,
    suggestion: string | undefined,
): string {
    const meant = suggestion === undefined ? '' : ` Did you mean --${suggestion}?`;
    return `${sentence}.${meant} Usage: ${commandArgumentsUsageLine(declaration)}`;
}

/*
 * A refusal in the reader's own words, for what only the command can judge once the read is accepted: a flag that needs
 * another beside it, an amount that must be more than nothing. `sentence` says the problem without a closing period, and
 * the refusal ends with the usage line, as every refusal the reader makes does.
 */
export function refuseCommandArguments(
    declaration: CommandArgumentsDeclarationInterface,
    sentence: string,
): CommandArgumentsRefusedType {
    return { outcome: 'Refused', problem: commandArgumentsProblem(declaration, sentence, undefined) };
}

/*
 * The value a flag takes in the space form, from the argument after it: the argument as given, undefined for a flag
 * whose value is optional (given alone, it takes nothing), or a refusal. A flag-shaped argument or a bare `--` is
 * never a value, and one starting with a dash is only where the value is free text or a number the flag takes.
 * `quotable` is false for a command that keeps a secret, whose refusals quote nothing typed.
 */
function flagTextAfter(
    flag: CommandArgumentFlagDeclarationInterface,
    next: string | undefined,
    quotable: boolean,
): CommandArgumentFlagTextType {
    if(flag.valueOptional === true) return { text: undefined };
    if(next === undefined) return { refusal: `--${flag.name} needs a value` };
    if(next === '--' || flagShapedPattern.test(next)) {
        // A flag by its name alone, since whatever follows its `=` may be anything
        const named = quotable ? `the flag ${JSON.stringify(next.split('=')[0])}` : 'a flag';
        return {
            refusal: `--${flag.name} needs a value, and the next argument is ${named}; a value spelled like a flag is given as --${flag.name}=<value>`,
        };
    }
    const numberTaken = (flag.takes === 'Number' || flag.takes === 'Integer') && numberPattern.test(next);
    if(next.startsWith('-') && flag.dashAllowed !== true && !numberTaken) {
        const named = quotable ? ` ${JSON.stringify(next)}` : '';
        const form = quotable ? next : '<value>';
        return {
            refusal: `--${flag.name} needs a value, and the next argument${named} starts with a dash; give it as --${flag.name}=${form}`,
        };
    }
    return { text: next };
}

/*
 * A flag's value or a positional read as the kind it takes, or the sentence refusing it, which names it as `term`
 * (`--limit`, `<amount>`) and quotes the text only when `quotable`.
 */
function commandArgumentValue(
    declared: { readonly choices?: readonly string[]; readonly emptyAllowed?: boolean },
    takes: CommandArgumentFlagTakesType,
    term: string,
    text: string,
    quotable: boolean,
): string | number | { refusal: string } {
    const given = quotable ? `, and was given ${JSON.stringify(text)}` : '';
    if(text === '') {
        return declared.emptyAllowed === true ? '' : { refusal: `${term} was given an empty value` };
    }
    switch(takes) {
        case 'Integer': {
            const parsed = Number(text);
            return integerPattern.test(text) && Number.isSafeInteger(parsed)
                ? parsed
                : { refusal: `${term} takes a whole number${given}` };
        }
        case 'Number': {
            const parsed = Number(text);
            return numberPattern.test(text) && Number.isFinite(parsed)
                ? parsed
                : { refusal: `${term} takes a number${given}` };
        }
        case 'Choice': {
            const choices = declared.choices ?? [];
            const choice = choices.find((candidate) => candidate.toLowerCase() === text.toLowerCase());
            return choice ?? { refusal: `${term} takes one of ${choices.join(', ')}${given}` };
        }
        case 'Text':
        case 'Nothing':
            return text;
    }
}

// The positional the next positional argument fills, or undefined when the command takes no more.
function positionalDeclarationAt(
    positionals: readonly CommandArgumentPositionalDeclarationInterface[],
    filled: number,
): CommandArgumentPositionalDeclarationInterface | undefined {
    for(const [index, positional] of positionals.entries()) {
        if(positional.variadic === true) {
            const takenByIt = filled - index;
            return positional.maximum === undefined || takenByIt < positional.maximum ? positional : undefined;
        }
        if(index === filled) return positional;
    }
    return undefined;
}

// The read readCommandArguments answers, before it is typed by the declaration.
function readCommandArgumentsUntyped(
    commandArguments: readonly string[],
    declaration: CommandArgumentsDeclarationInterface,
): CommandArgumentsWideReadType {
    const positionalDeclarations = declaration.positionals ?? [];
    const refuse = function(sentence: string, suggestion?: string): CommandArgumentsWideReadType {
        return { outcome: 'Refused', problem: commandArgumentsProblem(declaration, sentence, suggestion) };
    };
    // A command that keeps a secret quotes nothing typed in a refusal, and names an argument by its place
    const quotable =
        !declaration.flags.some((flag) => flag.secret === true) &&
        !positionalDeclarations.some((positional) => positional.secret === true);
    const spelled = function(argument: string, index: number): string {
        return quotable ? `the argument ${JSON.stringify(argument)}` : `its ${ordinal(index + 1)} argument`;
    };

    const valuesByName = new Map<string, (string | number | true)[]>();
    const positionalValues: (string | number)[] = [];
    let passThrough: readonly string[] = [];
    let passThroughGiven = false;
    // Whether a bare `--` has ended the flags, after which every argument is a positional as given.
    let flagsEnded = false;
    // A command whose last positional is free text takes a bare `--` as the end of its flags, so free text may start
    // with dashes: `post -- --literal`.
    const lastPositional = positionalDeclarations.at(-1);
    const takesFreeText = lastPositional?.variadic === true && lastPositional.dashAllowed === true;

    for(let index = 0; index < commandArguments.length; index++) {
        const argument = commandArguments[index] ?? '';
        if(argument === '--' && !flagsEnded) {
            if(declaration.passThrough !== undefined) {
                passThrough = commandArguments.slice(index + 1);
                passThroughGiven = true;
                break;
            }
            if(!takesFreeText) {
                return refuse(
                    `${declaration.subject} doesn't take "--", since it hands nothing on to another command and takes no free text`,
                );
            }
            flagsEnded = true;
            continue;
        }

        if(!flagsEnded && flagShapedPattern.test(argument)) {
            const equalsIndex = argument.indexOf('=');
            const name = equalsIndex < 0 ? argument.slice(2) : argument.slice(2, equalsIndex);
            const flag = declaration.flags.find((candidate) => candidate.name === name);
            // Only the name is quoted, since whatever follows `=` may be anything, and nothing where a secret is kept
            if(flag === undefined) {
                const named = quotable
                    ? `the flag ${JSON.stringify(`--${name}`)}`
                    : `its ${ordinal(index + 1)} argument, a flag it doesn't declare`;
                return refuse(`${declaration.subject} doesn't take ${named}`, closestFlagName(declaration, name));
            }
            const values = valuesByName.get(name) ?? [];
            if(flag.takes === 'Nothing') {
                if(equalsIndex >= 0) {
                    const given = quotable ? JSON.stringify(argument.slice(equalsIndex + 1)) : 'one';
                    return refuse(`--${name} takes no value, and was given ${given}`);
                }
                if(values.length > 0) return refuse(`--${name} was given twice`);
                valuesByName.set(name, [true]);
                continue;
            }
            if(values.length > 0 && flag.repeatable !== true) return refuse(`--${name} was given twice`);
            const given: CommandArgumentFlagTextType =
                equalsIndex >= 0
                    ? { text: argument.slice(equalsIndex + 1) }
                    : flagTextAfter(flag, commandArguments[index + 1], quotable);
            if('refusal' in given) return refuse(given.refusal);
            if(given.text === undefined) {
                valuesByName.set(name, [true]);
                continue;
            }
            if(equalsIndex < 0) index++;
            const value = commandArgumentValue(flag, flag.takes, `--${name}`, given.text, quotable);
            if(typeof value === 'object') return refuse(value.refusal);
            if(values.includes(value)) {
                return refuse(
                    quotable
                        ? `--${name} ${JSON.stringify(given.text)} was given twice`
                        : `--${name} was given the same value twice`,
                );
            }
            valuesByName.set(name, [...values, value]);
            continue;
        }

        const positional = positionalDeclarationAt(positionalDeclarations, positionalValues.length);
        const takes = positional?.takes ?? 'Text';
        const numberTaken = (takes === 'Number' || takes === 'Integer') && numberPattern.test(argument);
        if(!flagsEnded && argument.startsWith('-') && positional?.dashAllowed !== true && !numberTaken) {
            return refuse(
                `${declaration.subject} doesn't take ${spelled(argument, index)}`,
                closestFlagName(declaration, argument.replace(/^-+/u, '')),
            );
        }
        if(positional === undefined) return refuse(`${declaration.subject} doesn't take ${spelled(argument, index)}`);
        if(argument === '' && positional.emptyAllowed !== true) {
            return refuse(`${declaration.subject} was given an empty argument`);
        }
        const value = commandArgumentValue(positional, takes, `<${positional.name}>`, argument, quotable);
        if(typeof value === 'object') return refuse(value.refusal);
        positionalValues.push(value);
    }

    const positionals: Record<string, CommandArgumentPositionalAnyValueType> = {};
    for(const [index, positional] of positionalDeclarations.entries()) {
        if(positional.variadic === true) {
            const taken = positionalValues.slice(index);
            const minimum = variadicMinimum(positional);
            if(taken.length < minimum) {
                return refuse(
                    minimum === 1
                        ? `${declaration.subject} needs <${positional.name}>`
                        : `${declaration.subject} needs at least ${String(minimum)} <${positional.name}>`,
                );
            }
            positionals[positional.name] = taken;
            continue;
        }
        const taken = positionalValues[index];
        if(taken === undefined && positional.optional !== true) {
            return refuse(`${declaration.subject} needs <${positional.name}>`);
        }
        positionals[positional.name] = taken;
    }

    const flags: Record<string, CommandArgumentFlagAnyValueType> = {};
    for(const flag of declaration.flags) {
        const values = valuesByName.get(flag.name) ?? [];
        if(flag.required === true && values.length === 0) {
            return refuse(`${declaration.subject} needs ${commandArgumentFlagTerm(flag)}`);
        }
        if(flag.takes === 'Nothing') {
            flags[flag.name] = values.length > 0;
        }
        else if(flag.repeatable === true) {
            // A repeatable flag never reads as given alone, which only a flag whose value is optional can be
            flags[flag.name] = values.filter((value) => value !== true);
        }
        else {
            flags[flag.name] = values[0];
        }
    }

    if(declaration.passThrough?.required === true && (!passThroughGiven || passThrough.length === 0)) {
        return refuse(`${declaration.subject} needs <${declaration.passThrough.name}>, given after --`);
    }
    return { outcome: 'Read', flags, positionals, passThrough };
}

/*
 * Reads arguments against what a command declares, for a command that must never act on an argument it misread.
 *
 * - A flag-shaped argument (two dashes and a letter) is always a flag, and one the command doesn't declare is refused,
 *   with the declared flag it most likely meant.
 * - A flag taking a value takes `--name value` or `--name=value`. In the space form the value is never a flag, so a
 *   forgotten value refuses rather than swallowing the switch after it: `--note --dry-run` is refused, and
 *   `--note=--dry-run` is how that text is given. Nor does the space form take a value starting with a dash, unless
 *   the flag's value is free text or it takes a number and the argument is one.
 * - A value is read as the flag's kind, and one that isn't that kind is refused, never read as absent.
 * - A flag given twice is refused, unless it is repeatable, where the same value twice is.
 * - A bare `--` hands everything after it on unread where the command declares a pass-through. Where its last
 *   positional is free text instead, `--` ends the flags, and every argument after it fills the positionals as given,
 *   so free text may start with dashes. Anywhere else it is refused.
 * - Positionals fill the declared ones in order. One starting with a dash is refused where the positional it would
 *   fill isn't free text, and an empty one always is.
 *
 * The first problem in argument order is the refusal, and the read then carries nothing else, so no caller can act on
 * flags read beside a problem. A secret is never quoted: a command that declares one quotes nothing a person typed
 * but a declared flag's name, and names an argument it refuses by its place, since a secret given in the wrong place
 * could be any of them. Nothing here exits the process: what a refusal does is the caller's.
 */
export function readCommandArguments<const Declaration extends CommandArgumentsDeclarationInterface>(
    commandArguments: readonly string[],
    declaration: Declaration,
): CommandArgumentsReadType<Declaration> {
    const declarationProblem = commandArgumentsDeclarationProblem(declaration);
    if(declarationProblem !== undefined) throw new Error(declarationProblem);
    const reading = readCommandArgumentsUntyped(commandArguments, declaration);
    if(reading.outcome === 'Refused') return reading;
    /*
     * The read was built by walking these same declarations, so each flag and positional holds the value its type
     * says. The compiler can't follow a walk over a generic declaration to the mapped type, which is why this is the
     * one place the two are joined.
     */
    return reading as CommandArgumentsReadType<Declaration>;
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
