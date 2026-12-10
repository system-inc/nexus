/*
 * What a server bundle's build aliases BuildEnvironment.ts to, so every isolate that evaluates the bundle runs in Node's
 * environment (see BuildEnvironment.ts).
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { NodeEnvironment } from '@nexus/source/environment/environments/NodeEnvironment';

// Node's environment, read when first asked, since this loads inside the cycle Environment.ts and the capabilities
// make.
export function buildEnvironment(): EnvironmentInterface {
    return NodeEnvironment;
}
