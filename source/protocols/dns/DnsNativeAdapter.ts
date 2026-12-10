/*
 * The system's own names, through Node: its getaddrinfo lookup, the hosts file and `.local` names included, and a
 * c-ares resolver of each resolve's own, asking the DNS servers. It is what Node's environment holds as its Dns, the one
 * every Dns call asks outside every run of runWithDns, and the only code that reaches node:dns. It lives apart from the
 * capability, Dns.ts, so the capability loads where Node's resolver doesn't, as in a browser.
 */

// Dependencies - Node
import * as NodeDnsPromises from 'node:dns/promises';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type {
    DnsAdapterAnswerType,
    DnsAdapterInterface,
    DnsAddressFamilyType,
    DnsAddressInterface,
} from '@nexus/source/protocols/Dns';

// The number Node's lookup names each family by.
const familyNumbers: Readonly<Record<DnsAddressFamilyType, 4 | 6>> = { IpV4: 4, IpV6: 6 };

/*
 * The addresses a query finds, or the code Node rejected it with. A bad argument is Node's TypeError, a bug, and goes
 * on up; anything else the query throws is the system saying no.
 */
async function answerOf(query: () => Promise<readonly DnsAddressInterface[]>): Promise<DnsAdapterAnswerType> {
    try {
        return { outcome: 'Success', addresses: await query() };
    }
    catch(error) {
        rethrowIfBug(error);
        return { outcome: 'Failure', code: isErrorNumberException(error) ? error.code : undefined };
    }
}

export const DnsNativeAdapter: DnsAdapterInterface = {
    lookup: function(hostName, family) {
        return answerOf(async function() {
            const found = await NodeDnsPromises.lookup(hostName, {
                all: true,
                family: family === undefined ? 0 : familyNumbers[family],
            });
            return found.map(function(entry): DnsAddressInterface {
                return { address: entry.address, family: entry.family === 6 ? 'IpV6' : 'IpV4' };
            });
        });
    },
    openResolver: function() {
        const resolver = new NodeDnsPromises.Resolver();
        return {
            resolve: function(hostName, family) {
                return answerOf(async function() {
                    const found = await (family === 'IpV4' ? resolver.resolve4(hostName) : resolver.resolve6(hostName));
                    return found.map(function(address): DnsAddressInterface {
                        return { address, family };
                    });
                });
            },
            cancel: function() {
                resolver.cancel();
            },
        };
    },
};
