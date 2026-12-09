/*
 * Checks declared environment variables: each kind read from its text, a missing or malformed one refused with its
 * name and never its value, an optional or defaulted one answered when it isn't set, and the variables a program
 * entered with kept apart from what later code sets. Every case hands its own variables, so none reads or changes the
 * process's.
 */

// Dependencies - Nexus
import {
    declareEnvironmentVariables,
    EnvironmentVariable,
    environmentVariablesAtEntry,
} from '@nexus/source/environment/EnvironmentVariables';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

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
