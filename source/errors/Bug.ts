/*
 * Telling a bug from a failure. A failure is the world saying no: a file that isn't there, a server that didn't
 * answer, text that isn't what was asked for. A bug is the code being wrong: a broken claim (an AssertionError), a
 * value used as what it isn't (TypeError), a name that isn't there (ReferenceError), code that doesn't parse
 * (SyntaxError), a number out of the range the code meant to keep it in (RangeError), or an error of a class that
 * extends BugError. No catch means to handle a bug, so a catch that must take everything, a real boundary or a cleanup,
 * calls rethrowIfBug first and handles only what comes back. One whose job is to turn what it took into a result, a
 * runner's case or step, calls recordIfBug first, which hands a bug to its record. One with no caller to throw to,
 * where a rethrown bug would end a server or silence the rest of a fan-out, calls reportIfBug, which writes the bug.
 *
 * Some builtins throw these kinds for ordinary failures: the platform's fetch says a server it couldn't reach with a
 * TypeError, and JSON.parse says text that isn't JSON with a SyntaxError. Those are read through nexus's own calls,
 * Http.requestText and decodeJson, which answer them as values, so a catch never needs to take them.
 *
 * A kind is read by its name and a BugError by its `bug` field, never by instanceof, so an error made in another realm
 * (a vm context, a worker, a test runner's sandbox) is read the same as one made here, as isErrorNumberException reads
 * them.
 */

// The names of the error kinds that are bugs whatever threw them.
const bugNames: ReadonlySet<string> = new Set([
    'AssertionError',
    'TypeError',
    'ReferenceError',
    'SyntaxError',
    'RangeError',
]);

/**
 * An error that says the code is wrong, for a kind of bug that needs its own class. Extend it, and the error is a bug
 * wherever it is caught. A claim that something can't happen is Assert's, which throws an AssertionError, also a bug.
 *
 * @example
 * class SchemaDriftError extends BugError {}
 */
export class BugError extends Error {
    // How isBug knows this class from any other, in this realm or another.
    readonly bug = true;

    constructor(message: string) {
        super(message);
        this.name = new.target.name;
    }
}

/**
 * Whether a thrown value is a bug: an error of a bug's kind, or one whose `bug` field is true, as every BugError's is.
 * Anything else, an error or not, is a failure a catch may handle.
 */
export function isBug(value: unknown): boolean {
    if(!Error.isError(value)) {
        return false;
    }
    return bugNames.has(value.name) || ('bug' in value && value.bug === true);
}

/**
 * The first call in a catch that must take everything: a bug goes on up, the same error and not a new one, and any
 * other value comes back for the catch to handle.
 *
 * @example
 * catch(error) {
 *     rethrowIfBug(error);
 *     log(`one item failed: ${errorMessage(error)}`);
 * }
 */
export function rethrowIfBug(error: unknown): void {
    if(isBug(error)) {
        throw error;
    }
}

/**
 * The first call in a catch that must take everything and turns what it took into a result: a test runner's case, a
 * step runner's step, a collector of failed assertions, a stream that hands its error to its caller through `reject`.
 * There a bug is still the code being wrong, but the catch's job is to record it, so a bug is handed to record, as an
 * Error, and answers true for the catch to go on without handling it again. Any other value answers false, for the
 * catch to handle as the failure it is. record takes the bug as an Error so the result can say it crashed with a bug
 * rather than that it failed.
 *
 * @example
 * catch(error) {
 *     if(recordIfBug(error, reject)) return;
 *     reject(error);
 * }
 */
export function recordIfBug(error: unknown, record: (bug: Error) => void): boolean {
    if(!isBug(error) || !Error.isError(error)) {
        return false;
    }
    record(error);
    return true;
}

/*
 * Where reportIfBug writes a bug: the console's error stream, which a server's log and a browser's console both read.
 * It stays console rather than the StandardError capability because every pure module imports this file for isBug
 * and rethrowIfBug, and the capability would make each of them reach outside the program; reportIfBug moves to a module
 * of its own, where it can write through StandardError.
 */
function writeBugToConsole(text: string): void {
    console.error(text);
}

/**
 * The first call in a catch that must take everything and has no caller to throw to: a timer or interval callback in a
 * server every member runs on, one subscriber of many on a shared emit, or a loader that keeps one broken domain from
 * taking the rest down. There a rethrown bug would end the server or silence the rest, so a bug is written instead,
 * loudly, naming where and with its stack, and answers true for the catch to go on without reporting it again. Any
 * other value answers false, for the catch to report as the failure it is. Everywhere a caller can take it, a catch
 * opens with rethrowIfBug instead. It is recordIfBug whose record writes the bug.
 *
 * `write` is where the bug goes, the console's error stream unless a test hands its own.
 *
 * @example
 * catch(error) {
 *     if(reportIfBug(error, 'the claim sweep')) return;
 *     console.error(`the claim sweep failed: ${errorMessage(error)}`);
 * }
 */
export function reportIfBug(error: unknown, where: string, write: (text: string) => void = writeBugToConsole): boolean {
    return recordIfBug(error, function(bug) {
        // A bug's stack says where the code went wrong, which its message alone doesn't; an error with none gives its
        // name and message, as its stack's first line would.
        write(`bug in ${where}: ${bug.stack ?? `${bug.name}: ${bug.message}`}`);
    });
}
