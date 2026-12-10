// Dependencies - Nexus
import { formatSource, FormatSourceError } from '@nexus/code-quality/format/FormatSource';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { processWorkingDirectory } from '@nexus/source/system/Process';
import type { ProgramResultType, ProgramRunAsynchronousOptionsInterface } from '@nexus/source/system/ProgramTypes';
import { Test } from '@nexus/source/testing/Test';

// Where the project's own cohere would be linked, as formatSource looks for it first.
const installedDirectory = Path.join(processWorkingDirectory(), 'node_modules', '.bin');

function succeeded(standardOutput: string): ProgramResultType {
    return { outcome: 'Success', exitCode: 0, processIdentifier: 7, standardOutput, standardError: '' };
}

function failed(processIdentifier: number | undefined): ProgramResultType {
    return {
        outcome: 'Failure',
        failure: processIdentifier === undefined ? 'NotFound' : 'ExitedWithCode',
        message: processIdentifier === undefined ? 'spawn cohere ENOENT' : 'cohere exited with code 2',
        command: 'cohere',
        code: processIdentifier === undefined ? 'ENOENT' : undefined,
        exitCode: processIdentifier === undefined ? undefined : 2,
        signal: undefined,
        processIdentifier,
        standardOutput: '',
        standardError: 'a parse error',
    };
}

Test.group('formatSource', function() {
    Test.case(
        'runs the project cohere over the source on standard input and answers what it writes',
        async function(testContext) {
            testContext.setEnvironmentVariable('COHERE_BINARY', undefined);
            const runAsynchronously = testContext.fake<
                [
                    command: string,
                    commandArguments: readonly string[],
                    options?: ProgramRunAsynchronousOptionsInterface,
                ],
                Promise<ProgramResultType>
            >(function() {
                return Promise.resolve(succeeded('const a = 1;\n'));
            });
            const formatted = await formatSource('const a=1', 'source/A.ts', {
                file: {
                    exists: function(path) {
                        return path.startsWith(installedDirectory);
                    },
                },
                program: {
                    findOnPath: function() {
                        return undefined;
                    },
                    runAsynchronously,
                },
            });
            Assert.equal(formatted, 'const a = 1;\n');
            Assert.equal(runAsynchronously.calls.length, 1);
            const [command, commandArguments, options] = runAsynchronously.calls[0] ?? [];
            Assert.true(command?.startsWith(installedDirectory) ?? false);
            Assert.equal(commandArguments, ['--fix', '--format', '--stdin-filepath', 'source/A.ts']);
            Assert.has(options, { input: { text: 'const a=1' }, environmentChanges: { COHERE_BINARY: undefined } });
        },
    );

    Test.case('finds cohere on PATH when the project has none of its own', async function(testContext) {
        testContext.setEnvironmentVariable('COHERE_BINARY', undefined);
        const runAsynchronously = testContext.fake(function(command: string): Promise<ProgramResultType> {
            return Promise.resolve(succeeded(command));
        });
        const formatted = await formatSource('x', 'A.ts', {
            file: {
                exists: function() {
                    return false;
                },
            },
            program: {
                findOnPath: function() {
                    return '/opt/cohere/bin/cohere';
                },
                runAsynchronously,
            },
        });
        Assert.equal(formatted, '/opt/cohere/bin/cohere');
    });

    Test.case('refuses, naming where it looked, when no cohere is found', async function(testContext) {
        testContext.setEnvironmentVariable('COHERE_BINARY', undefined);
        const refusal = await Assert.rejects(
            formatSource('x', 'A.ts', {
                file: {
                    exists: function() {
                        return false;
                    },
                },
                program: {
                    findOnPath: function() {
                        return undefined;
                    },
                    runAsynchronously: async function() {
                        return succeeded('');
                    },
                },
            }),
            { name: 'FormatSourceError', message: /no cohere binary found/ },
        );
        Assert.true(refusal instanceof FormatSourceError && refusal.failure === 'CohereNotFound');
    });

    Test.case(
        'refuses an override naming a binary that is not there, even with a cohere on PATH',
        async function(testContext) {
            testContext.setEnvironmentVariable('COHERE_BINARY', '/missing/cohere');
            const refusal = await Assert.rejects(
                formatSource('x', 'A.ts', {
                    file: {
                        exists: function() {
                            return false;
                        },
                    },
                    program: {
                        findOnPath: function() {
                            return '/opt/cohere/bin/cohere';
                        },
                        runAsynchronously: async function() {
                            return succeeded('');
                        },
                    },
                }),
                { name: 'FormatSourceError' },
            );
            Assert.true(refusal instanceof FormatSourceError && refusal.failure === 'OverrideMissing');
        },
    );

    Test.table(
        'tells a cohere that would not start from one that failed',
        [
            { name: 'not started', processIdentifier: undefined, failure: 'CohereNotRunnable' },
            { name: 'exited with a failure', processIdentifier: 7, failure: 'CohereFailed' },
        ],
        async function(testContext, row) {
            testContext.setEnvironmentVariable('COHERE_BINARY', '/opt/cohere/bin/cohere');
            const refusal = await Assert.rejects(
                formatSource('x', 'A.ts', {
                    file: {
                        exists: function() {
                            return true;
                        },
                    },
                    program: {
                        findOnPath: function() {
                            return undefined;
                        },
                        runAsynchronously: async function() {
                            return failed(row.processIdentifier);
                        },
                    },
                }),
                { name: 'FormatSourceError' },
            );
            Assert.true(refusal instanceof FormatSourceError && refusal.failure === row.failure);
        },
    );
});
