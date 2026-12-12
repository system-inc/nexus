/*
 * Checks the environment: entered once, the same one again doing nothing and a different one refused; overlays over
 * it, the innermost first, adding a capability it lacks; a capability it lacks refused by name; the native default
 * answered, and said once, while nothing is entered; the runWith functions working through the program's own; and that
 * the environment, the WebBrowser environment and the CloudflareWorker environment load nothing built into Node.
 *
 * The cases enter environments into holds of their own, never the program's, which a test file has already entered
 * and which many test files share in one process.
 */

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { HashNativeAdapter } from '@nexus/source/encoding/hashing/hash/HashNativeAdapter';
import type { EnvironmentHoldInterface, EnvironmentInterface } from '@nexus/source/environment/Environment';
import { enteredEnvironment, environmentHold, runWithEnvironment } from '@nexus/source/environment/Environment';
import { CloudflareWorkerEnvironment } from '@nexus/source/environment/environments/CloudflareWorkerEnvironment';
import { NodeEnvironment } from '@nexus/source/environment/environments/NodeEnvironment';
import { TestEnvironment, TestTimeZone } from '@nexus/source/environment/environments/TestEnvironment';
import { WebBrowserEnvironment } from '@nexus/source/environment/environments/WebBrowserEnvironment';
import { Assert } from '@nexus/source/errors/Assert';
import type { FileSystemAdapterInterface } from '@nexus/source/file-system/FileSystem';
import { Path } from '@nexus/source/file-system/Path';
import {
    builtinImportsReachedFrom,
    builtinImportText,
    reasonsByPath,
} from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { HttpCloudflareWorkerAdapter } from '@nexus/source/protocols/http/HttpCloudflareWorkerAdapter';
import { CookiesWebBrowserAdapter } from '@nexus/source/protocols/http/cookies/CookiesWebBrowserAdapter';
import { HmacNativeAdapter } from '@nexus/source/security/cryptography/authentication/hmac/HmacNativeAdapter';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';
import type { ProgramAdapterInterface } from '@nexus/source/system/Program';
import { currentProgram } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';
import { currentClock, runWithClock } from '@nexus/source/time/Clock';
import { ClockManualAdapter } from '@nexus/source/time/clock/ClockManualAdapter';
import { timeZoneFixedAdapter } from '@nexus/source/time/time-zone/TimeZoneFixedAdapter';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// An environment of a test's own, with a clock told apart from every other by being its own.
function testEnvironment(): EnvironmentInterface {
    return {
        name: 'Test',
        clock: new ClockManualAdapter(),
        random: RandomNativeAdapter,
        timeZone: timeZoneFixedAdapter('UTC'),
        hash: HashNativeAdapter,
        hmac: HmacNativeAdapter,
    };
}

// A hold of the case's own, so entering it leaves the program's alone.
function caseHold(): EnvironmentHoldInterface {
    return environmentHold();
}

interface ImportGraphRowInterface {
    readonly name: string;
    readonly module: string;
}

// The modules that load wherever the code runs, so nothing they load may load a module built into Node.
const webBrowserSafeModules: readonly ImportGraphRowInterface[] = [
    { name: 'the environment', module: 'source/environment/Environment.ts' },
    { name: 'the WebBrowser environment', module: 'source/environment/environments/WebBrowserEnvironment.ts' },
    {
        name: "a Cloudflare Worker's environment",
        module: 'source/environment/environments/CloudflareWorkerEnvironment.ts',
    },
    { name: "the world a page's build names", module: 'source/environment/BuildWebBrowserEnvironment.ts' },
    {
        name: "the world a Cloudflare Worker's build names",
        module: 'source/environment/BuildCloudflareWorkerEnvironment.ts',
    },
    { name: 'environment variables', module: 'source/environment/EnvironmentVariables.ts' },
    { name: 'the clock', module: 'source/time/Clock.ts' },
    { name: 'random', module: 'source/security/Random.ts' },
    { name: 'the hash', module: 'source/encoding/hashing/Hash.ts' },
    { name: 'the HMAC', module: 'source/security/cryptography/authentication/Hmac.ts' },
    { name: 'File', module: 'source/file-system/File.ts' },
    { name: 'Directory', module: 'source/file-system/Directory.ts' },
    { name: 'the file system', module: 'source/file-system/FileSystem.ts' },
    { name: "a web browser's file system", module: 'source/file-system/FileSystemWebBrowserAdapter.ts' },
    { name: 'the database', module: 'source/databases/DatabaseSqlite.ts' },
    { name: 'HTTP', module: 'source/protocols/Http.ts' },
    { name: "a Cloudflare Worker's fetch", module: 'source/protocols/http/HttpCloudflareWorkerAdapter.ts' },
    { name: 'the cookie jar', module: 'source/protocols/http/Cookies.ts' },
    { name: "a web browser's cookie jar", module: 'source/protocols/http/cookies/CookiesWebBrowserAdapter.ts' },
    { name: 'the log', module: 'source/log/Log.ts' },
    { name: 'Program', module: 'source/system/Program.ts' },
    { name: 'Process', module: 'source/system/Process.ts' },
    { name: 'the process table', module: 'source/system/Processes.ts' },
    { name: 'the machine', module: 'source/system/Machine.ts' },
    { name: 'modules', module: 'source/system/Modules.ts' },
    { name: 'POSIX', module: 'source/system/Posix.ts' },
    { name: 'DNS', module: 'source/protocols/Dns.ts' },
    { name: 'sockets', module: 'source/protocols/Socket.ts' },
    { name: 'datagrams', module: 'source/protocols/Datagram.ts' },
    { name: 'HTTP/2', module: 'source/protocols/http/Http2Client.ts' },
    { name: 'the HTTP server', module: 'source/protocols/http/HttpServer.ts' },
];

Test.group('Environment', function() {
    Test.case('answers no environment until one is entered, then that one', function() {
        const hold = caseHold();
        const environment = testEnvironment();

        Assert.same(hold.entered(), undefined);
        hold.enter(environment);

        Assert.same(hold.entered(), environment);
    });

    Test.case('does nothing when the environment entered is entered again', function() {
        const hold = caseHold();
        const environment = testEnvironment();
        hold.enter(environment);

        hold.enter(environment);

        Assert.same(hold.entered(), environment);
    });

    Test.case('does nothing when the same world is entered through another copy of nexus', function() {
        const hold = caseHold();
        const environment = testEnvironment();
        hold.enter(environment);

        hold.enter(testEnvironment());

        Assert.same(hold.entered(), environment);
    });

    Test.case('shares the program environment with every copy of nexus in the realm', async function() {
        // A query makes a second instance of the module, as a bundler's layer or a CommonJS copy would.
        const copy = (await import(`${import.meta.url.replace('Environment.test.ts', 'Environment.ts')}?copy`)) as {
            readonly enteredEnvironment: typeof enteredEnvironment;
        };

        Assert.same(copy.enteredEnvironment(), enteredEnvironment());
    });

    Test.case('refuses a different environment once one is entered, naming the one entered', function() {
        const hold = caseHold();
        const environment = testEnvironment();
        hold.enter(environment);

        Assert.throws(
            function() {
                hold.enter(WebBrowserEnvironment);
            },
            {
                message:
                    'the environment is entered once, as the program starts; Test is already entered. A test nests ' +
                    'its own with runWithEnvironment',
            },
        );
        Assert.same(hold.entered(), environment);
    });

    Test.case(
        'answers the innermost overlay holding the capability, through awaits, and the environment after',
        async function(testContext) {
            const hold = caseHold();
            const environment = testEnvironment();
            hold.enter(environment);
            const outerClock = new ClockManualAdapter();
            const innerClock = new ClockManualAdapter();
            const answerClock = function(): unknown {
                return hold.answer('Clock', function(overlay) {
                    return overlay.clock;
                });
            };
            const answerRandom = function(): unknown {
                return hold.answer('Random', function(overlay) {
                    return overlay.random;
                });
            };

            await hold.runWith({ clock: outerClock }, async function() {
                await hold.runWith({ clock: innerClock, random: testContext.random }, async function() {
                    await delay(1);
                    Assert.same(answerClock(), innerClock);
                    Assert.same(answerRandom(), testContext.random);
                });
                await hold.runWith({ random: testContext.random }, async function() {
                    await delay(1);
                    Assert.same(answerClock(), outerClock);
                });
                Assert.same(answerClock(), outerClock);
                Assert.same(answerRandom(), environment.random);
            });

            Assert.same(answerClock(), environment.clock);
        },
    );

    Test.case('adds a capability the entered environment lacks through an overlay', function(testContext) {
        const hold = caseHold();
        hold.enter(WebBrowserEnvironment);
        const program = testContext.fakeOf<ProgramAdapterInterface>('Program', {});

        const answered = hold.runWith({ program }, function() {
            return hold.answer('Program', function(overlay) {
                return overlay.program;
            });
        });

        Assert.same(answered, program);
    });

    Test.table(
        'refuses a capability the entered environment lacks, naming the capability and the environment',
        [
            { name: 'the WebBrowser environment', environment: WebBrowserEnvironment },
            { name: 'a Cloudflare Worker', environment: CloudflareWorkerEnvironment },
        ],
        function(testContext, row) {
            const hold = caseHold();
            hold.enter(row.environment);

            Assert.throws(
                function() {
                    hold.answer('Program', function(overlay) {
                        return overlay.program;
                    });
                },
                {
                    message: `Program isn't in the ${row.environment.name} environment; work that needs one is handed it with runWithProgram`,
                },
            );
        },
    );

    Test.case("refuses the WebBrowser environment's file system until a page asks for one, saying how", function() {
        const hold = caseHold();
        hold.enter(WebBrowserEnvironment);

        Assert.throws(
            function() {
                hold.answer('FileSystem', function(overlay) {
                    return overlay.fileSystem;
                });
            },
            {
                message:
                    "FileSystem isn't in the WebBrowser environment until work asks for one: run it under " +
                    "runWithFileSystem with FileSystemWebBrowserRoots.privateStorage(), the site's own files, or " +
                    'FileSystemWebBrowserRoots.pickFolder(), a folder the person picks',
            },
        );
    });

    Test.table(
        "refuses a server's cookie jar, saying a server reads the request's cookies",
        [
            { name: 'Node', environment: NodeEnvironment },
            { name: 'a Cloudflare Worker', environment: CloudflareWorkerEnvironment },
        ],
        function(testContext, row) {
            const hold = caseHold();
            hold.enter(row.environment);

            Assert.throws(
                function() {
                    hold.answer('Cookies', function(overlay) {
                        return overlay.cookies;
                    });
                },
                {
                    message:
                        `Cookies isn't in the ${row.environment.name} environment until work asks for one: a server ` +
                        "has no cookie jar; read the request's cookies, CookieHeaders.parse of its Cookie header, or " +
                        "run a page's work under runWithCookies",
                },
            );
        },
    );

    Test.case("answers the WebBrowser environment's cookie jar, document.cookie", function() {
        const hold = caseHold();
        hold.enter(WebBrowserEnvironment);

        const answered = hold.answer('Cookies', function(overlay) {
            return overlay.cookies;
        });

        Assert.same(answered, CookiesWebBrowserAdapter);
    });

    Test.case(
        "asks a Cloudflare Worker's requests through the fetch that takes off what the runtime refuses",
        function() {
            Assert.same(CloudflareWorkerEnvironment.http, HttpCloudflareWorkerAdapter);
        },
    );

    Test.case('answers the WebBrowser environment the file system a page asks for', function(testContext) {
        const hold = caseHold();
        hold.enter(WebBrowserEnvironment);
        const fileSystem = testContext.fakeOf<FileSystemAdapterInterface>('FileSystem', {});

        const answered = hold.runWith({ fileSystem }, function() {
            return hold.answer('FileSystem', function(overlay) {
                return overlay.fileSystem;
            });
        });

        Assert.same(answered, fileSystem);
    });

    Test.case('refuses a capability when no environment is entered, naming the program and the fix', function() {
        const hold = caseHold();

        Assert.throws(
            function() {
                hold.answer('Clock', function(overlay) {
                    return overlay.clock;
                });
            },
            {
                message:
                    `Clock has no answer: ${process.argv[1]} entered no environment. A program enters one as it ` +
                    "starts, Node's by importing @nexus/source/environment/EnterNodeEnvironment first or preloading " +
                    "it with --import, and a bundle's build names one by aliasing " +
                    '@nexus/source/environment/BuildEnvironment',
            },
        );
    });

    Test.case(
        'enters the test environment in every test file, with the time zone pinned, before its cases run',
        function() {
            Assert.same(enteredEnvironment(), TestEnvironment);
            Assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, TestTimeZone);
            Assert.equal(new Date(0).getHours(), 0);
        },
    );

    Test.case('runs work on the clock runWithClock hands it, over the entered environment', async function() {
        const clock = new ClockManualAdapter();

        await runWithClock(clock, async function() {
            await Promise.resolve();
            Assert.same(currentClock(), clock);
        });

        Assert.same(currentClock(), NodeEnvironment.clock);
    });

    Test.case("adds a capability over the program's environment with runWithEnvironment", function(testContext) {
        const program = testContext.fakeOf<ProgramAdapterInterface>('Program', {});

        const answered = runWithEnvironment({ program }, function() {
            return currentProgram();
        });

        Assert.same(answered, program);
        Assert.same(currentProgram(), NodeEnvironment.program);
    });

    Test.table(
        'reaches no module built into Node but the listed ones',
        webBrowserSafeModules,
        function(testContext, row) {
            const allowed = reasonsByPath(
                testContext.readTestFile('EnvironmentNodeImports.json'),
                'tests/EnvironmentNodeImports.json',
            );
            const unlisted = builtinImportsReachedFrom(nexusRoot, row.module).filter(function(builtinImport) {
                return !allowed.has(builtinImport.module);
            });

            Assert.empty(
                unlisted.map(builtinImportText),
                `${row.module} loads in a browser, so nothing it loads may load a module built into Node: a capability ` +
                    "imports only its implementation's interface, or the module goes on " +
                    'tests/EnvironmentNodeImports.json with the reason',
            );
        },
    );

    Test.case('lists only modules that still load one built into Node', function(testContext) {
        const allowed = reasonsByPath(
            testContext.readTestFile('EnvironmentNodeImports.json'),
            'tests/EnvironmentNodeImports.json',
        );
        const bound = new Set(
            webBrowserSafeModules.flatMap(function(row) {
                return builtinImportsReachedFrom(nexusRoot, row.module).map(function(builtinImport) {
                    return builtinImport.module;
                });
            }),
        );
        const stale = [...allowed.keys()].filter(function(module) {
            return !bound.has(module);
        });

        Assert.empty(stale, 'a module that no longer loads one built into Node comes off the list, so it only shrinks');
    });
});
