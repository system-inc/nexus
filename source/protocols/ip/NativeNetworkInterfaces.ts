/*
 * The machine's own network interfaces, through node:os: the interfaces the door in NetworkInterfaces.ts asks outside
 * every run of runWithNetworkInterfaces, and the only code that reads them from the system.
 */

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';

// Dependencies - Nexus
import type {
    NetworkInterfaceAddressInterface,
    NetworkInterfacesInterface,
} from '@nexus/source/protocols/ip/NetworkInterfaces';

export const NativeNetworkInterfaces: NetworkInterfacesInterface = {
    addresses: function() {
        return Object.entries(NodeOperatingSystem.networkInterfaces()).flatMap(function([interfaceName, addresses]) {
            return (addresses ?? []).map(function(entry): NetworkInterfaceAddressInterface {
                return {
                    interfaceName,
                    address: entry.address,
                    netmask: entry.netmask,
                    family: entry.family === 'IPv6' ? 'IpV6' : 'IpV4',
                    internal: entry.internal,
                };
            });
        });
    },
};
