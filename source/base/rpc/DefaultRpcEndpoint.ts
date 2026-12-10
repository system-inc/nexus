/*
 * The route BaseRPC answers on unless a client or server is told otherwise. A call is one JSON `POST` here: the
 * body is an RpcCall and the reply is an RpcResponse.
 */
export const DefaultRpcEndpoint = '/__rpc';
