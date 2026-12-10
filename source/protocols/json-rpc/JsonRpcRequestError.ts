/*
 * JsonRpcRequestError - a JSON-RPC call that got no answer to read: the server couldn't be reached, the time ran out,
 * or the answer was cut off. Its own class rather than the TypeError a fetch says these in, since a TypeError is a bug's
 * kind, and a server that didn't answer is the world saying no.
 */

// Dependencies - Nexus
import type { HttpRequestFailureInterface, HttpRequestFailureKindType } from '@nexus/source/protocols/http/HttpRequest';

// A JSON-RPC call that got no answer, with why, as Http.requestText said it.
export class JsonRpcRequestError extends Error {
    // Why no answer came: Unreachable, TimedOut, BodyInterrupted, or InvalidUrl for a client given no URL to ask.
    readonly failure: HttpRequestFailureKindType;
    // The method that was called, so a message read far from the call still says what failed.
    readonly method: string;

    constructor(method: string, failure: HttpRequestFailureInterface) {
        // The failure's message names the server by its origin alone, since a node's URL often carries its key.
        super(`${method} got no answer: ${failure.message}`);
        this.name = 'JsonRpcRequestError';
        this.method = method;
        this.failure = failure.failure;
    }
}
