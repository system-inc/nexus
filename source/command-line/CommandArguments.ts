/*
 * Command Arguments
 *
 * How a command reads its arguments: against what it declares. A command declares its flags and positionals once,
 * with declareCommandArguments. readCommandArguments reads argv against that declaration and answers either a typed
 * read or a refusal, refuseCommandArguments ends the process on a refusal, and commandArgumentsUsage and
 * commandArgumentsHelp write the usage line and the help from the same declaration, so what a command takes, what it
 * refuses and what its help says can never disagree.
 *
 * The vocabulary, stated once so the rest of the file can rely on it:
 *
 *   argument    any token in argv, whatever its role
 *   flag        a `--`-prefixed named argument, such as `--days`, or its one-letter short name, such as `-d`
 *   positional  an argument whose meaning comes from where it sits
 *
 * "Option" is deliberately absent. It is a fuzzy synonym for flag, and this
 * codebase already spends it on generic config bags such as `DailiesOptions`, so
 * reusing it here would make the CLI-specific thing indistinguishable from any
 * other settings object. Every exported name below is spelled in the three terms
 * above, so a reader can tell from the name alone which part of argv it reads.
 *
 * A flag that takes a value is given as `--days 7` or `--days=7`, and one with a short name as `-d 7` or `-d=7` too.
 * The = form is how a value that starts with a dash or looks like a flag is given.
 *
 * resolveCommandArgumentEnumValue, at the end, matches a typed word to one value of an enum object regardless of case
 * and punctuation, for the commands that read an enum by its value rather than through a declared Choice flag.
 *
 * Design goals:
 *   - Zero npm dependencies. Only `node:*` and native browser-style globals.
 *   - Platform-agnostic. No hard-coded account keys, no mention of any brand.
 *   - Strict TypeScript. Narrow return types so CLI handlers stay tiny.
 */

// Dependencies - Nexus
import { Json } from '@nexus/source/serialization/Json';
import { editDistance } from '@nexus/source/text/String';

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
    /*
     * One letter the flag may also be given by, matched with case: 'e' is given as `-e Production` or `-e=Production`,
     * read as the long form is. Never 'h', which the command line keeps for help. The read, the usage line and every
     * refusal name the flag by its long name alone.
     */
    readonly shortName?: string;
    // What the flag does, in a line, for the help text.
    readonly help: string;
    readonly takes: CommandArgumentFlagTakesType;
    // The values a 'Choice' takes, matched without regard to case and read as spelled here.
    readonly choices?: readonly string[];
    // How usage names the value, as <path>; the kind names it when absent.
    readonly valueName?: string;
    /*
     * What the flag reads as when left out, written as it would read: a number for 'Number' and 'Integer', one of the
     * choices as spelled for 'Choice'. The help says it. A run can't tell a default from the same value typed, so a
     * command that must know declares none.
     */
    readonly default?: string | number;
    // The flag must be given; a repeatable one at least once.
    readonly required?: boolean;
    /*
     * Why a required flag is required, said in its refusal after "since": `base logs live needs --environment <name>,
     * since logs from the wrong environment look exactly like logs from the right one`.
     */
    readonly requiredBecause?: string;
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
    /*
     * The flags this one needs beside it, by name: given, it is refused unless each of them is given too. A default
     * never counts as given, or a defaulted flag would satisfy every need on it.
     */
    readonly needs?: readonly string[];
    // Why this flag needs the flags in `needs`, said in its refusal after "since", as a reason it is required is.
    readonly needsBecause?: string;
    /*
     * Flags of which this one needs at least one beside it, by name: `['before', 'after']` refuses --ids-from given
     * without either. A default never counts as given, as with `needs`.
     */
    readonly needsOneOf?: readonly string[];
    // Why this flag needs one of the flags in `needsOneOf`, said in its refusal after "since".
    readonly needsOneOfBecause?: string;
    // The flags this one can't be given with, by name. Declared on either flag of a pair, it is checked both ways.
    readonly excludes?: readonly string[];
    // Why this flag can't be given with the flags in `excludes`, said in the refusal of a pair given together.
    readonly excludesBecause?: string;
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
    // Why a required positional is required, said in its refusal after "since", as a required flag's is.
    readonly requiredBecause?: string;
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

// A group of flags, by name, with why the group holds, said in its refusal after "since".
export interface CommandArgumentFlagGroupInterface {
    readonly flags: readonly string[];
    readonly because: string;
}

// A group of flags a declaration relates: their names alone, or their names with why.
export type CommandArgumentFlagGroupType = readonly string[] | CommandArgumentFlagGroupInterface;

// Everything a command declares it takes, which is everything it reads and everything its help says.
export interface CommandArgumentsDeclarationInterface {
    // The command as a person types it, `ahra x post`, which every refusal and usage line begins with.
    readonly subject: string;
    readonly flags: readonly CommandArgumentFlagDeclarationInterface[];
    readonly positionals?: readonly CommandArgumentPositionalDeclarationInterface[];
    /*
     * Groups of flags, by name, of which at least one must be given. With `excludes` between them it says exactly one:
     * `[['env', 'file']]` with --env excluding --file.
     */
    readonly needsOneOf?: readonly CommandArgumentFlagGroupType[];
    /*
     * Groups of flags, by name, of which at most one may be given, said once in the help rather than on each row as
     * `excludes` is. Beside a `needsOneOf` group of the same names it says exactly one. A group of either kind may be
     * written with why it holds, said in its refusal after "since":
     * `{ flags: ['liquid', 'semi', 'illiquid'], because: 'each picks one liquidity' }`.
     */
    readonly atMostOneOf?: readonly CommandArgumentFlagGroupType[];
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
// flag whose value is optional as true when given alone, and any other as its value, which is its default when left
// out, or undefined where it declares none.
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
                : Flag extends { readonly default: string | number }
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

// A flag's short name: one letter, matched with case.
const shortNamePattern = /^[A-Za-z]$/u;

/*
 * An argument shaped like a short flag: a dash and one letter, alone or with its value after `=`. One naming a declared
 * short is a flag wherever it stands, as a long flag is; one naming none is read as any argument starting with a dash.
 * Letters run together (`-abc`, `-eProduction`) are never a short flag, since each could be read several ways.
 */
const shortShapedPattern = /^-[A-Za-z](=|$)/u;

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

/*
 * What is wrong with a value flag's default, said after its name, or undefined when nothing is: it must read as the flag
 * would, and only a flag that reads as one value, left out without a person meaning anything by it, may have one.
 */
function commandArgumentFlagDefaultProblem(flag: CommandArgumentFlagDeclarationInterface): string | undefined {
    if(flag.default === undefined) return undefined;
    if(flag.required === true) return 'a default and required, so its default could never be read';
    if(flag.repeatable === true)
        return "a default, which a repeatable flag can't have, since left out it reads as none";
    if(flag.valueOptional === true) {
        return "a default, which a flag whose value may be left off can't have, since left out and given alone would be two absences";
    }
    if(flag.secret === true) return "a default, which a secret flag can't have, since its help would print it";
    switch(flag.takes) {
        case 'Integer':
            return typeof flag.default === 'number' && Number.isSafeInteger(flag.default)
                ? undefined
                : "a default that isn't a whole number";
        case 'Number':
            return typeof flag.default === 'number' && Number.isFinite(flag.default)
                ? undefined
                : "a default that isn't a number";
        case 'Choice':
            return typeof flag.default === 'string' && (flag.choices ?? []).includes(flag.default)
                ? undefined
                : "a default that isn't one of its choices as spelled";
        case 'Text':
            if(typeof flag.default !== 'string') return "a default that isn't text";
            return flag.default === '' && flag.emptyAllowed !== true
                ? 'an empty default, which only a flag allowing an empty value has'
                : undefined;
        case 'Nothing':
            // A switch with a default is refused before its default is read
            return undefined;
    }
}

// What is wrong with one flag's declaration, said after its name, or undefined when nothing is.
function commandArgumentFlagDeclarationProblem(flag: CommandArgumentFlagDeclarationInterface): string | undefined {
    if(flag.takes === 'Nothing') {
        const valueOnly = (
            [
                ['choices', flag.choices],
                ['valueName', flag.valueName],
                ['default', flag.default],
                ['required', flag.required],
                ['requiredBecause', flag.requiredBecause],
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
    if(flag.requiredBecause !== undefined) {
        if(flag.required !== true) return "a reason it is required, and it isn't required";
        if(flag.requiredBecause === '') return 'an empty reason it is required';
    }
    return commandArgumentFlagDefaultProblem(flag);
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
    if(positional.requiredBecause !== undefined) {
        if(positional.optional === true || minimum === 0) return 'a reason it is required, and it may be left out';
        if(positional.requiredBecause === '') return 'an empty reason it is required';
    }
    return undefined;
}

// The names a group of flags holds, whether it was declared bare or with why.
function flagGroupNames(group: CommandArgumentFlagGroupType): readonly string[] {
    return 'flags' in group ? group.flags : group;
}

// Why a group of flags holds, or undefined for a group declared bare.
function flagGroupReason(group: CommandArgumentFlagGroupType): string | undefined {
    return 'flags' in group ? group.because : undefined;
}

// Flag names as a person reads them in a sentence: `--env`, `--env and --file`, `--a, --b or --c`.
function joinedFlagNames(names: readonly string[], conjunction: 'and' | 'or'): string {
    const terms = names.map((name) => `--${name}`);
    const last = terms.pop();
    return terms.length === 0 ? (last ?? '') : `${terms.join(', ')} ${conjunction} ${last ?? ''}`;
}

/*
 * The first thing wrong with how a declaration's flags relate, said as a whole sentence, or undefined when nothing is:
 * a relation names flags the command takes, never the flag itself, never one twice, gives a reason only for a relation
 * it declares, never says the same exclusion twice, and never asks what no person could give, such as a flag that needs
 * one it excludes.
 */
function commandArgumentsRelationProblem(declaration: CommandArgumentsDeclarationInterface): string | undefined {
    const flagsByName = new Map(declaration.flags.map((flag) => [flag.name, flag]));
    // Each excluded pair, its names in order, so a pair declared from both sides is seen to be declared twice
    const excludedPairs = new Set<string>();
    // Each pair a group of at most one holds, to that group, so a flag needing another in its own group is seen
    const groupedPairs = new Map<string, readonly string[]>();
    const pairKey = function(first: string, second: string): string {
        return [first, second].sort().join(' ');
    };
    for(const flag of declaration.flags) {
        const relations = [
            ['needing', flag.needs ?? []],
            ['needing one of', flag.needsOneOf ?? []],
            ['excluding', flag.excludes ?? []],
        ] as const;
        for(const [relation, names] of relations) {
            for(const [index, name] of names.entries()) {
                if(!flagsByName.has(name)) {
                    return `${declaration.subject} declares --${flag.name} ${relation} ${Json.encode(name)}, a flag it doesn't take`;
                }
                if(name === flag.name) return `${declaration.subject} declares --${flag.name} ${relation} itself`;
                if(names.indexOf(name) !== index) {
                    return `${declaration.subject} declares --${flag.name} ${relation} --${name} twice`;
                }
            }
        }
        // Each reason, what it would be the reason for, and the relation it explains
        const reasons = [
            ['it needs flags beside it', 'it needs none', flag.needsBecause, flag.needs],
            ['it needs one of several flags beside it', 'it names none', flag.needsOneOfBecause, flag.needsOneOf],
            ["it can't be given with flags", 'it excludes none', flag.excludesBecause, flag.excludes],
        ] as const;
        for(const [reasonFor, relationAbsent, reason, names] of reasons) {
            if(reason === undefined) continue;
            if(names === undefined || names.length === 0) {
                return `${declaration.subject} declares --${flag.name} a reason ${reasonFor}, and ${relationAbsent}`;
            }
            if(reason === '') return `${declaration.subject} declares --${flag.name} an empty reason ${reasonFor}`;
        }
        if(flag.needsOneOf !== undefined) {
            const named = `${declaration.subject} declares --${flag.name} needing one of ${Json.encode(flag.needsOneOf)}`;
            if(flag.needsOneOf.length < 2) return `${named}, and a group holds two flags or more`;
            const alsoNeeded = flag.needsOneOf.find((name) => flag.needs?.includes(name) === true);
            if(alsoNeeded !== undefined) {
                return `${named} and needing --${alsoNeeded}, so the group always holds`;
            }
        }
        for(const name of flag.excludes ?? []) {
            const key = pairKey(flag.name, name);
            if(excludedPairs.has(key)) {
                return `${declaration.subject} declares --${flag.name} and --${name} excluding each other twice`;
            }
            excludedPairs.add(key);
            if(flag.required === true || flagsByName.get(name)?.required === true) {
                return `${declaration.subject} declares --${flag.name} excluding --${name}, and one of them is required, so the other could never be given`;
            }
        }
    }
    // What is wrong with a group of either kind on its own, said after its name, or undefined when nothing is
    const groupProblem = function(group: CommandArgumentFlagGroupType, requiredMeans: string): string | undefined {
        const names = flagGroupNames(group);
        if(names.length < 2) return 'and a group holds two flags or more';
        for(const [index, name] of names.entries()) {
            const flag = flagsByName.get(name);
            if(flag === undefined) return `naming ${Json.encode(name)}, a flag it doesn't take`;
            if(names.indexOf(name) !== index) return `naming --${name} twice`;
            if(flag.required === true) return `naming --${name}, which is required, so ${requiredMeans}`;
        }
        if(flagGroupReason(group) === '') return 'and an empty reason the group holds';
        return undefined;
    };
    for(const group of declaration.atMostOneOf ?? []) {
        const names = flagGroupNames(group);
        const named = `${declaration.subject} declares atMostOneOf ${Json.encode(names)}`;
        const problem = groupProblem(group, 'the others could never be given');
        if(problem !== undefined) return `${named}, ${problem}`;
        for(const [index, first] of names.entries()) {
            for(const second of names.slice(index + 1)) {
                const key = pairKey(first, second);
                if(excludedPairs.has(key) || groupedPairs.has(key)) {
                    return `${named}, holding --${first} and --${second}, which already exclude each other`;
                }
                groupedPairs.set(key, names);
            }
        }
    }
    for(const flag of declaration.flags) {
        for(const name of flag.needs ?? []) {
            if(excludedPairs.has(pairKey(flag.name, name))) {
                return `${declaration.subject} declares --${flag.name} needing --${name} and excluding it, so it could never be given`;
            }
            const group = groupedPairs.get(pairKey(flag.name, name));
            if(group !== undefined) {
                return `${declaration.subject} declares --${flag.name} needing --${name}, and atMostOneOf ${Json.encode(group)} holds both, so it could never be given`;
            }
        }
        for(const name of flag.needsOneOf ?? []) {
            if(excludedPairs.has(pairKey(flag.name, name))) {
                return `${declaration.subject} declares --${flag.name} needing one of --${name} and excluding it, so --${name} could never be the one beside it`;
            }
            const group = groupedPairs.get(pairKey(flag.name, name));
            if(group !== undefined) {
                return `${declaration.subject} declares --${flag.name} needing one of --${name}, and atMostOneOf ${Json.encode(group)} holds both, so --${name} could never be the one beside it`;
            }
        }
    }
    for(const group of declaration.needsOneOf ?? []) {
        const problem = groupProblem(group, 'the group always holds');
        if(problem !== undefined) {
            return `${declaration.subject} declares needsOneOf ${Json.encode(flagGroupNames(group))}, ${problem}`;
        }
    }
    return undefined;
}

// The first thing wrong with a declaration, or undefined when a person can call it.
function commandArgumentsDeclarationProblem(declaration: CommandArgumentsDeclarationInterface): string | undefined {
    const flagNames = new Set<string>();
    const shortNames = new Set<string>();
    for(const flag of declaration.flags) {
        if(!commandArgumentNamePattern.test(flag.name)) {
            return `${declaration.subject} declares a flag named ${Json.encode(flag.name)}, and a flag's name is small letters and digits joined by dashes, given without its leading dashes`;
        }
        if(flagNames.has(flag.name)) return `${declaration.subject} declares --${flag.name} twice`;
        flagNames.add(flag.name);
        const flagProblem = commandArgumentFlagDeclarationProblem(flag);
        if(flagProblem !== undefined) return `${declaration.subject} declares --${flag.name} ${flagProblem}`;
        if(flag.shortName !== undefined) {
            if(!shortNamePattern.test(flag.shortName)) {
                return `${declaration.subject} declares --${flag.name} the short name ${Json.encode(flag.shortName)}, and a short name is one letter`;
            }
            if(flag.shortName === 'h') {
                return `${declaration.subject} declares --${flag.name} the short name "h", which the command line keeps for help`;
            }
            if(shortNames.has(flag.shortName)) return `${declaration.subject} declares -${flag.shortName} twice`;
            shortNames.add(flag.shortName);
        }
    }
    const relationProblem = commandArgumentsRelationProblem(declaration);
    if(relationProblem !== undefined) return relationProblem;
    const positionalNames = new Set<string>();
    let optionalSeen = false;
    for(const [index, positional] of (declaration.positionals ?? []).entries()) {
        if(!commandArgumentNamePattern.test(positional.name)) {
            return `${declaration.subject} declares a positional named ${Json.encode(positional.name)}, and a positional's name is small letters and digits joined by dashes`;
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
        return `${declaration.subject} declares a pass-through named ${Json.encode(declaration.passThrough.name)}, and its name is small letters and digits joined by dashes`;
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

/*
 * What a flag's help row says it does: its help, then what it reads as when left out and how it relates to the other
 * flags, each in parentheses, an excluded pair on both its rows.
 */
function commandArgumentFlagHelp(
    declaration: CommandArgumentsDeclarationInterface,
    flag: CommandArgumentFlagDeclarationInterface,
): string {
    const notes: string[] = [];
    if(flag.default !== undefined) {
        notes.push(`(${flag.default === '' ? '""' : String(flag.default)} when left out)`);
    }
    if(flag.needs !== undefined && flag.needs.length > 0) notes.push(`(needs ${joinedFlagNames(flag.needs, 'and')})`);
    if(flag.needsOneOf !== undefined) notes.push(`(needs ${joinedFlagNames(flag.needsOneOf, 'or')})`);
    const excluded = [
        ...(flag.excludes ?? []),
        ...declaration.flags.filter((other) => other.excludes?.includes(flag.name) === true).map((other) => other.name),
    ];
    if(excluded.length > 0) notes.push(`(not with ${joinedFlagNames(excluded, 'or')})`);
    return [flag.help, ...notes].join(' ');
}

/*
 * A command's help: its usage line, then each positional, flag and pass-through with what it does, in two columns, then
 * each group of flags it needs one of, then each group it takes at most one of. Where any flag has a short name, each
 * flag's row begins with it, and a row without one is indented to keep the long names in a column.
 */
export function commandArgumentsHelp(declaration: CommandArgumentsDeclarationInterface): string {
    const shortNamed = declaration.flags.some((flag) => flag.shortName !== undefined);
    const shortTerm = function(flag: CommandArgumentFlagDeclarationInterface): string {
        if(!shortNamed) return '';
        return flag.shortName === undefined ? '    ' : `-${flag.shortName}, `;
    };
    const rows: [string, string][] = [
        ...(declaration.positionals ?? []).map((positional): [string, string] => [
            commandArgumentPositionalTerm(positional),
            positional.help,
        ]),
        ...declaration.flags.map((flag): [string, string] => [
            `${shortTerm(flag)}${commandArgumentFlagTerm(flag)}${flag.repeatable === true ? '...' : ''}`,
            commandArgumentFlagHelp(declaration, flag),
        ]),
    ];
    if(declaration.passThrough !== undefined) {
        rows.push([`-- <${declaration.passThrough.name}>...`, declaration.passThrough.help]);
    }
    const width = Math.max(0, ...rows.map(([term]) => term.length)) + 4;
    const lines = [`Usage: ${commandArgumentsUsageLine(declaration)}`];
    if(rows.length > 0) lines.push('');
    for(const [term, help] of rows) lines.push(`  ${term.padEnd(width)}${help}`.trimEnd());
    /*
     * A group of at most one and a group needing one, of the same names, say exactly one in a single line. A group's
     * reason is said in its refusal, as a required flag's is, and not here.
     */
    const needsOneOfGroups = (declaration.needsOneOf ?? []).map(flagGroupNames);
    const atMostOneOfGroups = (declaration.atMostOneOf ?? []).map(flagGroupNames);
    const sameNames = function(first: readonly string[], second: readonly string[]): boolean {
        return first.length === second.length && first.every((name) => second.includes(name));
    };
    const groupLines = [
        ...needsOneOfGroups.map((group) =>
            atMostOneOfGroups.some((other) => sameNames(group, other))
                ? `Needs exactly one of ${joinedFlagNames(group, 'or')}.`
                : `Needs ${joinedFlagNames(group, 'or')}.`,
        ),
        ...atMostOneOfGroups
            .filter((group) => !needsOneOfGroups.some((other) => sameNames(group, other)))
            .map((group) => `At most one of ${joinedFlagNames(group, 'or')}.`),
    ];
    if(groupLines.length > 0) lines.push('', ...groupLines);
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
 * `isFlag` says whether an argument is a flag the command reads as one, a declared short among them. `quotable` is false
 * for a command that keeps a secret, whose refusals quote nothing typed.
 */
function flagTextAfter(
    flag: CommandArgumentFlagDeclarationInterface,
    next: string | undefined,
    isFlag: (argument: string) => boolean,
    quotable: boolean,
): CommandArgumentFlagTextType {
    if(flag.valueOptional === true) return { text: undefined };
    if(next === undefined) return { refusal: `--${flag.name} needs a value` };
    if(next === '--' || isFlag(next)) {
        // A flag by its name alone, since whatever follows its `=` may be anything
        const named = quotable ? `the flag ${Json.encode(next.split('=')[0])}` : 'a flag';
        return {
            refusal: `--${flag.name} needs a value, and the next argument is ${named}; a value spelled like a flag is given as --${flag.name}=<value>`,
        };
    }
    const numberTaken = (flag.takes === 'Number' || flag.takes === 'Integer') && numberPattern.test(next);
    if(next.startsWith('-') && flag.dashAllowed !== true && !numberTaken) {
        const named = quotable ? ` ${Json.encode(next)}` : '';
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
    const given = quotable ? `, and was given ${Json.encode(text)}` : '';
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
        return quotable ? `the argument ${Json.encode(argument)}` : `its ${ordinal(index + 1)} argument`;
    };
    // The flag a short argument, `-e` or `-e=Production`, names, or undefined for an argument naming no declared short.
    const shortFlagOf = function(argument: string): CommandArgumentFlagDeclarationInterface | undefined {
        if(!shortShapedPattern.test(argument)) return undefined;
        return declaration.flags.find((flag) => flag.shortName === argument[1]);
    };
    const isFlag = function(argument: string): boolean {
        return flagShapedPattern.test(argument) || shortFlagOf(argument) !== undefined;
    };
    // Why an argument is required or a relation holds, said after its refusal, or nothing where none is declared.
    const because = function(reason: string | undefined): string {
        return reason === undefined ? '' : `, since ${reason}`;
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

        const shortFlag = flagsEnded ? undefined : shortFlagOf(argument);
        if(!flagsEnded && (shortFlag !== undefined || flagShapedPattern.test(argument))) {
            const equalsIndex = argument.indexOf('=');
            // A short is read as its long form from here on, so every refusal names the flag by its one name
            const name = shortFlag?.name ?? (equalsIndex < 0 ? argument.slice(2) : argument.slice(2, equalsIndex));
            const flag = shortFlag ?? declaration.flags.find((candidate) => candidate.name === name);
            // Only the name is quoted, since whatever follows `=` may be anything, and nothing where a secret is kept
            if(flag === undefined) {
                const named = quotable
                    ? `the flag ${Json.encode(`--${name}`)}`
                    : `its ${ordinal(index + 1)} argument, a flag it doesn't declare`;
                return refuse(`${declaration.subject} doesn't take ${named}`, closestFlagName(declaration, name));
            }
            const values = valuesByName.get(name) ?? [];
            if(flag.takes === 'Nothing') {
                if(equalsIndex >= 0) {
                    const given = quotable ? Json.encode(argument.slice(equalsIndex + 1)) : 'one';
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
                    : flagTextAfter(flag, commandArguments[index + 1], isFlag, quotable);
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
                        ? `--${name} ${Json.encode(given.text)} was given twice`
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
                        ? `${declaration.subject} needs <${positional.name}>${because(positional.requiredBecause)}`
                        : `${declaration.subject} needs at least ${String(minimum)} <${positional.name}>${because(positional.requiredBecause)}`,
                );
            }
            positionals[positional.name] = taken;
            continue;
        }
        const taken = positionalValues[index];
        if(taken === undefined && positional.optional !== true) {
            return refuse(`${declaration.subject} needs <${positional.name}>${because(positional.requiredBecause)}`);
        }
        positionals[positional.name] = taken;
    }

    const flags: Record<string, CommandArgumentFlagAnyValueType> = {};
    for(const flag of declaration.flags) {
        const values = valuesByName.get(flag.name) ?? [];
        if(flag.required === true && values.length === 0) {
            return refuse(
                `${declaration.subject} needs ${commandArgumentFlagTerm(flag)}${because(flag.requiredBecause)}`,
            );
        }
        if(flag.takes === 'Nothing') {
            flags[flag.name] = values.length > 0;
        }
        else if(flag.repeatable === true) {
            // A repeatable flag never reads as given alone, which only a flag whose value is optional can be
            flags[flag.name] = values.filter((value) => value !== true);
        }
        else {
            flags[flag.name] = values[0] ?? flag.default;
        }
    }

    if(declaration.passThrough?.required === true && (!passThroughGiven || passThrough.length === 0)) {
        return refuse(`${declaration.subject} needs <${declaration.passThrough.name}>, given after --`);
    }

    // How the flags relate is about the whole set given, so it is checked once every argument was read on its own
    const given = function(name: string): boolean {
        return (valuesByName.get(name) ?? []).length > 0;
    };
    for(const flag of declaration.flags) {
        if(!given(flag.name)) continue;
        const missing = (flag.needs ?? []).find((name) => !given(name));
        if(missing !== undefined) {
            return refuse(`--${flag.name} needs --${missing} beside it${because(flag.needsBecause)}`);
        }
        if(flag.needsOneOf !== undefined && !flag.needsOneOf.some(given)) {
            return refuse(
                `--${flag.name} needs ${joinedFlagNames(flag.needsOneOf, 'or')} beside it${because(flag.needsOneOfBecause)}`,
            );
        }
        const excluded = (flag.excludes ?? []).find(given);
        if(excluded !== undefined) {
            return refuse(`--${flag.name} and --${excluded} can't be given together${because(flag.excludesBecause)}`);
        }
    }
    for(const group of declaration.atMostOneOf ?? []) {
        const givenOfGroup = flagGroupNames(group).filter(given);
        if(givenOfGroup.length > 1) {
            return refuse(
                `${joinedFlagNames(givenOfGroup, 'and')} can't be given together${because(flagGroupReason(group))}`,
            );
        }
    }
    for(const group of declaration.needsOneOf ?? []) {
        const names = flagGroupNames(group);
        if(!names.some(given)) {
            return refuse(
                `${declaration.subject} needs ${joinedFlagNames(names, 'or')}${because(flagGroupReason(group))}`,
            );
        }
    }
    return { outcome: 'Read', flags, positionals, passThrough };
}

/*
 * Reads arguments against what a command declares, for a command that must never act on an argument it misread.
 *
 * - A flag-shaped argument (two dashes and a letter) is always a flag, and one the command doesn't declare is refused,
 *   with the declared flag it most likely meant. A declared short (`-e`, `-e=Production`) is that flag, read as its
 *   long form is, wherever it stands before a bare `--`; a dash and a letter naming no declared short is read as any
 *   argument starting with a dash.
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
 * - A flag left out reads as its default where it declares one.
 * - Once every argument was read on its own, how the flags relate is checked, in declaration order: each given flag's
 *   needs, the flags it needs one of and its excludes, then each group of which at most one may be given, then each
 *   group it needs one of. A default never counts as given. A relation that declares why says so after "since".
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
