/*
 * The machine's own answers, through node:os, as Node gives them: what MachineNativeAdapter (MachineNativeAdapter.ts) reads and answers
 * better, the Machine every Machine call asks outside every run of runWithMachine, and the only code that reaches
 * node:os for it.
 */

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';

// Dependencies - Nexus
import type { MachineBindingsInterface, NetworkInterfaceAddressInterface } from '@nexus/source/system/Machine';

export const MachineNativeBindings: MachineBindingsInterface = {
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
    resources: function() {
        const processors = NodeOperatingSystem.cpus();
        let idleProcessorMilliseconds = 0;
        let totalProcessorMilliseconds = 0;
        for(const { times } of processors) {
            idleProcessorMilliseconds += times.idle;
            totalProcessorMilliseconds += times.user + times.nice + times.sys + times.idle + times.irq;
        }
        const [one = 0, five = 0, fifteen = 0] = NodeOperatingSystem.loadavg();
        return {
            processorCount: processors.length,
            idleProcessorMilliseconds,
            totalProcessorMilliseconds,
            loadAverages: [one, five, fifteen],
            totalMemoryBytes: NodeOperatingSystem.totalmem(),
            freeMemoryBytes: NodeOperatingSystem.freemem(),
        };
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
