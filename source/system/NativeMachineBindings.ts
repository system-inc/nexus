/*
 * The machine's own answers, through node:os, as Node gives them: what SystemMachine (Machine.ts) reads and answers
 * better, the Machine every door asks outside every run of runWithMachine, and the only code that reaches node:os for
 * it.
 */

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';

// Dependencies - Nexus
import type { MachineBindingsInterface, NetworkInterfaceAddressInterface } from '@nexus/source/system/Machine';

export const NativeMachineBindings: MachineBindingsInterface = {
    homeDirectory: function() {
        return NodeOperatingSystem.homedir();
    },
    temporaryDirectory: function() {
        return NodeOperatingSystem.tmpdir();
    },
    hostName: function() {
        return NodeOperatingSystem.hostname();
    },
    userEntry: function() {
        const information = NodeOperatingSystem.userInfo();
        return {
            name: information.username,
            userIdentifier: information.uid,
            groupIdentifier: information.gid,
            homeDirectory: information.homedir,
        };
    },
    processorCount: function() {
        return NodeOperatingSystem.availableParallelism();
    },
    networkInterfaceAddresses: function() {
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
