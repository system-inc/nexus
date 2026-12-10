// Dependencies - Nexus
import { DeploymentEnvironment, DeploymentEnvironmentKind } from '@nexus/source/configuration/DeploymentEnvironment';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('DeploymentEnvironment', function() {
    Test.table(
        'reads a known name in any case as its own spelling',
        [
            { name: 'test', given: 'test', expected: DeploymentEnvironmentKind.Test },
            { name: 'DEVELOPMENT', given: 'DEVELOPMENT', expected: DeploymentEnvironmentKind.Development },
            { name: 'Staging', given: 'Staging', expected: DeploymentEnvironmentKind.Staging },
            { name: 'production', given: 'production', expected: DeploymentEnvironmentKind.Production },
        ],
        function(testContext, row) {
            Assert.equal(new DeploymentEnvironment(row.given).type, row.expected);
        },
    );

    Test.case('is Development when no name is given', function() {
        Assert.equal(new DeploymentEnvironment().type, DeploymentEnvironmentKind.Development);
        Assert.equal(new DeploymentEnvironment('').type, DeploymentEnvironmentKind.Development);
    });

    Test.case('keeps a name it has not learned as it was given', function() {
        Assert.equal(new DeploymentEnvironment('Preview').type, 'Preview');
    });

    Test.case('answers which environment it is', function() {
        const staging = new DeploymentEnvironment('staging');

        Assert.true(staging.isStaging);
        Assert.false(staging.isTest);
        Assert.false(staging.isDevelopment);
        Assert.false(staging.isProduction);
        Assert.true(new DeploymentEnvironment('Test').isTest);
        Assert.true(new DeploymentEnvironment('Development').isDevelopment);
        Assert.true(new DeploymentEnvironment('Production').isProduction);
    });
});
