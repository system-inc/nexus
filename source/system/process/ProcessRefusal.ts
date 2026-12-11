/*
 * A refusal: the program saying no to what it was asked, a usage it doesn't take or work it can't do, once it has
 * written why. Process.exitWithError writes the message and throws one, so the code after it never runs, as it never
 * ran after an exit, and the process ends through Process.end, which stops the children it holds and flushes its output
 * first. What ends it is the boundary the refusal reaches: a command line's own (runCommandLineInterface, in
 * CommandLineInterface.ts), or the bug boundary (ProcessBugBoundary.ts) for a refusal nothing else caught. Neither
 * prints it again or calls it a bug, since its message is already written.
 *
 * A catch that takes everything sees a refusal too, so one around code that may refuse hands it on with
 * rethrowIfRefusal, as it hands a bug on with rethrowIfBug. A refusal is read by its `processRefusal` field, never by
 * instanceof, so one made in another realm reads the same, as isBug reads a bug.
 */

/**
 * The refusal Process.exitWithError throws once it has written the message: the message, and the code the process ends
 * with.
 *
 * @example
 * if(isProcessRefusal(error)) return Process.end(error.exitCode);
 */
export class ProcessRefusalError extends Error {
    // How isProcessRefusal knows this class from any other, in this realm or another.
    readonly processRefusal = true;

    // The code the process ends with. A field, not a constructor parameter property, so Node's type stripping loads it.
    readonly exitCode: number;

    constructor(message: string, exitCode: number) {
        super(message);
        this.name = 'ProcessRefusalError';
        this.exitCode = exitCode;
    }
}

// Whether a thrown value is a refusal, one whose `processRefusal` field is true and that carries an exit code.
export function isProcessRefusal(value: unknown): value is ProcessRefusalError {
    return (
        Error.isError(value) &&
        'processRefusal' in value &&
        value.processRefusal === true &&
        'exitCode' in value &&
        typeof value.exitCode === 'number'
    );
}

/**
 * A call at the top of a catch around code that may refuse, after rethrowIfBug: a refusal goes on up to the boundary
 * that ends the process, the same error and not a new one, and any other value comes back for the catch to handle.
 *
 * @example
 * catch(error) {
 *     rethrowIfBug(error);
 *     rethrowIfRefusal(error);
 *     Log.error(`the import failed: ${errorMessage(error)}`);
 * }
 */
export function rethrowIfRefusal(error: unknown): void {
    if(isProcessRefusal(error)) {
        throw error;
    }
}
