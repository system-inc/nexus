/*
 * What a Cloudflare Worker's build aliases BuildEnvironment.ts to, so the server bundle a Worker runs enters a Worker's
 * environment rather than Node's, whose natives a Worker doesn't have (see BuildEnvironment.ts).
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { CloudflareWorkerEnvironment } from '@nexus/source/environment/environments/CloudflareWorkerEnvironment';

// A Cloudflare Worker's environment, read when first asked, since this loads inside the cycle Environment.ts and the
// capabilities make.
export function buildEnvironment(): EnvironmentInterface {
    return CloudflareWorkerEnvironment;
}
