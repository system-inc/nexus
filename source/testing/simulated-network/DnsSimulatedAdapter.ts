/*
 * Dns over the simulated network (SimulatedNetwork.ts): a lookup and a resolve each answer from the hosts the network
 * knows, every one an IPv4 address, at once, since the network keeps its names the way a hosts file does. A name it
 * doesn't know is `ENOTFOUND`, and IPv6 finds no address.
 */

// Dependencies - Nexus
import type { DnsAdapterAnswerType, DnsAdapterInterface, DnsAddressFamilyType } from '@nexus/source/protocols/Dns';
import type { SimulatedNetwork } from '@nexus/source/testing/SimulatedNetwork';

// The answer the network gives for hostName's addresses of family, or of both when family is undefined.
function answerFor(
    network: SimulatedNetwork,
    hostName: string,
    family: DnsAddressFamilyType | undefined,
): DnsAdapterAnswerType {
    const address = network.addressOf(hostName);
    if(address === undefined) {
        return { outcome: 'Failure', code: 'ENOTFOUND' };
    }
    return { outcome: 'Success', addresses: family === 'IpV6' ? [] : [{ address, family: 'IpV4' }] };
}

export function dnsSimulatedAdapter(network: SimulatedNetwork): DnsAdapterInterface {
    return {
        lookup: async function(hostName, family) {
            return answerFor(network, hostName, family);
        },
        openResolver: function() {
            return {
                resolve: async function(hostName, family) {
                    return answerFor(network, hostName, family);
                },
                cancel: function() {
                    // Every answer is given at once, so no query is ever left waiting to cancel.
                },
            };
        },
    };
}
