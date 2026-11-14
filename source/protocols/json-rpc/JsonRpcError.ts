/*
 * JsonRpcError - a JSON-RPC 2.0 server's error answer (https://www.jsonrpc.org/specification, section
 * 5.1), as JsonRpcClient throws it: the numeric code, the message and any data the server attached,
 * with the method that was called so a message read far from the call still says what failed.
 */

// A JSON-RPC server's error answer: its numeric code, its message, and any data it attached.
export class JsonRpcError extends Error {
    readonly code: number;
    readonly data: unknown;
    // The method that was called, so a message read far from the call still says what failed.
    readonly method: string;

    constructor(method: string, code: number, message: string, data: unknown) {
        super(`${method} failed with JSON-RPC error ${code}: ${message}`);
        this.name = 'JsonRpcError';
        this.method = method;
        this.code = code;
        this.data = data;
    }
}
