/*
 * Why the server answered a call with a failure, as a closed set. The server picks one when it turns a thrown error
 * or a missing procedure into a BaseRpcFailure, and a client branches on it.
 */

export const BaseRpcErrorCodeNotFound = 'NOT_FOUND';
export const BaseRpcErrorCodeNotAllowed = 'NOT_ALLOWED';
export const BaseRpcErrorCodeMalformedResponse = 'MALFORMED_RESPONSE';
export const BaseRpcErrorCodeValidationError = 'VALIDATION_ERROR';
export const BaseRpcErrorCodeInternalError = 'INTERNAL_ERROR';

export type BaseRpcErrorCodeType =
    | typeof BaseRpcErrorCodeNotFound
    | typeof BaseRpcErrorCodeNotAllowed
    | typeof BaseRpcErrorCodeMalformedResponse
    | typeof BaseRpcErrorCodeValidationError
    | typeof BaseRpcErrorCodeInternalError;
