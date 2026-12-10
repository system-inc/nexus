/*
 * Writing to standard error, the stream a command says what went wrong on: StandardError, one of the three standard
 * streams beside StandardInput and StandardOutput. A refusal, a warning or progress goes here, so a pipe reading
 * standard output carries only the answer.
 *
 * Standard error is a capability, as standard output is (see StandardOutput.ts): StandardError is what code calls, each
 * call asking currentStandardError(), the process's descriptor in Node's environment (StandardErrorNativeAdapter.ts), the
 * console in a page's or a Worker's. Its adapter provides what only a world can, and writeLine is built once over its
 * write, as StandardOutput's is.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';

// Standard error as a world provides it.
export interface StandardErrorAdapterInterface {
    // Writes text as UTF-8, or bytes as they are, with nothing added.
    readonly write: (content: string | Uint8Array) => void;
    // Writes values as console.error does, each after a space and a line feed after them all.
    readonly writeValues: (...values: unknown[]) => void;
    // Whether standard error is a terminal a person reads, rather than a pipe or a file.
    readonly isTerminal: () => boolean;
}

const standardErrors = defineCapability<StandardErrorAdapterInterface>('StandardError', function(environment) {
    return environment.standardError;
});

// The standard error this work was handed, the innermost when runs nest, or the entered environment's outside every
// run.
export function currentStandardError(): StandardErrorAdapterInterface {
    return standardErrors.currentAdapter();
}

// Runs work, and everything it awaits or schedules, writing errors to standardError, answering what work answers.
export function runWithStandardError<Result>(standardError: StandardErrorAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ standardError }, work);
}

// StandardError as callers reach it: its adapter's members, and writeLine built over write.
export interface StandardErrorInterface extends StandardErrorAdapterInterface {
    // Writes text and a line feed after it; with no text, an empty line.
    readonly writeLine: (text?: string) => void;
}

// StandardError as callers reach it: each call writes to, or asks after, the standard error in effect.
export const StandardError: StandardErrorInterface = {
    write: function(content) {
        currentStandardError().write(content);
    },
    writeLine: function(text = '') {
        currentStandardError().write(`${text}\n`);
    },
    writeValues: function(...values) {
        currentStandardError().writeValues(...values);
    },
    isTerminal: function() {
        return currentStandardError().isTerminal();
    },
};
