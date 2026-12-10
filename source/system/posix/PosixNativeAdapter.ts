/*
 * POSIX's numbers as Node reads them from the system it runs on: the signal numbers node:os holds and the errno names
 * node:util gives. Node's getSystemErrorName takes errno negated, as libuv reports it, so the negation stays here and a
 * caller speaks the positive errno a system call reported.
 */

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import type { PosixAdapterInterface } from '@nexus/source/system/Posix';

export const PosixNativeAdapter: PosixAdapterInterface = {
    signalNumber: function(signal) {
        if(!Object.hasOwn(NodeOperatingSystem.constants.signals, signal)) {
            throw new Error(`this host has no signal named ${signal}`);
        }
        return NodeOperatingSystem.constants.signals[signal];
    },
    errorName: function(errorNumber) {
        return NodeUtil.getSystemErrorName(-errorNumber);
    },
};
