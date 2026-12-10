/*
 * The system's own names, through Node: its getaddrinfo lookup, the hosts file and `.local` names included, and a c-ares
 * resolver of each resolve's own, asking the DNS servers. DnsNativeAdapter (DnsNativeAdapter.ts) is the Dns over it, the one every
 * Dns call asks outside every run of runWithDns, and this is the only code that reaches node:dns.
 */

// Dependencies - Node
import * as NodeDnsPromises from 'node:dns/promises';

// Dependencies - Nexus
import type { DnsBindingsInterface } from '@nexus/source/protocols/Dns';

export const NativeDnsBindings: DnsBindingsInterface = {
    lookup: function(hostName, options) {
        return NodeDnsPromises.lookup(hostName, { all: true, family: options.family });
    },
    openResolver: function() {
        return new NodeDnsPromises.Resolver();
    },
};
