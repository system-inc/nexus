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
): ValueType | undefined {
    if(value === undefined || value === '') return fallback;
    const lowercaseValue = value.toLowerCase();
    const validValue = validValues.find(function(candidate) {
        return candidate.toLowerCase() === lowercaseValue;
    });
    if(validValue === undefined) {
        exitProcessWithError(`Unknown ${argumentName} ${value}. Valid values: ${validValues.join(', ')}`);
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
