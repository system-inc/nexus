// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';

// The POSIX signal number on this host, for exit status and wait status encodings.
export function signalNumber(signal: NodeJS.Signals): number {
    return NodeOperatingSystem.constants.signals[signal];
}
