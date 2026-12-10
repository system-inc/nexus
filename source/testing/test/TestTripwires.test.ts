/*
 * Checks the tripwires: off unless asked; in Record mode a call from the house's code inside a case written once with
 * its caller and the call going through; in Throw mode the same call refused, naming the caller and the capability call
 * to use; a call outside every case going through untouched; and the globals put back once the tripwires are let go.
 *
 * The cases about a platform call run it in a child test file, a fresh process whose Test import lays the tripwires
 * NEXUS_TEST_TRIPWIRES asks for, as every test file's run does, so the wire is held end to end and this file makes no
 * platform call of its own. The cases that lay the tripwires here put the globals back before they end, so no other
 * case or file sees them.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test, type TestContext } from '@nexus/source/testing/Test';
import {
    installTestTripwires,
    testTripwiresMode,
    type TestTripwiresModeType,
    TestTripwiresVariable,
} from '@nexus/source/testing/test/TestTripwires';

// The Test module, by its path, for a child test file to import.
const testModule = Path.join(import.meta.dirname, '..', 'Test.ts');

// What a child test file wrote: each line it reported, after its `reported ` mark, and each line a tripwire wrote.
interface ChildTestFileRunInterface {
    readonly reported: string[];
    readonly tripped: string[];
}

/*
 * Runs a child test file, its Test import and then source, in a fresh process with the tripwires in mode, and answers
 * what it wrote. The child reports on standard output, beside its runner's own lines, and Record writes each trip to
 * standard error.
 */
function runChildTestFile(
    testContext: TestContext,
    mode: TestTripwiresModeType,
    source: string,
): ChildTestFileRunInterface {
    const testFile = Path.join(testContext.temporaryDirectory(), 'TripsTheWire.test.ts');
    Assert.succeeded(File.write(testFile, `import { Test } from ${encodeJson(testModule)};\n${source}`));
    const result = Program.run(Process.runtimePath(), ['--import', 'tsx', testFile], {
        timeoutInMilliseconds: 30_000,
        environmentChanges: { [TestTripwiresVariable]: mode },
    });
    Assert.succeeded(result);
    return {
        reported: result.standardOutput
            .split('\n')
            .filter(function(line) {
                return line.startsWith('reported ');
            })
            .map(function(line) {
                return line.slice('reported '.length);
            }),
        tripped: result.standardError.split('\n').filter(function(line) {
            return line.startsWith('nexus tripwire: ');
        }),
    };
}

Test.group('testTripwiresMode', function() {
    Test.table(
        'reads the mode the variable asks for, and Off for anything else',
        [
            { name: 'Throw', value: 'Throw', mode: 'Throw' },
            { name: 'Record', value: 'Record', mode: 'Record' },
            { name: 'unset', value: undefined, mode: 'Off' },
            { name: 'a word it does not know', value: 'throw', mode: 'Off' },
        ],
        function(testContext, row) {
            Assert.equal(testTripwiresMode(row.value), row.mode);
        },
    );
});

Test.group('installTestTripwires', function() {
    Test.case('lays nothing when it is off', function() {
        const dateNow = Date.now;

        const release = installTestTripwires({
            mode: 'Off',
            runningCase: function() {
                return 'a case';
            },
        });
        release();

        Assert.same(Date.now, dateNow);
    });

    Test.case(
        'records a call from house code inside a case once, naming the caller, and lets it through',
        function(testContext) {
            // The same caller twice, which is written once.
            const run = runChildTestFile(
                testContext,
                'Record',
                "Test.case('reads the time', function() {\n" +
                    '    const reads: number[] = [];\n' +
                    '    for(let count = 0; count < 2; count++) {\n' +
                    '        reads.push(Date.now());\n' +
                    '    }\n' +
                    "    process.stdout.write('reported ' + String(reads.every((read) => read > 0)) + '\\n');\n" +
                    '});\n',
            );

            Assert.equal(run.reported, ['true']);
            Assert.equal(run.tripped.length, 1);
            Assert.matches(
                run.tripped[0] ?? '',
                /^nexus tripwire: Date\.now from \/.*\/TripsTheWire\.test\.ts:\d+:\d+ in 'reads the time' of \/.*\/TripsTheWire\.test\.ts$/u,
            );
        },
    );

    Test.case(
        'throws at a call from house code inside a case, naming the caller and the capability call to use',
        function(testContext) {
            const run = runChildTestFile(
                testContext,
                'Throw',
                "Test.case('draws a number', function() {\n" +
                    '    try {\n' +
                    '        Math.random();\n' +
                    "        process.stdout.write('reported let through\\n');\n" +
                    '    }\n' +
                    '    catch(error) {\n' +
                    "        process.stdout.write('reported ' + String(error) + '\\n');\n" +
                    '    }\n' +
                    '});\n',
            );

            Assert.equal(run.reported.length, 1);
            Assert.matches(
                run.reported[0] ?? '',
                /^BugError: Math\.random was called from \/.*\/TripsTheWire\.test\.ts:\d+:\d+ in a test case; use Random\.fraction\(\)$/u,
            );
            Assert.equal(run.tripped, []);
        },
    );

    Test.case('lets a call outside every case through untouched', function(testContext) {
        // The call runs as the file loads, before any case, and the case is there because a test file must hold one.
        const run = runChildTestFile(
            testContext,
            'Throw',
            "process.stdout.write('reported ' + String(Date.now() > 0) + '\\n');\n" +
                "Test.case('holds a case', function() {\n" +
                "    process.stdout.write('reported the case ran\\n');\n" +
                '});\n',
        );

        Assert.equal(run.reported, ['true', 'the case ran']);
    });

    Test.case('puts every global back once it is let go', function() {
        const originals = [Date.now, Math.random, globalThis.setTimeout, globalThis.setInterval];

        installTestTripwires({
            mode: 'Throw',
            runningCase: function() {
                return undefined;
            },
        })();

        Assert.equal([Date.now, Math.random, globalThis.setTimeout, globalThis.setInterval], originals);
    });
});
