// Holds Git.run and Git.runAsynchronously to what they hand git and what they answer, with real git in sealed scratch
// repositories, splitGitRecords to git's two ways of ending a record, and runGitCommand to the trimmed answer its
// callers read.

// Dependencies - Nexus
import { runWithEnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { environmentVariablesTestAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesTestAdapter';
import { Assert, Shape } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { type ProgramAdapterInterface, runWithProgram } from '@nexus/source/system/Program';
import type { ProgramResultType } from '@nexus/source/system/ProgramTypes';
import { scriptedBlockingRun } from '@nexus/source/testing/ProgramScript';
import { Test, type TestContext } from '@nexus/source/testing/Test';
import type { TestFakeOfType } from '@nexus/source/testing/TestFake';
import {
    Git,
    type GitRunAsynchronousOptionsInterface,
    runGitCommand,
    splitGitRecords,
} from '@nexus/source/version-control/Git';
import { sealGitForTestCase } from '@nexus/source/version-control/GitSealedEnvironment';

// The process id git ran as, which no case can know before its spawn returns it.
const anyProcessIdentifier = Shape.any(Number);

// A run of git by either of Git's two calls, so each case holds both to one answer.
type RunGitType = (
    gitArguments: readonly string[],
    options?: GitRunAsynchronousOptionsInterface,
) => Promise<ProgramResultType>;

const runners: readonly { readonly name: string; readonly runGit: RunGitType }[] = [
    {
        name: 'Git.run',
        runGit: async function(gitArguments, options) {
            return Git.run(gitArguments, options);
        },
    },
    {
        name: 'Git.runAsynchronously',
        runGit: async function(gitArguments, options) {
            return Git.runAsynchronously(gitArguments, options);
        },
    },
];

// A run of git for its bytes, by either of Git's two bytes calls.
type RunGitForBytesType = (
    gitArguments: readonly string[],
    options?: GitRunAsynchronousOptionsInterface,
) => Promise<ProgramResultType<Uint8Array>>;

const bytesRunners: readonly { readonly name: string; readonly runGit: RunGitForBytesType }[] = [
    {
        name: 'Git.runForBytes',
        runGit: async function(gitArguments, options) {
            return Git.runForBytes(gitArguments, options);
        },
    },
    {
        name: 'Git.runForBytesAsynchronously',
        runGit: async function(gitArguments, options) {
            return Git.runForBytesAsynchronously(gitArguments, options);
        },
    },
];

// The name git gives the blob holding "hello\n", which `git hash-object` prints on its own line.
const helloBlob = 'ce013625030ba8dba906f756967f9e9ca394464a';

// Seals the case's git and answers a new repository holding one committed file, a.txt.
function committedRepository(testContext: TestContext): string {
    sealGitForTestCase(testContext);
    const directory = testContext.temporaryDirectory();
    requireSuccessOutcome(Git.run(['init', '--quiet'], { directory }));
    requireSuccessOutcome(File.write(Path.join(directory, 'a.txt'), 'first\n'));
    requireSuccessOutcome(Git.run(['add', 'a.txt'], { directory }));
    requireSuccessOutcome(Git.run(['commit', '--quiet', '--message', 'first'], { directory }));
    return directory;
}

Test.group('Git.run and Git.runAsynchronously', function() {
    Test.table(
        'answers what git wrote untrimmed, so a line that opens with a space keeps it',
        runners,
        async function(testContext, runner) {
            const directory = committedRepository(testContext);
            requireSuccessOutcome(File.write(Path.join(directory, 'a.txt'), 'changed\n'));
            const result = await runner.runGit(['status', '--porcelain'], { directory });
            Assert.has(
                result,
                Shape.exactly({
                    outcome: 'Success',
                    standardOutput: ' M a.txt\n',
                    standardError: '',
                    exitCode: 0,
                    processIdentifier: anyProcessIdentifier,
                }),
            );
        },
    );

    Test.table('writes text input to git, which reads it to its end', runners, async function(testContext, runner) {
        sealGitForTestCase(testContext);
        const result = await runner.runGit(['hash-object', '--stdin'], { input: { text: 'hello\n' } });
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, `${helloBlob}\n`);
    });

    Test.table('writes bytes input to git as they are', runners, async function(testContext, runner) {
        sealGitForTestCase(testContext);
        const result = await runner.runGit(['hash-object', '--stdin'], {
            input: { bytes: new Uint8Array([0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x0a]) },
        });
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, `${helloBlob}\n`);
    });

    Test.table(
        "sets environmentChanges over git's environment, so an index of the caller's own is the one git reads",
        runners,
        async function(testContext, runner) {
            const directory = committedRepository(testContext);
            const index = Path.join(testContext.temporaryDirectory(), 'index');
            const environmentChanges = { GIT_INDEX_FILE: index };
            requireSuccessOutcome(
                Git.run(['update-index', '--add', '--cacheinfo', `100644,${helloBlob},b.txt`], {
                    directory,
                    environmentChanges,
                }),
            );
            const own = await runner.runGit(['ls-files'], { directory, environmentChanges });
            Assert.succeeded(own);
            Assert.equal(own.standardOutput, 'b.txt\n');
            const repositoryIndex = await runner.runGit(['ls-files'], { directory });
            Assert.succeeded(repositoryIndex);
            Assert.equal(repositoryIndex.standardOutput, 'a.txt\n');
        },
    );

    Test.table(
        'removes an inherited variable environmentChanges sets to undefined',
        runners,
        async function(testContext, runner) {
            const directory = committedRepository(testContext);
            testContext.setEnvironmentVariable('GIT_INDEX_FILE', Path.join(testContext.temporaryDirectory(), 'empty'));
            const result = await runner.runGit(['ls-files'], {
                directory,
                environmentChanges: { GIT_INDEX_FILE: undefined },
            });
            Assert.succeeded(result);
            Assert.equal(result.standardOutput, 'a.txt\n');
        },
    );

    Test.table(
        "ignoringInheritedRepository finds the repository from directory alone, past a hook's GIT_DIR",
        runners,
        async function(testContext, runner) {
            const directory = committedRepository(testContext);
            const other = committedRepository(testContext);
            testContext.setEnvironmentVariable('GIT_DIR', Path.join(other, '.git'));
            const realDirectory = requireSuccessOutcome(File.realPath(directory)).realPath;
            const realOther = requireSuccessOutcome(File.realPath(other)).realPath;

            const inherited = await runner.runGit(['rev-parse', '--absolute-git-dir'], { directory });
            Assert.succeeded(inherited);
            Assert.equal(inherited.standardOutput, `${Path.join(realOther, '.git')}\n`);
            const ignoring = await runner.runGit(['rev-parse', '--absolute-git-dir'], {
                directory,
                ignoringInheritedRepository: true,
            });
            Assert.succeeded(ignoring);
            Assert.equal(ignoring.standardOutput, `${Path.join(realDirectory, '.git')}\n`);
        },
    );

    Test.table(
        "answers ExitedWithCode with git's exit code and what it wrote to standard error",
        runners,
        async function(testContext, runner) {
            sealGitForTestCase(testContext);
            const directory = testContext.temporaryDirectory();
            const result = await runner.runGit(['rev-parse', 'HEAD'], {
                directory,
                environmentChanges: { GIT_CEILING_DIRECTORIES: Path.directory(directory) },
            });
            Assert.failed(result);
            Assert.equal(result.failure, 'ExitedWithCode');
            Assert.equal(result.exitCode, 128);
            Assert.startsWith(result.standardError, 'fatal: not a git repository');
            Assert.startsWith(result.message, 'git exited with code 128: fatal: not a git repository');
        },
    );

    Test.table(
        'answers Success with the code for an exit code the caller accepts, and a failure for one it does not',
        runners,
        async function(testContext, runner) {
            const directory = committedRepository(testContext);
            requireSuccessOutcome(File.write(Path.join(directory, 'a.txt'), 'changed\n'));
            const accepted = await runner.runGit(['diff', '--quiet'], { directory, acceptedExitCodes: [0, 1] });
            Assert.has(
                accepted,
                Shape.exactly({
                    outcome: 'Success',
                    standardOutput: '',
                    standardError: '',
                    exitCode: 1,
                    processIdentifier: anyProcessIdentifier,
                }),
            );
            const unaccepted = await runner.runGit(['diff', '--quiet'], { directory });
            Assert.failed(unaccepted, { message: 'git exited with code 1' });
            Assert.equal(unaccepted.exitCode, 1);
        },
    );

    Test.table(
        'answers ExitedWithCode for an exit with zero the caller left out',
        runners,
        async function(testContext, runner) {
            const directory = committedRepository(testContext);
            const result = await runner.runGit(['diff', '--quiet'], { directory, acceptedExitCodes: [1] });
            Assert.has(
                result,
                Shape.exactly({
                    outcome: 'Failure',
                    failure: 'ExitedWithCode',
                    message: 'git exited with code 0',
                    command: 'git',
                    code: undefined,
                    exitCode: 0,
                    signal: undefined,
                    processIdentifier: anyProcessIdentifier,
                    standardOutput: '',
                    standardError: '',
                }),
            );
        },
    );

    Test.table(
        'reads past 1 MiB without being asked, and answers OutputTooLarge past a bound the caller sets',
        runners,
        async function(testContext, runner) {
            const directory = committedRepository(testContext);
            const large = 'x'.repeat(2 * 1024 * 1024);
            // Bounded, so a git left waiting for the end of its input fails in seconds rather than holding the run.
            const written = Git.run(['hash-object', '-w', '--stdin'], {
                directory,
                input: { text: large },
                timeoutInMilliseconds: 30_000,
            });
            Assert.succeeded(written);
            const blob = written.standardOutput.trimEnd();

            const read = await runner.runGit(['cat-file', 'blob', blob], { directory });
            Assert.succeeded(read);
            Assert.equal(read.standardOutput.length, large.length);
            const bounded = await runner.runGit(['cat-file', 'blob', blob], { directory, maximumOutputBytes: 1024 });
            Assert.failed(bounded, { message: 'git wrote more than 1024 bytes and was stopped' });
            Assert.equal(bounded.failure, 'OutputTooLarge');
        },
    );

    Test.table(
        'answers NotFound when no git is on the path, never an empty success',
        runners,
        async function(testContext, runner) {
            sealGitForTestCase(testContext);
            const result = await runner.runGit(['--version'], {
                environmentChanges: { PATH: testContext.temporaryDirectory() },
            });
            Assert.failed(result, { message: 'cannot run git: no such program' });
            Assert.equal(result.failure, 'NotFound');
        },
    );

    Test.table(
        'throws a RangeError for accepted exit codes no run could answer, from both calls',
        [
            { name: 'no code at all', acceptedExitCodes: [] },
            { name: 'a code below zero', acceptedExitCodes: [0, -1] },
            { name: 'a code past 255', acceptedExitCodes: [256] },
            { name: 'a code in part', acceptedExitCodes: [1.5] },
        ],
        async function(testContext, row) {
            Assert.throws(
                function() {
                    return Git.run(['--version'], { acceptedExitCodes: row.acceptedExitCodes });
                },
                { name: 'RangeError' },
            );
            await Assert.rejects(Git.runAsynchronously(['--version'], { acceptedExitCodes: row.acceptedExitCodes }), {
                name: 'RangeError',
            });
        },
    );
});

Test.group('Git.runForBytes and Git.runForBytesAsynchronously', function() {
    Test.table(
        'answers what git wrote as the bytes it wrote, never decoded as text',
        bytesRunners,
        async function(testContext, runner) {
            const directory = committedRepository(testContext);
            const content = new Uint8Array([0xef, 0xbb, 0xbf, 0xff, 0x00, 0xfe, 0x0a]);
            const written = Git.run(['hash-object', '-w', '--stdin'], { directory, input: { bytes: content } });
            Assert.succeeded(written);
            const result = await runner.runGit(['cat-file', 'blob', written.standardOutput.trimEnd()], { directory });
            Assert.has(
                result,
                Shape.exactly({
                    outcome: 'Success',
                    standardOutput: content,
                    standardError: '',
                    exitCode: 0,
                    processIdentifier: anyProcessIdentifier,
                }),
            );
        },
    );

    Test.table(
        'answers a failure with what git wrote to standard error as text',
        bytesRunners,
        async function(testContext, runner) {
            const directory = committedRepository(testContext);
            const result = await runner.runGit(['cat-file', 'blob', 'no-such-object'], { directory });
            Assert.failed(result);
            Assert.equal(result.failure, 'ExitedWithCode');
            Assert.equal(result.exitCode, 128);
            Assert.equal(result.standardOutput, new Uint8Array());
            Assert.startsWith(result.standardError, 'fatal: ');
        },
    );
});

Test.group('splitGitRecords', function() {
    Test.table(
        'splits -z output into its records',
        [
            { name: 'no output', text: '', records: [] },
            { name: 'records each ended by a zero byte, as ls-files -z writes', text: 'a\0b\0', records: ['a', 'b'] },
            { name: 'records separated by a zero byte, as log -z writes', text: 'a\0b', records: ['a', 'b'] },
            { name: 'an empty record between two', text: 'a\0\0b\0', records: ['a', '', 'b'] },
            {
                name: 'names holding a newline and spaces',
                text: 'one\ntwo\0 three \0',
                records: ['one\ntwo', ' three '],
            },
        ],
        function(testContext, row) {
            Assert.equal(splitGitRecords(row.text), row.records);
        },
    );

    Test.case('reads paths git would quote in its line output', function(testContext) {
        const directory = committedRepository(testContext);
        requireSuccessOutcome(File.write(Path.join(directory, 'line\nbreak'), ''));
        requireSuccessOutcome(File.write(Path.join(directory, ' spaced é'), ''));
        const listed = Git.run(['ls-files', '-z', '--others'], { directory });
        Assert.succeeded(listed);
        Assert.equal(splitGitRecords(listed.standardOutput), [' spaced é', 'line\nbreak']);
    });
});

Test.group('runGitCommand', function() {
    Test.case('answers what git wrote trimmed, and ok', function(testContext) {
        const directory = committedRepository(testContext);
        const result = runGitCommand(['ls-files'], directory);
        Assert.equal(result, { stdout: 'a.txt', stderr: '', ok: true });
    });

    Test.case('answers not ok with what git wrote to standard error, trimmed', function(testContext) {
        const directory = committedRepository(testContext);
        const result = runGitCommand(['rev-parse', '--verify', 'no-such-branch'], directory);
        Assert.equal(result.ok, false);
        Assert.equal(result.stdout, '');
        Assert.equal(result.stderr, 'fatal: Needed a single revision');
    });
});

Test.group('Git, through the Program and the process in effect', function() {
    // A Program that runs nothing, answering each run with the command line it was asked for.
    function recordingProgram(testContext: TestContext): TestFakeOfType<ProgramAdapterInterface> {
        return testContext.fakeOf<ProgramAdapterInterface>('Program', {
            runBlocking: function(specification) {
                return scriptedBlockingRun({
                    processIdentifier: 7,
                    standardOutput: `${specification.command} ${specification.commandArguments.join(' ')}\n`,
                });
            },
        });
    }

    Test.case('runs each git command through the Program in effect, which sees it', function(testContext) {
        const program = recordingProgram(testContext);

        const result = runWithProgram(program, function() {
            return runGitCommand(['rev-parse', 'HEAD'], '/stand-in');
        });

        Assert.equal(result, { stdout: 'git rev-parse HEAD', stderr: '', ok: true });
        Assert.has(program.calls.runBlocking, [
            [
                {
                    command: 'git',
                    commandArguments: ['rev-parse', 'HEAD'],
                    maximumOutputBytes: 1024 * 1024,
                    directory: '/stand-in',
                },
            ],
        ]);
    });

    Test.case('leaves out the inherited repository from the variables in effect', function(testContext) {
        const program = recordingProgram(testContext);
        const variables = environmentVariablesTestAdapter({
            PATH: '/usr/bin',
            GIT_DIR: '/hook/.git',
            GIT_INDEX_FILE: '/hook/index',
        });

        const ran = runWithEnvironmentVariables(variables, function() {
            return runWithProgram(program, function() {
                return Git.run(['status'], { ignoringInheritedRepository: true });
            });
        });

        Assert.succeeded(ran);
        Assert.equal(program.calls.runBlocking[0]?.[0].environment, { PATH: '/usr/bin' });
    });
});
