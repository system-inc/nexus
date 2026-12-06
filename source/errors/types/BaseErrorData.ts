// The shape every error takes as it crosses the wire, and the guard that recognizes it. One type for both directions:
// BaseErrorSerializer writes it from any thrown value, and BaseError and the modules' error data read it back.

// A JSON-serializable representation of an error.
export interface BaseErrorDataInterface {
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
     * guard below cannot know every identifier a sender may use; a module that expects one narrows it with a
     * guard of its own, as isRateLimitErrorData does.
     */
    readonly identifier?: string;

    // The underlying cause of the error.
    readonly cause?: BaseErrorDataInterface;

    // Any additional information related to the error.
    readonly extensions?: Readonly<Record<string, unknown>>;
}

/**
 * Whether a value is error data: an object with a string name, a string message and a number status code.
 *
 * @param error The value to check.
 */
export function isBaseErrorData(error: unknown): error is BaseErrorDataInterface {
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
