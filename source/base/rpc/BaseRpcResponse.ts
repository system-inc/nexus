// Dependencies - Nexus
import type { BaseRpcEnvelopeInterface } from '@nexus/source/base/rpc/BaseRpcEnvelope';
import type { BaseRpcErrorCodeType } from '@nexus/source/base/rpc/BaseRpcErrorCode';
import type { ErrorDataInterface } from '@nexus/source/errors/ErrorData';

/*
 * A reply has two layers of failure. A response that is not HTTP 200 is the transport failing, and a client raises
 * it as an HttpError. A 200 whose status is `failure` is the server answering that the call failed, and the
 * BaseRpcErrorCode and message below say why.
 */

/**
 * Object that represents a remote procedure call response.
 * Used as a transport to send RPC responses from the server.
 */
export interface BaseRpcResponseInterface extends BaseRpcEnvelopeInterface {
    // The message type. For responses, this is always 'response'.
    type: 'response';

    /**
     * The status of the RPC call.
     * Indicates whether the call was successful or failed.
     */
    status: 'success' | 'failure';

    /**
     * The processing time of the RPC call.
     * This is the time spent on the server-side processing the request.
     * It is not the time spent on the client-side waiting for the response.
     */
    durationInMilliseconds?: number;
}

// Represents a successful remote procedure call response.
export interface BaseRpcSuccessInterface<TResult = unknown> extends BaseRpcResponseInterface {
    /**
     * The status of the RPC call.
     * Indicates that the call has succeeded.
     */
    status: 'success';

    /**
     * The result of the remote procedure call.
     * This is the data returned by the procedure.
     * It can be any type, depending on the procedure's return type.
     */
    result?: TResult;
}

// Represents a failed remote procedure call response.
export interface BaseRpcFailureInterface extends BaseRpcResponseInterface {
    /**
     * The status of the RPC call.
     * Indicates that the call has failed.
     */
    status: 'failure';

    // The name of the procedure that failed.
    procedure: string;

    // The error object containing details about the failure.
    error: {
        /**
         * Error code indicating the type of failure.
         * Use this code to dertermine how to handle the error
         * and how to interpret the error data.
         */
        code: BaseRpcErrorCodeType;

        /**
         * A human-readable message describing the error.
         * This message can be displayed to the user or logged for debugging.
         */
        message: string;

        // Optional cause of the error.
        cause?: ErrorDataInterface;
    };
}

// Represents the result of a remote procedure call.
export type BaseRpcResultType<TResult = unknown> = BaseRpcSuccessInterface<TResult> | BaseRpcFailureInterface;

export function isBaseRpcResponse(response: unknown): response is BaseRpcResponseInterface {
    return (
        typeof response === 'object' &&
        response !== null &&
        'type' in response &&
        response.type === 'response' &&
        '__version' in response &&
        response.__version === '1.0' &&
        '__protocol' in response &&
        response.__protocol === 'BaseRPC'
    );
}

export function isBaseRpcSuccessResponse(response: unknown): response is BaseRpcSuccessInterface {
    return isBaseRpcResponse(response) && 'status' in response && response.status === 'success';
}

export function isBaseRpcFailureResponse(response: unknown): response is BaseRpcFailureInterface {
    return isBaseRpcResponse(response) && 'status' in response && response.status === 'failure' && 'error' in response;
}
