// Runtime-neutral error types for Base API errors. No DOM, no framework, no transport assumptions.

// Dependencies - Nexus
import { BaseErrorIdentifierKeys } from '@nexus/source/base/BaseErrorIdentifiers';
import { isBaseArgumentValidationErrorData } from '@nexus/source/base/BaseValidationError';
import type { BaseValidationErrorDataInterface } from '@nexus/source/base/BaseValidationError';
import { isErrorData } from '@nexus/source/errors/ErrorData';
import type { ErrorDataInterface } from '@nexus/source/errors/ErrorData';
import type { GraphQlErrorInterface } from '@nexus/source/protocols/graphql/GraphQlError';
import { responseBodyText } from '@nexus/source/protocols/http/HttpRequest';
import { Json } from '@nexus/source/serialization/Json';

// The identifiers a Base error can carry, and the shape of what each one holds,
// live in BaseErrorIdentifiers beside this file. A validation error's data
// shapes live in BaseValidationError.

// Class - BaseError
// Transport-agnostic error class for Base API errors (GraphQL, RPC, REST, etc.)
export class BaseError extends Error {
    override readonly name: string;
    readonly statusCode: number;
    // Text, as the error data carries it: a sender may use an identifier this build has not declared
    readonly identifier?: string;
    override readonly stack?: string;
    override readonly cause?: BaseError;
    readonly extensions?: Readonly<Record<string, unknown>>;
    readonly originalError?: unknown; // Store transport-specific error for debugging

    constructor(baseErrorData: ErrorDataInterface, originalError?: unknown) {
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

        if(baseErrorData && isErrorData(baseErrorData)) {
            // Base returned a structured error - use it
            return new BaseError(baseErrorData, graphQlResponse);
        }

        // Fallback: Create BaseError with defaults from GraphQL error
        return new BaseError(
            {
                name: 'GraphQlError',
                statusCode: 500,
                message: graphQlError.message || 'GraphQL request failed',
                // GraphQL error extensions arrive as JSON; anything else is left off rather than claimed to be.
                extensions: Json.isObject(graphQlError.extensions) ? graphQlError.extensions : undefined,
            },
            graphQlResponse,
        );
    }

    // Helper: Create BaseError from fetch Response with sane defaults
    static async fromResponse(response: Response): Promise<BaseError> {
        // The error body as error data, when it can be read and is JSON of that shape
        const text = await responseBodyText(response);
        const parsed = text === undefined ? undefined : Json.decode(text, 'the error response body', isErrorData);
        if(parsed?.outcome === 'Decoded') {
            return new BaseError(parsed.value);
        }
        // Fallback: Create BaseError with defaults from Response
        return new BaseError({
            name: 'HTTPError',
            statusCode: response.status,
            message: `HTTP request failed with status ${response.status} ${response.statusText}.`,
        });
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
            isBaseArgumentValidationErrorData(error)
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
    static getValidationErrors(error: unknown): BaseValidationErrorDataInterface[] | undefined {
        if(!(error instanceof BaseError)) return undefined;
        if(isBaseArgumentValidationErrorData(error)) {
            return error.extensions.validationErrors as BaseValidationErrorDataInterface[];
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

    // Some backends report an already signed-in session with a 403 and no error identifier.
    // Accept that response alongside the explicit AlreadyAuthenticated error.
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
