/*
 * Environment variables: the configuration a world hands the code by name. They are a capability, and
 * EnvironmentVariables is how code reaches them: EnvironmentVariables.get(name), EnvironmentVariables.all() and
 * EnvironmentVariables.set(name, value) ask currentEnvironmentVariables(), the variables runWithEnvironmentVariables
 * handed the work, or the entered environment's (see Environment.ts) outside every run. Each world provides what it
 * has, in environment-variables/:
 * - Node's and the test environment's, EnvironmentVariablesNativeAdapter.ts: this process's own variables, read as
 *   they are now and set in place, so a program it starts inherits them.
 * - A Cloudflare Worker's, EnvironmentVariablesCloudflareWorkerAdapter.ts: the Worker's variables and secrets, as
 *   OpenNext copies them in on the isolate's first request. They are the same for every request it serves, so setting
 *   one is refused.
 * - A page's, EnvironmentVariablesWebBrowserAdapter.ts: none. A build writes a page's variables into the code where it
 *   reads them by literal name, which a name asked at run time can't reach, so every name answers undefined and setting
 *   one is refused.
 * - A test's own, EnvironmentVariablesTestAdapter.ts: a dictionary the test hands in with runWithEnvironmentVariables.
 *
 * The variables a program needs to start are declared once at its entry, read once and typed:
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
 *
 * This module imports no adapter, so it loads in a browser and a Worker as it does in Node.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';

// The variables a program runs with, by name.
export type EnvironmentVariablesType = Readonly<Record<string, string | undefined>>;

// Environment variables as a world provides them.
export interface EnvironmentVariablesAdapterInterface {
    // One variable as it is now, or undefined when it isn't set.
    readonly get: (name: string) => string | undefined;
    // Every variable as it is now, read-only; copy it to change it.
    readonly all: () => EnvironmentVariablesType;
    // Sets one variable, or removes it when value is undefined. A world whose variables are fixed refuses, saying why.
    readonly set: (name: string, value: string | undefined) => void;
}

// Environment variables as callers reach them, the adapter in effect's own members.
export type EnvironmentVariablesInterface = EnvironmentVariablesAdapterInterface;

const environmentVariablesCapability = defineCapability<EnvironmentVariablesAdapterInterface>(
    'EnvironmentVariables',
    function(environment) {
        return environment.environmentVariables;
    },
);

// The variables this work was handed, the innermost when runs nest, or the entered environment's outside every run.
export function currentEnvironmentVariables(): EnvironmentVariablesAdapterInterface {
    return environmentVariablesCapability.currentAdapter();
}

// Runs work, and everything it awaits or schedules, with variables, answering what work answers.
export function runWithEnvironmentVariables<Result>(
    variables: EnvironmentVariablesAdapterInterface,
    work: () => Result,
): Result {
    return runWithEnvironment({ environmentVariables: variables }, work);
}

/**
 * The EnvironmentVariables capability: EnvironmentVariables.get(name), where code read `process.env.NAME`,
 * EnvironmentVariables.all(), where it read `process.env` whole, and EnvironmentVariables.set(name, value), where it
 * assigned or deleted one, each asking the variables in effect. A test case sets one through its context instead,
 * which puts it back when the case ends.
 *
 * @example
 * const home = EnvironmentVariables.get('HOME');
 */
export const EnvironmentVariables: EnvironmentVariablesInterface = {
    get: function(name) {
        return currentEnvironmentVariables().get(name);
    },
    all: function() {
        return currentEnvironmentVariables().all();
    },
    set: function(name, value) {
        currentEnvironmentVariables().set(name, value);
    },
};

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

// The variables the program had as it entered its environment, read the first time they are asked for.
export function environmentVariablesAtEntry(): EnvironmentVariablesType {
    variablesAtEntry ??= Object.freeze({ ...EnvironmentVariables.all() });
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
