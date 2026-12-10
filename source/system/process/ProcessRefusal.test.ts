/*
 * Checks a refusal: read by its field, never by instanceof, so a refusal from another realm reads the same and an error
 * that only shares its name doesn't; and rethrowIfRefusal handing a refusal on and anything else back.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { isProcessRefusal, ProcessRefusalError, rethrowIfRefusal } from '@nexus/source/system/process/ProcessRefusal';
import { Test } from '@nexus/source/testing/Test';

Test.group('isProcessRefusal', function() {
    Test.case('reads a refusal, carrying its message and exit code', function() {
        const refusal = new ProcessRefusalError('the flag --days takes a number', 2);

        Assert.true(isProcessRefusal(refusal));
        Assert.equal(refusal.message, 'the flag --days takes a number');
        Assert.equal(refusal.exitCode, 2);
        Assert.equal(refusal.name, 'ProcessRefusalError');
    });

    Test.case('reads one made in another realm by its field', function() {
        const fromAnotherRealm = Object.assign(new Error('refused elsewhere'), { processRefusal: true, exitCode: 1 });

        Assert.true(isProcessRefusal(fromAnotherRealm));
    });

    Test.table(
        'reads nothing else as a refusal',
        [
            { name: 'an error', value: new Error('the server did not answer') },
            {
                name: 'an error only named like one',
                value: Object.assign(new Error('x'), { name: 'ProcessRefusalError' }),
            },
            { name: 'a field with no exit code', value: Object.assign(new Error('x'), { processRefusal: true }) },
            { name: 'a plain object', value: { processRefusal: true, exitCode: 1 } },
            { name: 'a string', value: 'refused' },
        ],
        function(testContext, row) {
            Assert.false(isProcessRefusal(row.value));
        },
    );
});

Test.group('rethrowIfRefusal', function() {
    Test.case('hands a refusal on, the same error', function() {
        const refusal = new ProcessRefusalError('refused', 1);

        const thrown = Assert.throws(function() {
            rethrowIfRefusal(refusal);
        });

        Assert.same(thrown, refusal);
    });

    Test.case('hands anything else back to the catch', function() {
        rethrowIfRefusal(new Error('the server did not answer'));
        rethrowIfRefusal('no such file');
    });
});
