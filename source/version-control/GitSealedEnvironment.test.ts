// Holds the sealed git environment to what it removes and sets, and to a real git under it reading none of a home's
// own configuration.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    currentProcess,
    processEnvironmentVariable,
    type ProcessInterface,
    runWithProcess,
} from '@nexus/source/system/Process';
import { Test } from '@nexus/source/testing/Test';
import { Git } from '@nexus/source/version-control/Git';
import {
    gitSealedEnvironmentChanges,
    GitSealedIdentity,
    sealGitForTestCase,
} from '@nexus/source/version-control/GitSealedEnvironment';

// What every seal sets, whatever it inherits, for the identity given.
function sealedSettings(name: string, email: string): Record<string, string> {
    return {
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_AUTHOR_NAME: name,
        GIT_AUTHOR_EMAIL: email,
        GIT_COMMITTER_NAME: name,
        GIT_COMMITTER_EMAIL: email,
        GIT_CONFIG_COUNT: '3',
        GIT_CONFIG_KEY_0: 'core.excludesFile',
        GIT_CONFIG_VALUE_0: '/dev/null',
        GIT_CONFIG_KEY_1: 'core.attributesFile',
        GIT_CONFIG_VALUE_1: '/dev/null',
        GIT_CONFIG_KEY_2: 'init.defaultBranch',
        GIT_CONFIG_VALUE_2: 'main',
    };
}

/*
 * A home holding every file git reads from one when it isn't sealed: a global configuration that names another
 * identity, signs every commit with a key that isn't there and runs a hook that refuses every commit, and the ignore
 * and attributes files git reads from ~/.config/git even when GIT_CONFIG_GLOBAL names no file. Answers the home.
 */
function writeLeakyHome(home: string): string {
    const hooks = Path.join(home, 'hooks');
    requireSuccessOutcome(
        File.write(Path.join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n', {
            createDirectories: true,
            permissions: 0o755,
        }),
    );
    requireSuccessOutcome(
        File.write(
            Path.join(home, '.gitconfig'),
            '[user]\n\tname = Leak\n\temail = leak@example.com\n[commit]\n\tgpgSign = true\n' +
                `[user]\n\tsigningKey = no-such-key\n[core]\n\thooksPath = ${hooks}\n[init]\n\tdefaultBranch = leak\n`,
        ),
    );
    requireSuccessOutcome(
        File.write(Path.join(home, '.config', 'git', 'ignore'), 'ignored-by-home\n', { createDirectories: true }),
    );
    requireSuccessOutcome(File.write(Path.join(home, '.config', 'git', 'attributes'), '* -text\n'));
    return home;
}

Test.group('gitSealedEnvironmentChanges', function() {
    Test.case('removes every GIT_ variable it inherits and sets the seal, leaving the rest', function() {
        const changes = gitSealedEnvironmentChanges({
            inherited: {
                PATH: '/usr/bin',
                HOME: '/Users/someone',
                GIT_DIR: '/a/hook/.git',
                GIT_INDEX_FILE: '/a/hook/.git/index',
                GIT_CONFIG_KEY_7: 'user.signingKey',
                GIT_EXEC_PATH: '/usr/libexec/git-core',
            },
        });
        Assert.equal(changes, {
            GIT_DIR: undefined,
            GIT_INDEX_FILE: undefined,
            GIT_CONFIG_KEY_7: undefined,
            GIT_EXEC_PATH: undefined,
            ...sealedSettings(GitSealedIdentity.name, GitSealedIdentity.email),
        });
    });

    Test.case('writes as the identity given', function() {
        const changes = gitSealedEnvironmentChanges({
            inherited: {},
            identity: { name: 'Worktrees', email: 'worktrees@example.com' },
        });
        Assert.equal(changes, sealedSettings('Worktrees', 'worktrees@example.com'));
    });

    Test.case('removes the GIT_ variables of the process in effect when given none to inherit', function() {
        const standIn: ProcessInterface = {
            ...currentProcess(),
            environmentVariables: function() {
                return { GIT_DIR: '/hook/.git', HOME: '/home/stand-in' };
            },
        };

        const changes = runWithProcess(standIn, function() {
            return gitSealedEnvironmentChanges();
        });

        Assert.equal(changes, { GIT_DIR: undefined, ...sealedSettings('Nexus Test', 'test@example.com') });
    });
});

Test.group('a sealed git', function() {
    Test.case(
        "reads none of a home's configuration: its identity, signing, hooks, ignore list or branch name",
        function(testContext) {
            const home = writeLeakyHome(testContext.temporaryDirectory());
            const directory = testContext.temporaryDirectory();
            const environmentChanges = { ...gitSealedEnvironmentChanges(), HOME: home, XDG_CONFIG_HOME: undefined };
            requireSuccessOutcome(Git.run(['init', '--quiet'], { directory, environmentChanges }));
            requireSuccessOutcome(File.write(Path.join(directory, 'ignored-by-home'), 'kept\n'));

            const untracked = Git.run(['ls-files', '--others', '--exclude-standard'], {
                directory,
                environmentChanges,
            });
            Assert.succeeded(untracked);
            Assert.equal(untracked.standardOutput, 'ignored-by-home\n');
            const attributes = Git.run(['check-attr', 'text', '--', 'ignored-by-home'], {
                directory,
                environmentChanges,
            });
            Assert.succeeded(attributes);
            Assert.equal(attributes.standardOutput, 'ignored-by-home: text: unspecified\n');

            requireSuccessOutcome(Git.run(['add', '--all'], { directory, environmentChanges }));
            requireSuccessOutcome(
                Git.run(['commit', '--quiet', '--message', 'sealed'], { directory, environmentChanges }),
            );
            const commit = Git.run(['cat-file', 'commit', 'HEAD'], { directory, environmentChanges });
            Assert.succeeded(commit);
            Assert.contains(commit.standardOutput, `author ${GitSealedIdentity.name} <${GitSealedIdentity.email}>`);
            Assert.doesNotContain(commit.standardOutput, 'gpgsig');
            const branch = Git.run(['symbolic-ref', '--short', 'HEAD'], { directory, environmentChanges });
            Assert.succeeded(branch);
            Assert.equal(branch.standardOutput, 'main\n');
        },
    );

    Test.case("keeps a repository's own hooks, which a test writes on purpose", function(testContext) {
        const directory = testContext.temporaryDirectory();
        const environmentChanges = gitSealedEnvironmentChanges();
        requireSuccessOutcome(Git.run(['init', '--quiet'], { directory, environmentChanges }));
        requireSuccessOutcome(
            File.write(Path.join(directory, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho refused >&2\nexit 1\n', {
                permissions: 0o755,
            }),
        );
        const commit = Git.run(['commit', '--quiet', '--allow-empty', '--message', 'held'], {
            directory,
            environmentChanges,
        });
        Assert.failed(commit, { message: 'git exited with code 1: refused' });
    });
});

Test.group('sealGitForTestCase', function() {
    Test.case('seals the git the code under test starts, for the rest of the case', function(testContext) {
        const directory = testContext.temporaryDirectory();
        const elsewhere = testContext.temporaryDirectory();
        requireSuccessOutcome(Directory.create(Path.join(elsewhere, 'not-a-repository')));
        testContext.setEnvironmentVariable('GIT_DIR', Path.join(elsewhere, 'not-a-repository'));

        sealGitForTestCase(testContext, { identity: { name: 'Case', email: 'case@example.com' } });

        Assert.equal(processEnvironmentVariable('GIT_DIR'), undefined);
        Assert.equal(processEnvironmentVariable('GIT_CONFIG_GLOBAL'), '/dev/null');
        requireSuccessOutcome(Git.run(['init', '--quiet'], { directory }));
        requireSuccessOutcome(Git.run(['commit', '--quiet', '--allow-empty', '--message', 'case'], { directory }));
        const author = Git.run(['log', '--format=%an <%ae>'], { directory });
        Assert.succeeded(author);
        Assert.equal(author.standardOutput, 'Case <case@example.com>\n');
    });
});
