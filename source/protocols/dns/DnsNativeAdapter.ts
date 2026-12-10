/*
 * The system's own Dns, through Node: what Node's environment holds as its Dns. It lives apart from the capability,
 * Dns.ts, so the capability loads where Node's resolver doesn't, as in a browser.
 */

// Dependencies - Nexus
import type { DnsAdapterInterface } from '@nexus/source/protocols/Dns';
import { dnsBindingsAdapter } from '@nexus/source/protocols/Dns';
import { DnsNativeBindings } from '@nexus/source/protocols/dns/DnsNativeBindings';

// The system's own, through Node: its getaddrinfo lookup, and a c-ares resolver of each resolve's own.
export const DnsNativeAdapter: DnsAdapterInterface = dnsBindingsAdapter(DnsNativeBindings);
