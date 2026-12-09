/*
 * The addresses this machine's network interfaces hold, as the system says them now: what a broadcast to every network
 * the machine is on, as Wake-on-LAN's, is worked out from.
 *
 * The interfaces are a capability. `NetworkInterfaces` is a door: each call asks currentNetworkInterfaces(), the
 * interfaces runWithNetworkInterfaces handed the work, or NativeNetworkInterfaces (NativeNetworkInterfaces.ts), the
 * machine's own, outside every run, so a test can run its work on a machine of its own making.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { NativeNetworkInterfaces } from '@nexus/source/protocols/ip/NativeNetworkInterfaces';

export type NetworkInterfaceFamilyType = 'IpV4' | 'IpV6';

// One address a network interface holds.
export interface NetworkInterfaceAddressInterface {
    // The interface's name, as the system calls it: `en0`, `eth0`, `lo0`.
    readonly interfaceName: string;
    readonly address: string;
    readonly netmask: string;
    readonly family: NetworkInterfaceFamilyType;
    // Whether the address is loopback, which reaches nothing off this machine.
    readonly internal: boolean;
}

export interface NetworkInterfacesInterface {
    // Every address each interface holds now, read when asked, since an interface comes and goes with its network.
    readonly addresses: () => readonly NetworkInterfaceAddressInterface[];
}

const networkInterfaces = defineCapability<NetworkInterfacesInterface>('NetworkInterfaces', function() {
    return NativeNetworkInterfaces;
});

// The interfaces this work was handed, the innermost when runs are nested, or the machine's own outside every run.
export function currentNetworkInterfaces(): NetworkInterfacesInterface {
    return networkInterfaces.current();
}

// Runs work, and everything it awaits or schedules, on interfaces, answering what work answers.
export function runWithNetworkInterfaces<Result>(interfaces: NetworkInterfacesInterface, work: () => Result): Result {
    return networkInterfaces.runWith(interfaces, work);
}

// The door: each call goes to the interfaces in effect.
export const NetworkInterfaces: NetworkInterfacesInterface = {
    addresses: function() {
        return currentNetworkInterfaces().addresses();
    },
};
