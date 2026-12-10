/*
 * git sealed from the machine it runs on, for a test. A test's git must read the same on every machine, and the
 * machine's own git configuration signs commits with a key, runs the house's hooks and names its own identity, any of
 * which makes a scratch repository's commit fail or differ. A sealed git reads no system or global configuration file,
 * commits as a fixed identity, and inherits none of the GIT_ variables around it, as a test run from a hook carries
 * GIT_DIR and GIT_INDEX_FILE. Signing and hooks come only from configuration, so with the global and system files
 * gone a test's repository has neither, unless the test writes its own into the repository, as some do on purpose.
 *
 * Two forms: gitSealedEnvironmentChanges, the changes for a test's own git to run with, as Git.run's
 * environmentChanges, which only builds them and changes nothing; and sealGitForTestCase, which makes the same changes
 * to the variables in effect (EnvironmentVariables.ts) for the rest of a case, so the git the code under test starts
 * is sealed too.
 */

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import type { TestContext } from '@nexus/source/testing/Test';

// Who a commit or a tag says wrote it.
export interface GitIdentityInterface {
    readonly name: string;
    readonly email: string;
}

// The identity a sealed git writes as, unless the test names its own. example.com is reserved, so it is no one's.
export const GitSealedIdentity: GitIdentityInterface = { name: 'Nexus Test', email: 'test@example.com' };

export interface GitSealedEnvironmentOptionsInterface {
    // Who the sealed git writes commits and tags as. Absent is GitSealedIdentity.
    readonly identity?: GitIdentityInterface;
    // The environment the seal is laid over, whose GIT_ variables it removes. Absent is the variables in effect.
    readonly inherited?: DictionaryType<string | undefined>;
}

/*
 * Settings a sealed git runs under, given as command-line configuration through GIT_CONFIG_COUNT, which outranks every
 * configuration file:
 * - core.excludesFile and core.attributesFile: git reads ~/.config/git/ignore and ~/.config/git/attributes by default
 *   even when GIT_CONFIG_GLOBAL names no file, so a machine's own ignore list would decide what a test's
 *   `ls-files --others --exclude-standard` lists. /dev/null is an empty one. A repository's .gitignore and
 *   .gitattributes still apply.
 * - init.defaultBranch: git's own default is master and a machine's configuration may name another, so every
 *   repository a test creates starts on main.
 */
const sealedSettings: readonly (readonly [string, string])[] = [
    ['core.excludesFile', '/dev/null'],
    ['core.attributesFile', '/dev/null'],
    ['init.defaultBranch', 'main'],
];

/*
 * The changes to an environment that seal git: every GIT_ variable inherited removed, as undefined, then no system
 * file, no global file, the identity, and the sealed settings. Laid over the environment it was given, as Git.run's
 * environmentChanges are, they leave everything that isn't git's alone.
 *
 * @example
 * const environmentChanges = gitSealedEnvironmentChanges();
 * requireSuccessOutcome(Git.run(['init', '--quiet'], { directory, environmentChanges }));
 */
export function gitSealedEnvironmentChanges(
    options: GitSealedEnvironmentOptionsInterface = {},
): DictionaryType<string | undefined> {
    const changes: DictionaryType<string | undefined> = {};
    for(const name of Object.keys(options.inherited ?? EnvironmentVariables.all())) {
        if(name.startsWith('GIT_')) {
            changes[name] = undefined;
        }
    }
    const identity = options.identity ?? GitSealedIdentity;
    changes.GIT_CONFIG_NOSYSTEM = '1';
    changes.GIT_CONFIG_GLOBAL = '/dev/null';
    changes.GIT_AUTHOR_NAME = identity.name;
    changes.GIT_AUTHOR_EMAIL = identity.email;
    changes.GIT_COMMITTER_NAME = identity.name;
    changes.GIT_COMMITTER_EMAIL = identity.email;
    changes.GIT_CONFIG_COUNT = String(sealedSettings.length);
    sealedSettings.forEach(function([key, value], index) {
        changes[`GIT_CONFIG_KEY_${String(index)}`] = key;
        changes[`GIT_CONFIG_VALUE_${String(index)}`] = value;
    });
    return changes;
}

/*
 * Seals git in the variables in effect for the rest of the case, through the case's own setEnvironmentVariable, which
 * sets each one on the EnvironmentVariables capability, so every git started after it, the test's and the code under
 * test's, runs sealed, and the variables are put back when the case ends. A case that runs at once with others is
 * refused it, as setEnvironmentVariable is; such a case hands gitSealedEnvironmentChanges to its git instead.
 *
 * @example
 * sealGitForTestCase(testContext);
 * const directory = testContext.temporaryDirectory();
 * requireSuccessOutcome(Git.run(['init', '--quiet'], { directory }));
 */
export function sealGitForTestCase(
    testContext: TestContext,
    options: Pick<GitSealedEnvironmentOptionsInterface, 'identity'> = {},
): void {
    for(const [name, value] of Object.entries(gitSealedEnvironmentChanges(options))) {
        testContext.setEnvironmentVariable(name, value);
    }
}
