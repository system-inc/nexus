// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import type { BaseErrorDataInterface } from '@nexus/source/errors/types/BaseErrorData';
import { isBaseErrorData } from '@nexus/source/errors/types/BaseErrorData';
import { getHttpStatusMessage, HttpStatusCodeKind, isValidHttpStatus } from '@nexus/source/protocols/http/HttpStatus';
import type { MutableType } from '@nexus/source/types/ObjectTypes';

// Helper to create a basic BaseErrorData object.
function createBaseErrorData(message: string): BaseErrorDataInterface {
    return {
        name: 'Error',
        message,
        statusCode: HttpStatusCodeKind.InternalServerError,
    };
}

// Type guard to validate that an object is a Dictionary<string>
function isDictionaryOfStrings(object: object): object is DictionaryType<string> {
    return Object.values(object).every((value) => typeof value === 'string');
}

/**
 * Converts an unknown error to a BaseErrorData.
 * Similar to BaseError.normalize but returns serialized data instead of an error instance.
 *
 * @param error The error to normalize.
 * @param seen WeakSet to track visited objects for circular reference detection
 * @returns A BaseErrorData object
 */
function normalizeToErrorData(error: unknown, seen?: WeakSet<object>): BaseErrorDataInterface {
    // If it's already a valid BaseErrorData, return it
    if(isBaseErrorData(error)) {
        return error;
    }

    // Handle primitives
    if(typeof error === 'string') {
        return createBaseErrorData(error);
    }

    if(typeof error === 'number') {
        return createBaseErrorData(`Numeric error: ${error}`);
    }

    if(typeof error === 'boolean') {
        return createBaseErrorData(`Boolean error: ${error}`);
    }

    if(typeof error === 'bigint') {
        return createBaseErrorData(`BigInt error: ${error.toString()}`);
    }

    if(typeof error === 'symbol') {
        return createBaseErrorData(error.toString());
    }

    if(typeof error === 'function') {
        return createBaseErrorData(`Function error: ${error.name || 'anonymous'}`);
    }

    // Handle objects (including null)
    if(typeof error === 'object') {
        if(error === null) {
            return createBaseErrorData('Null error');
        }

        // Initialize seen set on first call
        const visitedObjects = seen ?? new WeakSet<object>();

        // Check for circular reference
        if(visitedObjects.has(error)) {
            return createBaseErrorData('Circular reference detected in error cause chain');
        }

        // Mark this object as visited
        visitedObjects.add(error);

        let message = 'Unknown Error';
        let name = 'Error';
        let statusCode: number = HttpStatusCodeKind.InternalServerError;
        let stack: string | undefined;
        let identifier: string | undefined;
        let extensions: DictionaryType<string> | undefined;
        let cause: BaseErrorDataInterface | undefined;

        if('message' in error && typeof error.message === 'string') {
            message = error.message;
        }

        if('name' in error && typeof error.name === 'string') {
            name = error.name;
        }

        if('stack' in error && typeof error.stack === 'string') {
            stack = error.stack;
        }

        if('statusCode' in error && typeof error.statusCode === 'number') {
            // Validate it's a valid HTTP status code
            if(isValidHttpStatus(error.statusCode)) {
                statusCode = error.statusCode;
            }
        }

        if('identifier' in error && typeof error.identifier === 'string') {
            identifier = error.identifier;
        }

        if('extensions' in error && typeof error.extensions === 'object' && error.extensions !== null) {
            // Validate that extensions is a Dictionary<string>
            if(isDictionaryOfStrings(error.extensions)) {
                extensions = error.extensions;
            }
        }

        if('cause' in error) {
            // Pass seen set to detect circular references in cause chain
            cause = normalizeToErrorData(error.cause, visitedObjects);
        }

        return {
            name,
            message,
            statusCode,
            stack,
            identifier,
            extensions,
            cause,
        };
    }

    // Unknown type - create an UnknownValueError-like data
    try {
        // Every other kind of value returned above, so only undefined reaches here.
        return createBaseErrorData('Unknown value caught error: undefined');
    }
    catch {
        return createBaseErrorData('Unknown value caught error');
    }
}

/**
 * Redacts sensitive information from database error messages.
 * Removes SQL queries, bind variables, and other sensitive details while preserving
 * the error type and description.
 *
 * @param message The error message to redact
 * @returns The redacted message
 */
function redactDatabaseErrorMessage(message: string): string {
    // Check if this is a database error message
    if(!message.startsWith('DatabaseError:')) {
        return message;
    }

    // Find the "desc =" portion which contains the user-friendly description
    const [, description] = /desc\s*=\s*([^(]+)/.exec(message) ?? [];
    if(description !== undefined) {
        // Return a sanitized version with just the error type and description
        return `DatabaseError: ${description.trim()}`;
    }

    // If we can't parse it, return a generic database error message
    return 'DatabaseError: A database error occurred';
}

/**
 * Sanitizes an error message for client consumption by applying
 * various redaction rules to remove sensitive information.
 *
 * @param message The error message to sanitize
 * @returns The sanitized message safe for client consumption
 */
function sanitizeErrorMessage(message: string): string {
    return redactDatabaseErrorMessage(message);
}

/**
 * A serializable data representation of a BaseError.
 * Can be used for storage or transmission.
 */
export class BaseErrorSerializer {
    readonly error: BaseErrorDataInterface;

    constructor(error: unknown) {
        this.error = normalizeToErrorData(error);
    }

    /**
     * Controls `JSON.stringify()` output, and the reason this class is safe to hand
     * to anything that serializes.
     *
     * The name is the language's, not ours: `JSON.stringify` looks for a method spelled
     * exactly `toJSON` and calls it. Spelled any other way it is never found, and
     * `this.error` serializes instead, which is the raw error with its stack trace and
     * whatever SQL or bind variables the message carries. The field is public, so there
     * is nothing else stopping that.
     *
     * @returns Serialized error object safe for client consumption.
     */
    toJSON(): BaseErrorDataInterface {
        return this.toClientErrorData();
    }

    /**
     * Serializes the error to a safe client-facing representation.
     * Excludes sensitive details like stack traces and sanitizes error messages
     * to remove potentially sensitive information (e.g., SQL queries, bind variables).
     *
     * @returns Sanitized error safe for external consumption.
     */
    toClientErrorData(mask = false): BaseErrorDataInterface {
        return this.serializeClientErrorData(mask, []);
    }

    /**
     * Walks the cause chain, guarding against cycles. `normalizeToErrorData`
     * only de-cycles causes it rebuilds — an already-`BaseErrorData`-shaped
     * error is returned as-is, so a cyclic cause chain survives into
     * serialization and would recurse until the stack overflows. Tracking the
     * cause objects seen so far breaks the cycle here regardless of shape. Each level
     * hands the next the errors above it plus its own.
     */
    private serializeClientErrorData(mask: boolean, seenAbove: readonly object[]): BaseErrorDataInterface {
        const seen = [...seenAbove, this.error];

        const baseError: MutableType<BaseErrorDataInterface> = {
            name: this.error.name,
            statusCode: this.error.statusCode,
            message: mask ? getHttpStatusMessage(this.error.statusCode) : sanitizeErrorMessage(this.error.message),
            identifier: this.error.identifier,
        };

        if(this.error.cause) {
            baseError.cause = seen.includes(this.error.cause)
                ? createBaseErrorData('Circular reference detected in error cause chain')
                : new BaseErrorSerializer(this.error.cause).serializeClientErrorData(mask, seen);
        }

        if(this.error.extensions) {
            baseError.extensions = this.error.extensions;
        }

        return baseError;
    }
}
