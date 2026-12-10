/*
 * The route BaseRPC answers on unless a client or server is told otherwise. A call is one JSON `POST` here: the
 * body is a BaseRpcCall and the reply is a BaseRpcResponse.
 */
export const BaseRpcDefaultEndpoint = '/__rpc';
