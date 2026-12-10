// Dependencies - Node
import * as NodeDiagnosticsChannel from 'node:diagnostics_channel';
import * as NodeHttp from 'node:http';

export interface NativeHttpServerEventInterface {
    readonly request: NodeHttp.IncomingMessage;
    readonly response: NodeHttp.ServerResponse;
    readonly server: NodeHttp.Server;
}

function isHttpResponse(value: unknown): value is NodeHttp.ServerResponse {
    return value instanceof NodeHttp.ServerResponse;
}

function isHttpServer(value: unknown): value is NodeHttp.Server {
    return value instanceof NodeHttp.Server;
}

function subscribe(
    channel: 'http.server.request.start' | 'http.server.response.finish',
    listener: (event: NativeHttpServerEventInterface) => void,
): () => void {
    const observe = function(message: unknown): void {
        if(typeof message !== 'object' || message === null) return;
        if(!('request' in message) || !(message.request instanceof NodeHttp.IncomingMessage)) return;
        if(!('response' in message) || !isHttpResponse(message.response)) return;
        if(!('server' in message) || !isHttpServer(message.server)) return;
        listener({ request: message.request, response: message.response, server: message.server });
    };
    NodeDiagnosticsChannel.subscribe(channel, observe);
    return function() {
        NodeDiagnosticsChannel.unsubscribe(channel, observe);
    };
}

// Observes every native HTTP server in the process, including listeners owned by a framework.
export function onHttpServerRequestStart(listener: (event: NativeHttpServerEventInterface) => void): () => void {
    return subscribe('http.server.request.start', listener);
}

export function onHttpServerResponseFinish(listener: (event: NativeHttpServerEventInterface) => void): () => void {
    return subscribe('http.server.response.finish', listener);
}

// Native HTTP listeners already bound to port in this process, including those created by a framework.
export function nativeHttpServersListeningOn(port: number): NodeHttp.Server[] {
    const getActiveHandles: unknown = Reflect.get(process, '_getActiveHandles');
    if(typeof getActiveHandles !== 'function') {
        return [];
    }
    const handles: unknown = Reflect.apply(getActiveHandles, process, []);
    if(!Array.isArray(handles)) {
        return [];
    }
    const servers: NodeHttp.Server[] = [];
    for(const handle of handles) {
        if(isHttpServer(handle) && handle.listening) {
            const address = handle.address();
            if(address !== null && typeof address === 'object' && address.port === port) {
                servers.push(handle);
            }
        }
    }
    return servers;
}
