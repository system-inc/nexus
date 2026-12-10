/*
 * The test environment: Node's adapters, every one but the time zone, named Test, so a failure says it happened in a
 * test's world rather than a program's. Its time zone is UTC, whatever the machine's, so a date a test formats reads
 * the same on every machine and in every season; a case writes for another zone with runWithTimeZone. Like Node's, it
 * carries no cookie jar, and a case that reads or writes a page's cookies is handed one of its own with runWithCookies.
 * EnterTestEnvironment.ts enters it, and pins the host's zone to the same UTC; Test.ts imports that first of all.
 *
 * testWorldStamp says the world a test run happened in, the environment, nexus's commit, the time zone and the run's
 * seed, so a failure printed with it names everything needed to make it happen again.
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { NodeEnvironment } from '@nexus/source/environment/environments/NodeEnvironment';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { TimeZone } from '@nexus/source/time/TimeZone';
import { timeZoneFixedAdapter } from '@nexus/source/time/time-zone/TimeZoneFixedAdapter';

// The time zone a test runs in, whatever the machine's, so a date read or printed in local time reads the same on
// every machine and in every season.
export const TestTimeZone = 'UTC';

export const TestEnvironment: EnvironmentInterface &
    Required<Omit<EnvironmentInterface, 'posix' | 'cookies' | 'capabilitiesAskedFor'>> = {
    ...NodeEnvironment,
    name: 'Test',
    timeZone: timeZoneFixedAdapter(TestTimeZone),
    capabilitiesAskedFor: {
        Cookies: 'run the case under runWithCookies with cookiesTestAdapter(), a jar of its own',
    },
};

// Nexus's root, the directory above source/.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// A file's text, or undefined when it can't be read.
function textOf(path: string): string | undefined {
    const read = File.readText(path);
    return read.outcome === 'Success' ? read.text : undefined;
}

// The directory git keeps nexus's history in: .git itself, or the one a submodule's .git file names.
function gitDirectory(): string | undefined {
    const dotGit = Path.join(nexusRoot, '.git');
    const pointer = textOf(dotGit);
    if(pointer === undefined) {
        return File.exists(dotGit) ? dotGit : undefined;
    }
    const named = /^gitdir: (.+)$/mu.exec(pointer)?.[1];
    return named === undefined ? undefined : Path.absolute(named.trim(), nexusRoot);
}

// The commit a ref names, read from its loose file or from packed-refs.
function commitOfReference(directory: string, reference: string): string | undefined {
    const loose = textOf(Path.join(directory, reference))?.trim();
    if(loose !== undefined) {
        return loose;
    }
    const packed = textOf(Path.join(directory, 'packed-refs')) ?? '';
    for(const line of packed.split('\n')) {
        const [commit, name] = line.split(' ');
        if(name === reference) {
            return commit;
        }
    }
    return undefined;
}

let nexusCommit: string | undefined;

// The commit nexus's checkout is at, its first twelve characters, read from git's files without running git, or
// 'an unknown commit' where there is no history, as in an extract of the tree.
export function nexusVersion(): string {
    if(nexusCommit === undefined) {
        const directory = gitDirectory();
        const head = directory === undefined ? undefined : textOf(Path.join(directory, 'HEAD'))?.trim();
        const reference = head?.startsWith('ref: ') ? head.slice('ref: '.length) : undefined;
        const commit =
            directory === undefined || reference === undefined ? head : commitOfReference(directory, reference);
        nexusCommit = commit === undefined ? 'an unknown commit' : `commit ${commit.slice(0, 12)}`;
    }
    return nexusCommit;
}

// The world a test run happened in, as a failure says it: 'the Test environment, nexus at commit 0575fe407912, time
// zone UTC, seed 1234'.
export function testWorldStamp(environmentName: string, seed: number): string {
    const timeZone = TimeZone.current();
    return `the ${environmentName} environment, nexus at ${nexusVersion()}, time zone ${timeZone}, seed ${String(seed)}`;
}
