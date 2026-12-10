// The shape every error takes as it crosses the wire, and the guard that recognizes it. One type for both directions:
// ErrorSerializer writes it from any thrown value, and a receiver such as HttpError or Base's BaseError reads it back.

// A JSON-serializable representation of an error.
export interface ErrorDataInterface {
    /**
     * The JavaScript constructor name, not the failure's identity.
     *
     * `Error.name` is inherited and cannot be removed, and it is what
     * `String(error)` and the first line of a stack trace read, so it is worth
     * carrying across the wire: a `TypeError` reads apart from a
     * `DatabaseError` on a row.
     *
     * It is not what a caller branches on. {@link identifier} is: a guard that
     * matched on `name` would be a second vocabulary naming the same failures.
     */
    readonly name: string;

    // The error message.
    readonly message: string;

    // The HTTP status code associated with the error.
    readonly statusCode: number;

    // The stack trace of the error.
    readonly stack?: string;

    /*
     * Application-specific error code for programmatic error handling. Text rather than a closed set, since the
     * guard below cannot know every identifier a sender may use; a receiver that expects one narrows it with a
     * guard of its own, as Base's isBaseArgumentValidationErrorData does.
     */
    readonly identifier?: string;

    // The underlying cause of the error.
    readonly cause?: ErrorDataInterface;

    // Any additional information related to the error.
    readonly extensions?: Readonly<Record<string, unknown>>;
}

/**
 * Whether a value is error data: an object with a string name, a string message and a number status code.
 *
 * @param error The value to check.
 */
export function isErrorData(error: unknown): error is ErrorDataInterface {
    if(typeof error !== 'object' || error === null) {
        return false;
    }
    return (
        'name' in error &&
        typeof error.name === 'string' &&
        'message' in error &&
        typeof error.message === 'string' &&
        'statusCode' in error &&
        typeof error.statusCode === 'number'
    );
}
