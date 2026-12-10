/*
 * A Socket for a test to run its work against with runWithSocket: the machine's own for a Unix socket path and for
 * loopback, and NotPermitted for any other host, said before anything is opened, so work that would reach the network
 * answers a failure instead. It keeps every host it refused, for the case to read.
 */

// Dependencies - Nexus
import type { SocketAdapterInterface } from '@nexus/source/protocols/Socket';
import { type SocketAddressType, socketAddressWords, socketFailure } from '@nexus/source/protocols/SocketFailure';
import { SocketNativeAdapter } from '@nexus/source/protocols/socket/SocketNativeAdapter';

const loopbackHosts: ReadonlySet<string> = new Set(['127.0.0.1', '::1', 'localhost']);

export function socketLoopbackOnlyAdapter(): { readonly socket: SocketAdapterInterface; readonly refused: string[] } {
    const refused: string[] = [];

    // The failure for an address off this machine, or undefined for one this socket lets through.
    function refusal(address: SocketAddressType): ReturnType<typeof socketFailure> | undefined {
        if('path' in address || loopbackHosts.has(address.host)) {
            return undefined;
        }
        refused.push(address.host);
        return socketFailure(
            'NotPermitted',
            `cannot reach ${socketAddressWords(address)}: the test reaches loopback alone`,
        );
    }

    const socket: SocketAdapterInterface = {
        ...SocketNativeAdapter,
        connect: async function(address, options) {
            return refusal(address) ?? SocketNativeAdapter.connect(address, options);
        },
        converse: async function(address, conversation, options) {
            return refusal(address) ?? SocketNativeAdapter.converse(address, conversation, options);
        },
        answers: async function(address, options) {
            if(refusal(address) !== undefined) {
                return false;
            }
            return SocketNativeAdapter.answers(address, options);
        },
        waitUntilAnswers: async function(address, options) {
            return refusal(address) ?? SocketNativeAdapter.waitUntilAnswers(address, options);
        },
        serveOnPort: async function(address, eachConnection, options) {
            return refusal(address) ?? SocketNativeAdapter.serveOnPort(address, eachConnection, options);
        },
    };
    return { socket, refused };
}
