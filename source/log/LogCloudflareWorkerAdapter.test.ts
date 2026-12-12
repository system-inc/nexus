// Holds the Worker's log to Kirk's envelope (Dec 11), to never throwing on what it is handed, and to the console
// method each level goes to, the routing run in a child whose console the script replaces, since this process's
// console is the test runner's.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { runWithLog } from '@nexus/source/log/Log';
import {
    encodeLogCloudflareWorkerEnvelope,
    logCloudflareWorkerEnvelope,
} from '@nexus/source/log/LogCloudflareWorkerAdapter';
import { logRecordingAdapter } from '@nexus/source/log/LogRecordingAdapter';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

// An error naming itself, as Base's errors do.
class NamedFailure extends Error {
    readonly identifier = 'AccountNotActive';
    override readonly name = 'NamedFailure';
}

// When every envelope here was written.
const loggedAt = '2026-12-11T20:18:17.000Z';

/*
 * Runs a child that makes a Worker log with options and runs the statements given against it as log, answering each
 * console call it made, one line each: the method, then the envelope's version, worker, source, level and identifier,
 * a fact left out written as a dash.
 */
function consoleCallsInChild(options: string, statements: string): string {
    const adapterModule = Path.join(import.meta.dirname, 'LogCloudflareWorkerAdapter.ts');
    const script =
        `import { logCloudflareWorkerAdapter } from ${encodeJson(adapterModule)};\n` +
        "for(const method of ['error', 'warn', 'log', 'info', 'debug']) {\n" +
        '    console[method] = function(line) {\n' +
        '        const envelope = JSON.parse(line);\n' +
        '        const said = [envelope.log.version, envelope.log.worker ?? "-", envelope.source ?? "-", ' +
        "envelope.level, envelope.identifier].join(' ');\n" +
        "        process.stdout.write(method + ' ' + said + '\\n');\n" +
        '    };\n' +
        '}\n' +
        `const log = logCloudflareWorkerAdapter(${options});\n` +
        `${statements}\n`;
    // Node's environment entered, since the log reads the clock in effect for each line's loggedAt.
    const enterModule = Path.join(import.meta.dirname, '..', 'environment', 'EnterNodeEnvironment.ts');
    const result = Program.run(Process.runtimePath(), [
        '--import',
        'tsx',
        '--import',
        enterModule,
        '--input-type=module',
        '--eval',
        script,
    ]);
    Assert.succeeded(result);
    return result.standardOutput;
}

Test.group('logCloudflareWorkerEnvelope', function() {
    Test.case('writes the example Kirk drew, one line of JSON in his order', function() {
        const failure = new Error('tax service answered 503');
        failure.stack = 'Error: tax service answered 503\n    at lookUpTax (CommerceModule.ts:41:9)';

        const envelope = logCloudflareWorkerEnvelope(
            'Error',
            ['TaxLookupFailed', { orderId: 'ord_8f2k' }, failure],
            { source: 'CommerceModule', worker: 'api', release: 'cc868363', requestId: 'r_7f3a' },
            loggedAt,
        );

        Assert.equal(
            encodeLogCloudflareWorkerEnvelope(envelope),
            '{"log":{"version":1,"loggedAt":"2026-12-11T20:18:17.000Z","worker":"api","release":"cc868363",' +
                '"requestId":"r_7f3a"},"level":"Error","source":"CommerceModule","identifier":"TaxLookupFailed",' +
                '"data":{"orderId":"ord_8f2k"},"message":"tax service answered 503",' +
                '"stack":"Error: tax service answered 503\\n    at lookUpTax (CommerceModule.ts:41:9)"}',
        );
    });

    Test.case(
        'leaves out every field with nothing to say, and more than one other value goes in as values',
        function() {
            const envelope = logCloudflareWorkerEnvelope('Warning', ['slow answer from', 'host', 1200], {}, loggedAt);

            Assert.equal(envelope, {
                log: { version: 1, loggedAt },
                level: 'Warning',
                identifier: 'slow answer from',
                data: { values: ['host', 1200] },
            });
        },
    );

    Test.case('carries no data for nothing else or null', function() {
        Assert.false('data' in logCloudflareWorkerEnvelope('Debug', ['looked', null], {}, loggedAt));
        Assert.false('data' in logCloudflareWorkerEnvelope('Information', ['done'], {}, loggedAt));
    });

    Test.case('names an error given alone by its declared identifier, then by its name', function() {
        const declared = logCloudflareWorkerEnvelope('Error', [new NamedFailure('closed')], {}, loggedAt);
        const plain = logCloudflareWorkerEnvelope('Error', [new TypeError('not a function')], {}, loggedAt);

        Assert.equal([declared.identifier, declared.message], ['AccountNotActive', 'closed']);
        Assert.equal([plain.identifier, plain.message], ['TypeError', 'not a function']);
    });

    Test.case('cuts the message to 2000 characters and the stack to 8000', function() {
        const failure = new Error('m'.repeat(3000));
        failure.stack = 's'.repeat(9000);

        const envelope = logCloudflareWorkerEnvelope('Error', [failure], {}, loggedAt);

        Assert.equal(envelope.message?.length, 2000);
        Assert.equal(envelope.stack?.length, 8000);
    });
});

// What work said through Log at each level, the identifier first, for the reads a hostile value made fail.
function toldWhile<Result>(work: () => Result): { readonly result: Result; readonly told: readonly string[] } {
    const told: string[] = [];
    const result = runWithLog(
        logRecordingAdapter(function(level, values) {
            told.push(`${level} ${String(values[0])}`);
        }),
        work,
    );
    return { result, told };
}

Test.group('a Worker log never throws on what it is handed', function() {
    Test.case('an error whose message and stack throw when read is written without them, each throw told', function() {
        const failure = new Error('unread');
        Object.defineProperty(failure, 'message', {
            get: function() {
                throw new Error('the message getter throws');
            },
        });
        Object.defineProperty(failure, 'stack', {
            get: function() {
                throw new Error('the stack getter throws');
            },
        });

        const written = toldWhile(function() {
            return logCloudflareWorkerEnvelope('Error', ['RenderFailed', failure], {}, loggedAt);
        });

        Assert.equal(written.result, { log: { version: 1, loggedAt }, level: 'Error', identifier: 'RenderFailed' });
        // Two plain errors thrown by the getters, no bug, each told as a warning.
        Assert.equal(written.told, ['Warning LogValueUnreadable', 'Warning LogValueUnreadable']);
    });

    Test.case(
        'a revoked Proxy, which throws even on instanceof, is written as unwritable data, told as a bug',
        function() {
            const revocable = Proxy.revocable({}, {});
            revocable.revoke();

            const written = toldWhile(function() {
                return encodeLogCloudflareWorkerEnvelope(
                    logCloudflareWorkerEnvelope('Error', ['Hostile', revocable.proxy], {}, loggedAt),
                );
            });

            Assert.equal(
                written.result,
                '{"log":{"version":1,"loggedAt":"2026-12-11T20:18:17.000Z"},"level":"Error","identifier":"Hostile",' +
                    '"data":{"unwritable":"the line\'s data could not be written as JSON"}}',
            );
            // The proxy's TypeErrors are a caller's bug, each reported as one.
            Assert.notEmpty(written.told);
            for(const line of written.told) {
                Assert.equal(line, 'Error Bug');
            }
        },
    );

    Test.case(
        'data JSON refuses, a bigint or a value inside itself, is named unwritable and the line kept',
        function() {
            const circular: Record<string, unknown> = {};
            circular.self = circular;

            for(const data of [{ amount: 12n }, circular]) {
                const written = toldWhile(function() {
                    return encodeLogCloudflareWorkerEnvelope(
                        logCloudflareWorkerEnvelope('Warning', ['Odd', data], { source: 'Billing' }, loggedAt),
                    );
                });
                Assert.matches(written.result, /"source":"Billing","identifier":"Odd","data":\{"unwritable":/u);
                Assert.equal(written.told.length, 1);
            }
        },
    );
});

Test.group('logCloudflareWorkerAdapter', function() {
    Test.case(
        'says error through console.error, warning through console.warn, and the rest through console.log',
        function() {
            const calls = consoleCallsInChild(
                "{ worker: 'api' }",
                "log.say('Error', ['Failed'], { source: 'Orders' }); log.say('Warning', ['Declined'], {}); " +
                    "log.say('Information', ['Done'], {}); log.say('Debug', ['Looked'], {});",
            );

            Assert.equal(
                calls,
                'error 1 api Orders Error Failed\n' +
                    'warn 1 api - Warning Declined\n' +
                    'log 1 api - Information Done\n' +
                    'log 1 api - Debug Looked\n',
            );
        },
    );

    Test.case('takes each fact from the call over its options', function() {
        const calls = consoleCallsInChild(
            "{ worker: 'api', source: 'Worker' }",
            "log.say('Error', ['Failed'], { worker: 'chat', source: 'Messages' }); log.say('Error', ['Failed'], {});",
        );

        Assert.equal(calls, 'error 1 chat Messages Error Failed\nerror 1 api Worker Error Failed\n');
    });

    Test.case('says nothing less severe than its least level', function() {
        const calls = consoleCallsInChild(
            "{ leastLevel: 'Information' }",
            "log.say('Debug', ['Looked'], {}); log.say('Information', ['Done'], {}); log.say('Error', ['Failed'], {});",
        );

        Assert.equal(calls, 'log 1 - - Information Done\nerror 1 - - Error Failed\n');
    });
});
