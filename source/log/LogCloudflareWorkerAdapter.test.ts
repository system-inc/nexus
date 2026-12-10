// Holds the Worker's log to Base's envelope and to the console method each level goes to, the routing run in a child
// whose console the script replaces, since this process's console is the test runner's.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { logCloudflareWorkerEnvelope } from '@nexus/source/log/LogCloudflareWorkerAdapter';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

// An error naming itself, as Base's errors do.
class NamedFailure extends Error {
    readonly identifier = 'AccountNotActive';
    override readonly name = 'NamedFailure';
}

// Runs a child that makes a Worker log with options and runs the statements given against it as log, answering each
// console call it made, one line each: the method and the envelope's level, identifier and data.
function consoleCallsInChild(options: string, statements: string): string {
    const adapterModule = Path.join(import.meta.dirname, 'LogCloudflareWorkerAdapter.ts');
    const script =
        `import { logCloudflareWorkerAdapter } from ${encodeJson(adapterModule)};\n` +
        "for(const method of ['error', 'warn', 'log', 'info', 'debug']) {\n" +
        '    console[method] = function(envelope) {\n' +
        "        const said = [envelope.marker, envelope.source, envelope.level, envelope.identifier].join(' ');\n" +
        "        process.stdout.write(method + ' ' + said + '\\n');\n" +
        '    };\n' +
        '}\n' +
        `const log = logCloudflareWorkerAdapter(${options});\n` +
        `${statements}\n`;
    const result = Program.run(Process.runtimePath(), ['--import', 'tsx', '--input-type=module', '--eval', script]);
    Assert.succeeded(result);
    return result.standardOutput;
}

Test.group('logCloudflareWorkerEnvelope', function() {
    Test.case(
        'reads the identifier off the first string, the error fields off the error, and the rest as data',
        function() {
            const failure = new NamedFailure('the account is closed');

            const envelope = logCloudflareWorkerEnvelope('ApiWorker', 'Error', [
                'OrderProcessingFailed',
                { orderIdentifier: 'ORD-1' },
                failure,
            ]);

            Assert.equal(envelope, {
                marker: 'base:log/1',
                source: 'ApiWorker',
                identifier: 'OrderProcessingFailed',
                level: 'error',
                data: { orderIdentifier: 'ORD-1' },
                message: 'the account is closed',
                stackTrace: failure.stack ?? null,
                errorName: 'NamedFailure',
                errorIdentifier: 'AccountNotActive',
            });
        },
    );

    Test.case('says free text with no error as its message, and more than one other value as values', function() {
        const envelope = logCloudflareWorkerEnvelope('ApiWorker', 'Warning', ['slow answer from', 'host', 1200]);

        Assert.equal(envelope, {
            marker: 'base:log/1',
            source: 'ApiWorker',
            identifier: 'slow answer from',
            level: 'warning',
            data: { values: ['host', 1200] },
            message: 'slow answer from',
            stackTrace: null,
            errorName: null,
            errorIdentifier: null,
        });
    });

    Test.case('carries no data for nothing else or null, and names an error given alone by its name', function() {
        const failure = new TypeError('not a function');

        Assert.equal(logCloudflareWorkerEnvelope('Worker', 'Debug', ['looked', null]).data, null);
        Assert.equal(logCloudflareWorkerEnvelope('Worker', 'Information', ['done']).data, null);
        const alone = logCloudflareWorkerEnvelope('Worker', 'Error', [failure]);
        Assert.equal(
            [alone.identifier, alone.message, alone.errorName, alone.errorIdentifier],
            ['TypeError', 'not a function', 'TypeError', null],
        );
    });

    Test.case('cuts the message to 2000 characters and the stack to 8000', function() {
        const failure = new Error('m'.repeat(3000));
        failure.stack = 's'.repeat(9000);

        const envelope = logCloudflareWorkerEnvelope('Worker', 'Error', [failure]);

        Assert.equal(envelope.message?.length, 2000);
        Assert.equal(envelope.stackTrace?.length, 8000);
    });
});

Test.group('logCloudflareWorkerAdapter', function() {
    Test.case(
        'says error through console.error, warning through console.warn, and the rest through console.log',
        function() {
            const calls = consoleCallsInChild(
                "{ source: 'ApiWorker' }",
                "log.say('Error', ['Failed']); log.say('Warning', ['Declined']); " +
                    "log.say('Information', ['Done']); log.say('Debug', ['Looked']);",
            );

            Assert.equal(
                calls,
                'error base:log/1 ApiWorker error Failed\n' +
                    'warn base:log/1 ApiWorker warning Declined\n' +
                    'log base:log/1 ApiWorker information Done\n' +
                    'log base:log/1 ApiWorker debug Looked\n',
            );
        },
    );

    Test.case('says nothing less severe than its least level', function() {
        const calls = consoleCallsInChild(
            "{ source: 'ApiWorker', leastLevel: 'Information' }",
            "log.say('Debug', ['Looked']); log.say('Information', ['Done']); log.say('Error', ['Failed']);",
        );

        Assert.equal(calls, 'log base:log/1 ApiWorker information Done\nerror base:log/1 ApiWorker error Failed\n');
    });
});
