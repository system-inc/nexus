/*
 * A Socket for a test to run its work against with runWithSocket: the machine's own for a Unix socket path and for
 * loopback, and `EPERM` for any other host, as a sandbox that denies the network says it, before anything is opened,
 * so work that would reach the network answers NotPermitted instead. It keeps every host it refused, for the case to
 * read.
 */

// Dependencies - Nexus
import type { SocketAdapterFailureInterface, SocketAdapterInterface } from '@nexus/source/protocols/Socket';
import type { SocketAddressType } from '@nexus/source/protocols/SocketFailure';
import { SocketNativeAdapter } from '@nexus/source/protocols/socket/SocketNativeAdapter';

const loopbackHosts: ReadonlySet<string> = new Set(['127.0.0.1', '::1', 'localhost']);

export function socketLoopbackOnlyAdapter(): { readonly socket: SocketAdapterInterface; readonly refused: string[] } {
    const refused: string[] = [];

    // The failure for an address off this machine, or undefined for one this socket lets through.
    function refusal(address: SocketAddressType): SocketAdapterFailureInterface | undefined {
        if('path' in address || loopbackHosts.has(address.host)) {
            return undefined;
        }
        refused.push(address.host);
        return { outcome: 'Failure', code: 'EPERM', message: 'the test reaches loopback alone' };
    }

    const socket: SocketAdapterInterface = {
        open: async function(address, options) {
            return refusal(address) ?? SocketNativeAdapter.open(address, options);
        },
        listen: async function(address, options, hearing) {
            return refusal(address) ?? SocketNativeAdapter.listen(address, options, hearing);
        },
    };
    return { socket, refused };
}
