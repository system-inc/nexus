/*
 * Checks the EnvironmentVariables capability: this process's own variables outside every run, the variables a run hands
 * in within it, read and set there alone, and a case's own change put back on the variables it was made to; what each
 * world's adapter answers, a Worker's and a page's refusing to set one. Then declared environment variables: each kind
 * read from its text, a missing or malformed one refused with its name and never its value, an optional or defaulted
 * one answered when it isn't set, and the variables a program entered with kept apart from what later code sets. Every
 * case that sets a variable sets it on variables of its own or through its context, so none leaves the process's
 * changed.
 */

// Dependencies - Nexus
import {
    currentEnvironmentVariables,
    declareEnvironmentVariables,
    EnvironmentVariable,
    EnvironmentVariables,
    environmentVariablesAtEntry,
    runWithEnvironmentVariables,
} from '@nexus/source/environment/EnvironmentVariables';
import { EnvironmentVariablesCloudflareWorkerAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesCloudflareWorkerAdapter';
import { EnvironmentVariablesNativeAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesNativeAdapter';
import { environmentVariablesTestAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesTestAdapter';
import { EnvironmentVariablesWebBrowserAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesWebBrowserAdapter';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('EnvironmentVariables', function() {
    Test.case("answers this process's own variables outside every run", function() {
        Assert.same(currentEnvironmentVariables(), EnvironmentVariablesNativeAdapter);
        Assert.equal(EnvironmentVariables.get('PATH'), EnvironmentVariablesNativeAdapter.get('PATH'));
        Assert.same(EnvironmentVariables.all(), EnvironmentVariablesNativeAdapter.all());
    });

    Test.case('reads and sets the variables the work was handed, and only those', async function() {
        const variables = environmentVariablesTestAdapter({ HOME: '/home/stand-in' });
        const before = EnvironmentVariables.get('HOME');

        const answered = await runWithEnvironmentVariables(variables, async function() {
            await Promise.resolve();
            const home = EnvironmentVariables.get('HOME');
            EnvironmentVariables.set('STAND_IN_ONLY', 'set');
            EnvironmentVariables.set('HOME', undefined);
            return { home, after: { ...EnvironmentVariables.all() } };
        });

        Assert.equal(answered, { home: '/home/stand-in', after: { STAND_IN_ONLY: 'set' } });
        Assert.equal(EnvironmentVariables.get('HOME'), before);
        Assert.equal(EnvironmentVariables.get('STAND_IN_ONLY'), undefined);
    });

    Test.case('a case sets a variable on the variables in effect, and puts it back there', function(testContext) {
        const variables = environmentVariablesTestAdapter({ HOME: '/home/stand-in' });
        const before = EnvironmentVariables.get('HOME');
        // Registered before the changes, so it runs after they are put back, the latest undone first.
        testContext.afterTest(function() {
            Assert.equal(variables.all(), { HOME: '/home/stand-in' });
        });

        runWithEnvironmentVariables(variables, function() {
            testContext.setEnvironmentVariable('HOME', '/home/elsewhere');
            testContext.setEnvironmentVariable('STAND_IN_ONLY', 'set');
        });

        Assert.equal(variables.all(), { HOME: '/home/elsewhere', STAND_IN_ONLY: 'set' });
        Assert.equal(EnvironmentVariables.get('HOME'), before);
    });

    Test.case("a test's own variables start as a copy, so setting one leaves what was given alone", function() {
        const given = { HOME: '/home/stand-in', UNSET: undefined };
        const variables = environmentVariablesTestAdapter(given);

        variables.set('HOME', '/home/elsewhere');

        Assert.equal(given, { HOME: '/home/stand-in', UNSET: undefined });
        Assert.equal(variables.all(), { HOME: '/home/elsewhere' });
        Assert.equal(variables.get('UNSET'), undefined);
    });

    Test.case(
        "a Worker's variables are the ones OpenNext copied in, read as they are when asked",
        function(testContext) {
            testContext.setEnvironmentVariable('NEXUS_WORKER_VARIABLE_PROBE', 'copied in');

            Assert.equal(EnvironmentVariablesCloudflareWorkerAdapter.get('NEXUS_WORKER_VARIABLE_PROBE'), 'copied in');
            Assert.equal(EnvironmentVariablesCloudflareWorkerAdapter.all().NEXUS_WORKER_VARIABLE_PROBE, 'copied in');
        },
    );

    Test.case("a page's variables are none, whatever the process holds", function() {
        Assert.equal(EnvironmentVariablesWebBrowserAdapter.get('PATH'), undefined);
        Assert.equal(EnvironmentVariablesWebBrowserAdapter.all(), {});
    });

    Test.table(
        'refuses to set a variable where the variables are fixed, naming the world',
        [
            {
                name: 'a Worker',
                variables: EnvironmentVariablesCloudflareWorkerAdapter,
                refusal: /^EnvironmentVariables\.set\('NEXUS_FIXED_PROBE'\) isn't in the CloudflareWorker environment/u,
            },
            {
                name: 'a page',
                variables: EnvironmentVariablesWebBrowserAdapter,
                refusal: /^EnvironmentVariables\.set\('NEXUS_FIXED_PROBE'\) isn't in the WebBrowser environment/u,
            },
        ],
        function(testContext, row) {
            Assert.throws(
                function() {
                    runWithEnvironmentVariables(row.variables, function() {
                        EnvironmentVariables.set('NEXUS_FIXED_PROBE', 'set');
                    });
                },
                { message: row.refusal },
            );
            Assert.equal(EnvironmentVariables.get('NEXUS_FIXED_PROBE'), undefined);
        },
    );
});

Test.group('declareEnvironmentVariables', function() {
    Test.case('reads each kind from its text, typed', function() {
        const variables = declareEnvironmentVariables(
            {
                ROOT: EnvironmentVariable.text(),
                PORT: EnvironmentVariable.integer(),
                VERBOSE: EnvironmentVariable.boolean(),
                LEVEL: EnvironmentVariable.choice(['Quiet', 'Loud']),
                SERVER: EnvironmentVariable.url(),
            },
            { ROOT: '/srv', PORT: '-8080', VERBOSE: '1', LEVEL: 'Loud', SERVER: 'https://example.test/api' },
        );

        Assert.equal(variables.ROOT, '/srv');
        Assert.equal(variables.PORT, -8080);
        Assert.equal(variables.VERBOSE, true);
        Assert.equal(variables.LEVEL, 'Loud');
        Assert.equal(variables.SERVER.hostname, 'example.test');
    });

    Test.case(
        'answers an optional variable undefined and a defaulted one its default when they are not set',
        function() {
            const variables = declareEnvironmentVariables(
                {
                    LEVEL: EnvironmentVariable.choice(['Quiet', 'Loud']).optional(),
                    PORT: EnvironmentVariable.integer().withDefault(3000),
                    EMPTY: EnvironmentVariable.integer().withDefault(7),
                },
                { EMPTY: '' },
            );

            Assert.equal(variables, { LEVEL: undefined, PORT: 3000, EMPTY: 7 });
        },
    );

    Test.case(
        'refuses every missing or malformed variable in one message, naming each and never its value',
        function() {
            Assert.throws(
                function() {
                    declareEnvironmentVariables(
                        {
                            ROOT: EnvironmentVariable.text(),
                            PORT: EnvironmentVariable.integer(),
                            TOKEN: EnvironmentVariable.choice(['Live', 'Test']),
                            FINE: EnvironmentVariable.boolean(),
                        },
                        { PORT: '80.5', TOKEN: 'sk-secret-value', FINE: 'false' },
                    );
                },
                {
                    message:
                        "the program can't start: ROOT isn't set, and it takes text; PORT isn't a whole number; " +
                        "TOKEN isn't one of Live, Test",
                },
            );
        },
    );

    Test.table(
        'refuses text that is not what the kind takes',
        [
            { name: 'a number with a fraction', variable: EnvironmentVariable.integer(), text: '1.5' },
            { name: 'a number past the safe range', variable: EnvironmentVariable.integer(), text: '9007199254740993' },
            { name: 'a yes in words', variable: EnvironmentVariable.boolean(), text: 'yes' },
            { name: 'a relative URL', variable: EnvironmentVariable.url(), text: '/api' },
        ],
        function(testContext, row) {
            Assert.equal(row.variable.readText(row.text), { outcome: 'Malformed' });
        },
    );

    Test.case('reads the variables the program entered with, unchanged by what later code sets', function(testContext) {
        const atEntry = environmentVariablesAtEntry();
        testContext.setEnvironmentVariable('NEXUS_ENVIRONMENT_VARIABLES_PROBE', 'set later');

        Assert.same(environmentVariablesAtEntry(), atEntry);
        Assert.equal(environmentVariablesAtEntry().NEXUS_ENVIRONMENT_VARIABLES_PROBE, undefined);
    });
});
