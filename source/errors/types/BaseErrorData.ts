// Dependencies - Nexus
import type { StrictJsonInterface } from '@nexus/source/structured-text/json/StrictJson';
import type { JsonObjectInterface } from '@nexus/source/structured-text/json/types/JsonTypes';

// A JSON-serializable representation of a BaseError.
export type BaseErrorDataType = StrictJsonInterface<{
    // The name of the error type.
    readonly name: string;

    // The error message.
    readonly message: string;

    // The HTTP status code associated with the error.
    readonly statusCode: number;

    // The stack trace of the error.
    readonly stack?: string;

    // Application-specific error code for programmatic error handling.
    readonly identifier?: string;

    // The underlying cause of the error.
    readonly cause?: BaseErrorDataType;

    // Any additional information related to the error.
    readonly extensions?: Readonly<JsonObjectInterface>;
}>;

/**
 * Determines if the given error data is a BaseErrorData.
 *
 * @param error The error to check.
 */
export function isBaseErrorData(error: unknown): error is BaseErrorDataType {
    if(typeof error !== 'object' || error === null) {
        return false;
    }
    const baseError = error as BaseErrorDataType;
    return (
        typeof baseError.name === 'string' &&
        typeof baseError.message === 'string' &&
        typeof baseError.statusCode === 'number'
    );
}
