// Holds requireSuccessOutcome to the success it answers and the failure it throws, with a real call and literals.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { isDefect } from '@nexus/source/errors/Defect';
import { OutcomeFailureError, requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Test } from '@nexus/source/testing/Test';

Test.group('requireSuccessOutcome', function() {
    Test.case('answers the very success it was given, its fields typed', function(testContext) {
        const path = NodePath.join(testContext.temporaryDirectory(), 'Present.txt');
        Assert.succeeded(File.write(path, 'here'));

        const read = File.readText(path);
        const success = requireSuccessOutcome(read);
        Assert.true(Object.is(success, read));
        Assert.equal(success.text, 'here');
    });

    Test.case(
        "throws an OutcomeFailureError with the failure's message, carrying the failure itself",
        function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent.txt');
            const read = File.readText(path);

            const thrown = Assert.throws(
                function() {
                    requireSuccessOutcome(read);
                },
                { name: 'OutcomeFailureError', message: `cannot read ${path}: no such file` },
            );
            Assert.instanceOf(thrown, OutcomeFailureError);
            Assert.true(Object.is(thrown.failure, read));
        },
    );

    Test.case('throws a failure that is no defect, for a boundary to handle as any failure', function() {
        const thrown = Assert.throws(function() {
            requireSuccessOutcome({ outcome: 'Failure', message: 'the server said no' });
        });
        Assert.false(isDefect(thrown));
    });
});
