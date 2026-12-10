/*
 * Why the server answered a call with a failure, as a closed set. The server picks one when it turns a thrown error
 * or a missing procedure into an RpcFailure, and a client branches on it.
 */

export const RpcErrorCodeNotFound = 'NOT_FOUND';
export const RpcErrorCodeNotAllowed = 'NOT_ALLOWED';
export const RpcErrorCodeMalformedResponse = 'MALFORMED_RESPONSE';
export const RpcErrorCodeValidationError = 'VALIDATION_ERROR';
export const RpcErrorCodeInternalError = 'INTERNAL_ERROR';

export type RpcErrorCodeType =
    | typeof RpcErrorCodeNotFound
    | typeof RpcErrorCodeNotAllowed
    | typeof RpcErrorCodeMalformedResponse
    | typeof RpcErrorCodeValidationError
    | typeof RpcErrorCodeInternalError;
