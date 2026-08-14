// Runtime-neutral error types for Base API errors. No DOM, no framework, no transport assumptions.

// Interface - GraphQlError
// The shape of a single error entry in a GraphQL response. Declared here rather than alongside the
// GraphQL client utilities so that this file stays free of upward dependencies. The GraphQL layer
// imports this definition instead of declaring its own.
export interface GraphQlErrorInterface {
    message: string;
    path?: (string | number)[];
    extensions?: {
        baseError?: unknown; // BaseErrorData from the Base API
        [key: string]: unknown;
    };
}

// Error Code Constants

// A device ID is required to perform an operation.
export const ErrorCodeDeviceIdRequired = 'DEVICE_ID_REQUIRED';

// A user must be authenticated to perform an operation.
export const ErrorCodeAuthenticationRequired = 'AUTHENTICATION_REQUIRED';

// The session doesn't exist, expired or is otherwise invalid.
export const ErrorCodeSessionInvalid = 'SESSION_INVALID';

// The user account doesn't exist or is invalid, e.g. suspended or deleted.
export const ErrorCodeAccountInvalid = 'ACCOUNT_INVALID';

// The user needs to re-authenticate to perform a sensitive operation.
export const ErrorCodeReauthenticationRequired = 'REAUTHENTICATION_REQUIRED';

// The user does not have sufficient access roles to access a resource.
export const ErrorCodePermissionDenied = 'PERMISSION_DENIED';

// The user does not have sufficient entitlements, e.g. a plan or membership to access a resource.
export const ErrorCodeInsufficientEntitlements = 'INSUFFICIENT_ENTITLEMENTS';

// The rate limit for the operation has been exceeded.
export const ErrorCodeRateLimitExceeded = 'RATE_LIMIT_EXCEEDED';

// There was a validation error with the provided data.
export const ErrorCodeValidationError = 'VALIDATION_ERROR';

// The provided data is of an invalid type.
export const ErrorCodeInvalidType = 'INVALID_TYPE';

// The quota for the operation has been exceeded.
export const ErrorCodeQuotaExceeded = 'QUOTA_EXCEEDED';

// The resource already exists (e.g., duplicate entry).
export const ErrorCodeAlreadyExists = 'ALREADY_EXISTS';

// The user is already authenticated and cannot start a new authentication flow.
export const ErrorCodeAlreadyAuthenticated = 'ALREADY_AUTHENTICATED';

// The provided email address is already associated with an existing account.
export const ErrorCodeEmailAlreadyInUse = 'EMAIL_ALREADY_IN_USE';

// An email address is required to perform the operation.
export const ErrorCodeEmailRequired = 'EMAIL_REQUIRED';

// Framework error codes type
export type BaseErrorCodeType =
    | typeof ErrorCodeDeviceIdRequired
    | typeof ErrorCodeAuthenticationRequired
    | typeof ErrorCodeSessionInvalid
    | typeof ErrorCodeAccountInvalid
    | typeof ErrorCodeReauthenticationRequired
    | typeof ErrorCodePermissionDenied
    | typeof ErrorCodeInsufficientEntitlements
    | typeof ErrorCodeRateLimitExceeded
    | typeof ErrorCodeValidationError
    | typeof ErrorCodeInvalidType
    | typeof ErrorCodeQuotaExceeded
    | typeof ErrorCodeAlreadyExists
    | typeof ErrorCodeAlreadyAuthenticated
    | typeof ErrorCodeEmailAlreadyInUse
    | typeof ErrorCodeEmailRequired;

// Interface - BaseErrorData
// A JSON-serializable representation of a Base error returned from the API
export interface BaseErrorDataInterface {
    // The name of the error type.
    readonly name: string;

    // The error message.
    readonly message: string;

    // The HTTP status code associated with the error.
    readonly statusCode: number;

    // The stack trace of the error.
    readonly stack?: string;

    // Application-specific error code for programmatic error handling.
    readonly errorCode?: BaseErrorCodeType;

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
    readonly name: 'ArgumentValidationError';
    readonly errorCode: typeof ErrorCodeValidationError;
    readonly extensions: Readonly<Record<string, unknown>> & {
        readonly validationErrors: ReadonlyArray<Readonly<ValidationErrorDataInterface>>;
    };
}

// Interface - RateLimitErrorInfo
// Information about rate limiting
export interface RateLimitErrorInfoInterface {
    // The maximum number of requests allowed in the current rate limit window.
    readonly limit: number;

    // The number of remaining requests in the current rate limit window.
    readonly remaining: number;

    // The timestamp (in seconds since epoch) when the rate limit will reset.
    readonly resetAt: number;

    // The number of seconds until the rate limit resets.
    readonly resetAfter: number;
}

// Interface - RateLimitErrorData
// A JSON-serializable representation of a rate limit error
export interface RateLimitErrorDataInterface extends BaseErrorDataInterface {
    readonly name: 'RateLimitError';
    readonly errorCode: typeof ErrorCodeRateLimitExceeded;
    readonly extensions: {
        readonly rateLimit: RateLimitErrorInfoInterface;
    };
}

// Type - BaseErrorDataType
// Union of all Base error data types
export type BaseErrorDataType =
    | BaseErrorDataInterface
    | ArgumentValidationErrorDataInterface
    | RateLimitErrorDataInterface;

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
        argumentError.name === 'ArgumentValidationError' &&
        argumentError.errorCode === ErrorCodeValidationError &&
        typeof argumentError.extensions === 'object' &&
        argumentError.extensions !== null &&
        'validationErrors' in argumentError.extensions &&
        Array.isArray(argumentError.extensions.validationErrors)
    );
}

// Type Guard - isRateLimitErrorData
// Determines if the given error data is a RateLimitErrorData
export function isRateLimitErrorData(error: unknown): error is RateLimitErrorDataInterface {
    if(!isBaseErrorData(error)) {
        return false;
    }
    const rateLimitError = error as RateLimitErrorDataInterface;
    return (
        rateLimitError.name === 'RateLimitError' &&
        rateLimitError.errorCode === ErrorCodeRateLimitExceeded &&
        typeof rateLimitError.extensions === 'object' &&
        rateLimitError.extensions !== null &&
        typeof rateLimitError.extensions.rateLimit === 'object' &&
        rateLimitError.extensions.rateLimit !== null &&
        typeof rateLimitError.extensions.rateLimit.limit === 'number' &&
        typeof rateLimitError.extensions.rateLimit.remaining === 'number' &&
        typeof rateLimitError.extensions.rateLimit.resetAt === 'number' &&
        typeof rateLimitError.extensions.rateLimit.resetAfter === 'number'
    );
}

// Type Guard - isBaseErrorDataType
// Type guard to check if an unknown value is a valid BaseErrorDataType
export function isBaseErrorDataType(error: unknown): error is BaseErrorDataType {
    return isArgumentValidationErrorData(error) || isRateLimitErrorData(error) || isBaseErrorData(error);
}

// Class - BaseError
// Transport-agnostic error class for Base API errors (GraphQL, RPC, REST, etc.)
export class BaseError extends Error {
    readonly name: string;
    readonly statusCode: number;
    readonly errorCode?: string;
    readonly stack?: string;
    readonly cause?: BaseError;
    readonly extensions?: Readonly<Record<string, unknown>>;
    readonly originalError?: unknown; // Store transport-specific error for debugging

    constructor(baseErrorData: BaseErrorDataInterface, originalError?: unknown) {
        super(baseErrorData.message);
        this.name = baseErrorData.name;
        this.statusCode = baseErrorData.statusCode;
        this.errorCode = baseErrorData.errorCode;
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
        } catch {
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
            (error.errorCode === ErrorCodeAuthenticationRequired ||
                error.errorCode === ErrorCodeSessionInvalid ||
                error.errorCode === ErrorCodeAccountInvalid)
        );
    }

    // Static method: Check if error is a reauthentication error (session exists but needs elevation)
    static isReauthenticationError(error: unknown): error is BaseError {
        return error instanceof BaseError && error.errorCode === ErrorCodeReauthenticationRequired;
    }

    // Static method: Check if error is a validation error
    static isValidationError(error: unknown): error is BaseError {
        return (
            error instanceof BaseError &&
            error.errorCode === ErrorCodeValidationError &&
            isArgumentValidationErrorData(error)
        );
    }

    // Static method: Check if error is a rate limit error
    static isRateLimitError(error: unknown): error is BaseError {
        return error instanceof BaseError && error.errorCode === ErrorCodeRateLimitExceeded;
    }

    // Static method: Check if error is a device ID required error
    static isDeviceIdRequired(error: unknown): error is BaseError {
        return error instanceof BaseError && error.errorCode === ErrorCodeDeviceIdRequired;
    }

    // Static method: Get validation errors from error
    static getValidationErrors(error: unknown): ValidationErrorDataInterface[] | undefined {
        if(!(error instanceof BaseError)) return undefined;
        if(isArgumentValidationErrorData(error)) {
            return error.extensions.validationErrors as ValidationErrorDataInterface[];
        }
        return undefined;
    }

    // Static method: Get error code from error
    static getErrorCode(error: unknown): string | undefined {
        return error instanceof BaseError ? error.errorCode : undefined;
    }

    // Static method: Check if error is a unique constraint validation error
    static isUniqueConstraintError(error: unknown): boolean {
        const validationErrors = BaseError.getValidationErrors(error);
        return !!validationErrors?.[0]?.constraints?.isUnique;
    }

    // Static method: Check if error is an "already exists" error
    static isAlreadyExistsError(error: unknown): error is BaseError {
        return error instanceof BaseError && error.errorCode === ErrorCodeAlreadyExists;
    }

    // Static method: Check if error is an "already authenticated" error
    // TODO: Remove the 403 fallback once base PR #859 ships (409 + ALREADY_AUTHENTICATED error code)
    static isAlreadyAuthenticatedError(error: unknown): error is BaseError {
        if(!(error instanceof BaseError)) return false;
        return error.errorCode === ErrorCodeAlreadyAuthenticated || (error.statusCode === 403 && !error.errorCode);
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
