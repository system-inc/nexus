/*
 * The machine's own answers, through node:os, as Node gives them: what Node's environment holds as its machine, the
 * one every Machine call asks outside every run of runWithMachine, and the only code that reaches node:os for it. It
 * lives apart from the capability, Machine.ts, so the capability loads where Node's calls don't, as in a browser.
 *
 * processorCount is availableParallelism, the processors this process may run on, rather than cpus().length, which
 * counts every processor on the machine.
 */

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { type ErrorNumberExceptionInterface, isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { MachineAdapterInterface, NetworkInterfaceAddressInterface } from '@nexus/source/system/Machine';

/*
 * The code a system error carries. A failed user database lookup throws Node's `ERR_SYSTEM_ERROR`, whose own code names
 * only that, with the system's code in its info, so the info's is read first.
 */
function systemErrorCode(error: ErrorNumberExceptionInterface): string | undefined {
    if('info' in error && typeof error.info === 'object' && error.info !== null && 'code' in error.info) {
        return typeof error.info.code === 'string' ? error.info.code : undefined;
    }
    return error.code;
}

export const MachineNativeAdapter: MachineAdapterInterface = {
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
        try {
            const information = NodeOperatingSystem.userInfo();
            return {
                outcome: 'Success',
                name: information.username,
                userIdentifier: information.uid,
                groupIdentifier: information.gid,
                homeDirectory: information.homedir,
            };
        }
        catch(error) {
            // A system error says the database has no entry; anything else is no answer of the database's.
            rethrowIfBug(error);
            if(!isErrorNumberException(error)) {
                throw error;
            }
            return { outcome: 'Failure', code: systemErrorCode(error) };
        }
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
