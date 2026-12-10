/*
 * What a page bundle's build aliases BuildEnvironment.ts to, so the page runs in a browser's environment (see
 * BuildEnvironment.ts).
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { BrowserEnvironment } from '@nexus/source/environment/environments/BrowserEnvironment';

// A browser's environment, read when first asked, since this loads inside the cycle Environment.ts and the capabilities
// make.
export function buildEnvironment(): EnvironmentInterface {
    return BrowserEnvironment;
}
