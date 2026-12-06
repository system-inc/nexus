// Installs a pnpm project's dependencies into the tree under test, for a project to hand its installUnderTest: offline,
// from the tree's own pnpm-lock.yaml, against the store the box already holds.

// Dependencies - Nexus
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import { StewardCommandNotNow } from '@nexus/source/steward/commands/StewardCommandNotNow';
import type { FailureInterface } from '@nexus/source/steward/report/StewardReportObjects';

// What pnpm prints for a dependency an offline install can't take from the box's store: the package's tarball, as
// ERR_PNPM_NO_OFFLINE_TARBALL, or its metadata, as ERR_PNPM_NO_OFFLINE_META.
const offlineMissPattern = /ERR_PNPM_NO_OFFLINE_[A-Z_]+/u;

// What pnpm prints for a frozen install the candidate's own files refuse: a lockfile out of date with its package.json,
// one whose settings don't match the project's, or none at all.
const lockfileProblemPattern = /ERR_PNPM_(?:OUTDATED_LOCKFILE|LOCKFILE_CONFIG_MISMATCH|NO_LOCKFILE)\b/u;

// The arguments pnpm installs with: never the network, never a change to the lockfile, and the virtual store inside
// the tree whatever the box's configuration names. A virtual store elsewhere is shared with every other install on the
// box, the checkout's among them, and a tool that resolves packages only under the tree's root, as Next's Turbopack
// does, refuses one linked outside it.
export const PnpmInstallUnderTestArguments: readonly string[] = [
    'install',
    '--offline',
    '--frozen-lockfile',
    '--virtual-store-dir',
    'node_modules/.pnpm',
];

/*
 * Runs `pnpm install --offline --frozen-lockfile`, its virtual store in the tree, in the tree under test, as a tool
 * marked underTest, and answers nothing once it passes. A dependency the box's store lacks is the box's gap, so it
 * throws StewardCommandNotNow, naming pnpm's own line for it. A lockfile that doesn't match its package.json is the
 * candidate's fault, and any other exit fails too; each answers the Failure every step that asks for the tree records,
 * with pnpm's last lines. It reads no tree of its own, since the context the run hands the hook runs its underTest
 * tools in the work tree already.
 */
export async function pnpmInstallUnderTest(
    context: StewardCommandContext,
): Promise<Omit<FailureInterface, 'type' | 'step'> | undefined> {
    const result = await context.runTool({ name: 'pnpm', arguments: PnpmInstallUnderTestArguments, underTest: true });
    if(!result.failed()) {
        return undefined;
    }
    const lines = result.lines();
    const said = result.outputText().split('\n');
    const offlineMiss = said.find((line) => offlineMissPattern.test(line));
    if(offlineMiss !== undefined) {
        throw new StewardCommandNotNow(
            `pnpm can't install the candidate's dependencies offline, since the box's store lacks one: ${offlineMiss.trim()}`,
        );
    }
    const lockfileProblem = said.find((line) => lockfileProblemPattern.test(line));
    if(lockfileProblem !== undefined) {
        return {
            message: `the candidate's pnpm-lock.yaml doesn't match its package.json, so its dependencies can't be installed: ${lockfileProblem.trim()}`,
            ...(lines !== undefined ? { lines } : {}),
        };
    }
    return {
        message: `pnpm install exited ${String(result.exitCode)}, so the candidate's dependencies weren't installed`,
        ...(lines !== undefined ? { lines } : {}),
    };
}
