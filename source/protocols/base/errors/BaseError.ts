// Runtime-neutral error types for Base API errors. No DOM, no framework, no transport assumptions.

// Dependencies - Nexus
import { BaseErrorIdentifierKeys } from '@nexus/source/protocols/base/errors/BaseErrorIdentifiers';
import type { BaseErrorIdentifierType } from '@nexus/source/protocols/base/errors/BaseErrorIdentifiers';
import type { GraphQlErrorInterface } from '@nexus/source/protocols/graphql/GraphQlError';

// The identifiers a Base error can carry, and the shape of what each one holds,
// live in BaseErrorIdentifiers beside this file.

// Interface - BaseErrorData
// A JSON-serializable representation of a Base error returned from the API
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

    // Application-specific error code for programmatic error handling.
    readonly identifier?: BaseErrorIdentifierType;

    // The underlying cause of the error.
    readonly cause?: BaseErrorDataInterface;

    // Any additional information related to the error.
    readonly extensions?: Readonly<Record<string, unknown>>;
}

// Interface - Validation Error Constraint
export interface ValidationErrorConstraintInterface {
    isUnique?: boolean;
    [constraintKey: string]: unknown;
}

// Interface - ValidationErrorData
// A JSON-serializable representation of a validation error
export interface ValidationErrorDataInterface {
    // Object that was validated (optional).
    target?: string;

    // Object's property that haven't pass validation.
    property: string;

    // Value that haven't pass a validation (optional).
    value?: unknown;

    // Constraints that failed validation with error messages.
    constraints?: ValidationErrorConstraintInterface;

    // Contains all nested validation errors of the property.
    children?: ValidationErrorDataInterface[];
}

// Interface - ArgumentValidationErrorData
// A JSON-serializable representation of an argument validation error
export interface ArgumentValidationErrorDataInterface extends BaseErrorDataInterface {
    readonly identifier: 'ArgumentValidationFailed';
    readonly extensions: Readonly<Record<string, unknown>> & {
        readonly validationErrors: readonly Readonly<ValidationErrorDataInterface>[];
    };
}

/*
 * There is deliberately no union of every error data shape here, and no guard
 * over it. Such a union has to name every module that narrows the base shape,
 * which points the dependency the wrong way: the framework would import from
 * the modules built on it, and adding a module would mean editing base. A
 * caller that needs a specific shape reaches for that module's own guard.
 */

// Type Guard - isBaseErrorData
// Determines if the given error data is a BaseErrorData
export function isBaseErrorData(error: unknown): error is BaseErrorDataInterface {
    if(typeof error !== 'object' || error === null) {
        return false;
    }
    const baseError = error as BaseErrorDataInterface;
    return (
        typeof baseError.name === 'string' &&
        typeof baseError.message === 'string' &&
        typeof baseError.statusCode === 'number'
    );
}

// Type Guard - isArgumentValidationErrorData
// Determines if the given error data is an ArgumentValidationErrorData
export function isArgumentValidationErrorData(error: unknown): error is ArgumentValidationErrorDataInterface {
    if(!isBaseErrorData(error)) {
        return false;
    }
    const argumentError = error as ArgumentValidationErrorDataInterface;
    return (
        argumentError.identifier === BaseErrorIdentifierKeys.ArgumentValidationFailed &&
        typeof argumentError.extensions === 'object' &&
        argumentError.extensions !== null &&
        'validationErrors' in argumentError.extensions &&
        Array.isArray(argumentError.extensions.validationErrors)
    );
}

// Class - BaseError
// Transport-agnostic error class for Base API errors (GraphQL, RPC, REST, etc.)
export class BaseError extends Error {
    override readonly name: string;
    readonly statusCode: number;
    readonly identifier?: BaseErrorIdentifierType;
    override readonly stack?: string;
    override readonly cause?: BaseError;
    readonly extensions?: Readonly<Record<string, unknown>>;
    readonly originalError?: unknown; // Store transport-specific error for debugging

    constructor(baseErrorData: BaseErrorDataInterface, originalError?: unknown) {
        super(baseErrorData.message);
        this.name = baseErrorData.name;
        this.statusCode = baseErrorData.statusCode;
        this.identifier = baseErrorData.identifier;
        this.stack = baseErrorData.stack;
        this.cause = baseErrorData.cause ? new BaseError(baseErrorData.cause) : undefined;
        this.extensions = baseErrorData.extensions;
        this.originalError = originalError;
    }

    // Helper: Create BaseError from GraphQL error with sane defaults
    static fromGraphQlError(graphQlError: GraphQlErrorInterface, graphQlResponse?: unknown): BaseError {
        const baseErrorData = graphQlError.extensions?.baseError;

        if(baseErrorData && isBaseErrorData(baseErrorData)) {
            // Base returned a structured error - use it
            return new BaseError(baseErrorData, graphQlResponse);
        }

        // Fallback: Create BaseError with defaults from GraphQL error
        return new BaseError(
            {
                name: 'GraphQlError',
                statusCode: 500,
                message: graphQlError.message || 'GraphQL request failed',
                extensions: graphQlError.extensions,
            },
            graphQlResponse,
        );
    }

    // Helper: Create BaseError from fetch Response with sane defaults
    static async fromResponse(response: Response): Promise<BaseError> {
        try {
            // Attempt to parse JSON error body as BaseErrorData
            const json = await response.json<BaseErrorDataInterface>();
            return new BaseError(json);
        }
        catch {
            // Fallback: Create BaseError with defaults from Response
            return new BaseError({
                name: 'HTTPError',
                statusCode: response.status,
                message: `HTTP request failed with status ${response.status} ${response.statusText}.`,
            });
        }
    }

    // Static method: Check if error is an authentication error
    static isAuthenticationError(error: unknown): error is BaseError {
        return (
            error instanceof BaseError &&
            (error.identifier === BaseErrorIdentifierKeys.AuthenticationRequired ||
                error.identifier === BaseErrorIdentifierKeys.AccountSessionInvalid ||
                error.identifier === BaseErrorIdentifierKeys.AccountNotFound)
        );
    }

    // Static method: Check if error is a reauthentication error (session exists but needs elevation)
    static isReauthenticationError(error: unknown): error is BaseError {
        return error instanceof BaseError && error.identifier === BaseErrorIdentifierKeys.ReauthenticationRequired;
    }

    // Static method: Check if error is a validation error
    static isValidationError(error: unknown): error is BaseError {
        return (
            error instanceof BaseError &&
            error.identifier === BaseErrorIdentifierKeys.ArgumentValidationFailed &&
            isArgumentValidationErrorData(error)
        );
    }

    // Static method: Check if error is a rate limit error
    static isRateLimitError(error: unknown): error is BaseError {
        return error instanceof BaseError && error.identifier === BaseErrorIdentifierKeys.RateLimitExceeded;
    }

    // Static method: Check if error is a device ID required error
    static isDeviceIdRequired(error: unknown): error is BaseError {
        return error instanceof BaseError && error.identifier === BaseErrorIdentifierKeys.DeviceIdentifierRequired;
    }

    // Static method: Get validation errors from error
    static getValidationErrors(error: unknown): ValidationErrorDataInterface[] | undefined {
        if(!(error instanceof BaseError)) return undefined;
        if(isArgumentValidationErrorData(error)) {
            return error.extensions.validationErrors as ValidationErrorDataInterface[];
        }
        return undefined;
    }

    // Static method: Check if error is a unique constraint validation error
    static isUniqueConstraintError(error: unknown): boolean {
        const validationErrors = BaseError.getValidationErrors(error);
        return Boolean(validationErrors?.[0]?.constraints?.isUnique);
    }

    // Static method: Check if error is an "already exists" error
    static isAlreadyExistsError(error: unknown): error is BaseError {
        return (
            error instanceof BaseError &&
            (error.identifier === BaseErrorIdentifierKeys.ContactListEntryAlreadyExists ||
                error.identifier === BaseErrorIdentifierKeys.ProfileUsernameAlreadyExists)
        );
    }

    // Static method: Check if error is an "already authenticated" error
    // The identifier-less 403 branch is a fallback for backends that answer "already signed in"
    // with a bare 403 instead of a 409 carrying AlreadyAuthenticated; its removal is tracked as task 0411104
    static isAlreadyAuthenticatedError(error: unknown): error is BaseError {
        if(!(error instanceof BaseError)) return false;
        return (
            error.identifier === BaseErrorIdentifierKeys.AlreadyAuthenticated ||
            (error.statusCode === 403 && !error.identifier)
        );
    }

    // Static method: Convert unknown error to BaseError
    static fromUnknownError(error: unknown): BaseError {
        if(error instanceof BaseError) {
            return error;
        }
        if(error instanceof Error) {
            return new BaseError({
                name: error.name || 'Error',
                message: error.message,
                statusCode: 500,
            });
        }
        return new BaseError({
            name: 'UnknownError',
            message: String(error),
            statusCode: 500,
        });
    }
}
