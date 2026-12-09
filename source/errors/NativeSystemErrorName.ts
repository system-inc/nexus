// Dependencies - Node
import * as NodeUtil from 'node:util';

// The name of a positive errno reported by a native call, for example `ENOENT`.
export function systemErrorName(errorNumber: number): string {
    return NodeUtil.getSystemErrorName(-errorNumber);
}
