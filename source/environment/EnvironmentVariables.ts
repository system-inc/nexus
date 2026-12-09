/*
 * The environment variables a program needs, declared once at its entry, read once and typed:
 *
 *     const variables = declareEnvironmentVariables({
 *         AHRA_PROJECT_ROOT: EnvironmentVariable.text(),
 *         PORT: EnvironmentVariable.integer().withDefault(3000),
 *         LOG_LEVEL: EnvironmentVariable.choice(['Quiet', 'Verbose']).optional(),
 *     });
 *
 * Every declared variable is read as the declaration runs, so a program missing one, or given one that isn't what it
 * takes, is refused at start, every such variable named in one message, rather than deep into its work when the path
 * that reads it finally runs. The values are read from the variables the program had when it entered its environment
 * (environmentVariablesAtEntry), so what a declaration reads is what the program started with, whatever later code
 * sets.
 */

// Dependencies - Nexus
import { currentProcess } from '@nexus/source/system/Process';

// The variables a program runs with, by name.
export type EnvironmentVariablesType = Readonly<Record<string, string | undefined>>;

// What reading one variable answers: its value, or that it is missing, or that its text isn't what it takes.
export type EnvironmentVariableReadType<Value> =
    | { readonly outcome: 'Read'; readonly value: Value }
    | { readonly outcome: 'Missing' }
    | { readonly outcome: 'Malformed' };

// How one declared variable is read: what it takes, said in a refusal, and how its text, or its absence, is read.
export interface EnvironmentVariableReaderInterface<Value> {
    // What the variable takes, as a refusal says it: 'a whole number'.
    readonly takes: string;
    readonly readText: (text: string) => EnvironmentVariableReadType<Value>;
    readonly readMissing: () => EnvironmentVariableReadType<Value>;
}

// One declared variable: how it is read, and the same variable optional or with a default.
export interface EnvironmentVariableInterface<Value> extends EnvironmentVariableReaderInterface<Value> {
    // The same variable, undefined when it isn't set.
    readonly optional: () => EnvironmentVariableInterface<Value | undefined>;
    // The same variable, value when it isn't set.
    readonly withDefault: (value: Value) => EnvironmentVariableInterface<Value>;
}

// A variable that takes what readText reads, and is refused when it isn't set.
function environmentVariable<Value>(
    takes: string,
    readText: (text: string) => EnvironmentVariableReadType<Value>,
    readMissing: () => EnvironmentVariableReadType<Value> = function() {
        return { outcome: 'Missing' };
    },
): EnvironmentVariableInterface<Value> {
    return {
        takes,
        readText,
        readMissing,
        optional: function() {
            return environmentVariable<Value | undefined>(takes, readText, function() {
                return { outcome: 'Read', value: undefined };
            });
        },
        withDefault: function(value) {
            return environmentVariable(takes, readText, function() {
                return { outcome: 'Read', value };
            });
        },
    };
}

// The kinds of variable a declaration takes.
export const EnvironmentVariable = {
    // Any text but the empty text, which a shell's `NAME=` leaves and which reads as not set.
    text: function(): EnvironmentVariableInterface<string> {
        return environmentVariable<string>('text', function(text) {
            return { outcome: 'Read', value: text };
        });
    },
    // A whole number, written in decimal digits with an optional minus sign.
    integer: function(): EnvironmentVariableInterface<number> {
        return environmentVariable<number>('a whole number', function(text) {
            const value = Number(text);
            return /^-?\d+$/u.test(text) && Number.isSafeInteger(value)
                ? { outcome: 'Read', value }
                : { outcome: 'Malformed' };
        });
    },
    // A yes or no, written `true` or `1` for yes and `false` or `0` for no.
    boolean: function(): EnvironmentVariableInterface<boolean> {
        return environmentVariable<boolean>('true, false, 1 or 0', function(text) {
            if(text === 'true' || text === '1') {
                return { outcome: 'Read', value: true };
            }
            if(text === 'false' || text === '0') {
                return { outcome: 'Read', value: false };
            }
            return { outcome: 'Malformed' };
        });
    },
    // One of the choices, written exactly.
    choice: function<Choice extends string>(choices: readonly Choice[]): EnvironmentVariableInterface<Choice> {
        return environmentVariable<Choice>(`one of ${choices.join(', ')}`, function(text) {
            const chosen = choices.find(function(choice) {
                return choice === text;
            });
            return chosen === undefined ? { outcome: 'Malformed' } : { outcome: 'Read', value: chosen };
        });
    },
    // An absolute URL, as the URL parser reads one.
    url: function(): EnvironmentVariableInterface<URL> {
        return environmentVariable<URL>('an absolute URL', function(text) {
            return URL.canParse(text) ? { outcome: 'Read', value: new URL(text) } : { outcome: 'Malformed' };
        });
    },
};

// What a declaration reads: each declared name typed by its variable's value.
export type EnvironmentVariablesDeclaredType<
    Declarations extends Record<string, EnvironmentVariableReaderInterface<unknown>>,
> = {
    readonly [Name in keyof Declarations]: Declarations[Name] extends EnvironmentVariableReaderInterface<infer Value>
        ? Value
        : never;
};

// The variables the program had when it entered its environment, kept from the first time they are asked for.
let variablesAtEntry: EnvironmentVariablesType | undefined;

/*
 * The variables the program had as it entered its environment. EnterNodeEnvironment.ts reads them as it enters; a
 * program that reads them before entering any, until every entry enters one (#4pqzaac), has them read then.
 */
export function environmentVariablesAtEntry(): EnvironmentVariablesType {
    variablesAtEntry ??= Object.freeze({ ...currentProcess().environmentVariables() });
    return variablesAtEntry;
}

/*
 * Reads every declared variable from variables, the ones the program entered with unless a test hands its own, and
 * answers their values typed. Throws, naming every variable that is missing or isn't what it takes, so a program
 * declaring them at its entry is refused at start. An empty value reads as not set.
 */
export function declareEnvironmentVariables<
    Declarations extends Record<string, EnvironmentVariableReaderInterface<unknown>>,
>(
    declarations: Declarations,
    variables: EnvironmentVariablesType = environmentVariablesAtEntry(),
): EnvironmentVariablesDeclaredType<Declarations> {
    const values: Record<string, unknown> = {};
    const problems: string[] = [];
    for(const [name, variable] of Object.entries(declarations)) {
        const text = variables[name];
        const read = text === undefined || text === '' ? variable.readMissing() : variable.readText(text);
        if(read.outcome === 'Read') {
            values[name] = read.value;
        }
        else if(read.outcome === 'Missing') {
            problems.push(`${name} isn't set, and it takes ${variable.takes}`);
        }
        else {
            // The value itself is left out, since a variable often holds a secret and a refusal is printed.
            problems.push(`${name} isn't ${variable.takes}`);
        }
    }
    if(problems.length > 0) {
        throw new Error(`the program can't start: ${problems.join('; ')}`);
    }
    // Each declared name was read into values above, or refused, so values holds every one with its declared type.
    return Object.freeze(values) as EnvironmentVariablesDeclaredType<Declarations>;
}
