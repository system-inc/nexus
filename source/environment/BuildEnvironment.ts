/*
 * The world a build names for the code it bundles, which the program enters the first time a capability is asked and no
 * entry has entered one. A program Node runs, a script or a test, has no build that names one, so this module names
 * none and the program's entry enters its environment as it starts.
 *
 * A bundler names a world by aliasing this module: Structure's Next configuration points a page's bundle at
 * BuildWebBrowserEnvironment.ts, a server bundle a Cloudflare Worker runs at BuildCloudflareWorkerEnvironment.ts, and
 * any other server bundle at BuildNodeEnvironment.ts. A bundle needs the build to name it, since the framework starts
 * isolates of its own, a worker process or thread or a Worker's isolate, that evaluate the bundle without running any
 * entry of the program's first.
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';

// The environment a build names, read when first asked rather than as this loads, or undefined where no build names one.
export const buildEnvironment: (() => EnvironmentInterface) | undefined = undefined;
