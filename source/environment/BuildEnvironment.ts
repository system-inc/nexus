/*
 * The world a build names for the code it bundles, which the program enters the first time a capability is asked and no
 * entry has entered one. A program Node runs, a script or a test, has no build that names one, so this module names
 * none and the program's entry enters its environment as it starts.
 *
 * A bundler names a world by aliasing this module: Structure's Next configuration points server bundles at
 * BuildNodeEnvironment.ts and a page's at BuildBrowserEnvironment.ts. A bundle needs the build to name it, since the
 * framework starts isolates of its own, a worker process or thread, that evaluate the bundle without running any entry
 * of the program's first.
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';

// The environment a build names, read when first asked rather than as this loads, or undefined where no build names one.
export const buildEnvironment: (() => EnvironmentInterface) | undefined = undefined;
