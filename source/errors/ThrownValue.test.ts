// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { errorFromUnknown, errorMessage } from '@nexus/source/errors/ThrownValue';
import { Test } from '@nexus/source/testing/Test';

Test.group('ThrownValue', function() {
    Test.group('errorMessage', function() {
        Test.case('returns the message of an Error', function() {
            Assert.equal(errorMessage(new Error('The disk is full')), 'The disk is full');
        });

        Test.case('returns the message of an Error subclass', function() {
            Assert.equal(errorMessage(new TypeError('Not a function')), 'Not a function');
        });

        Test.case('returns a thrown string as itself', function() {
            Assert.equal(errorMessage('timeout'), 'timeout');
        });

        Test.case('returns the string form of a value that is not an Error', function() {
            Assert.equal(errorMessage(undefined), 'undefined');
            Assert.equal(errorMessage(null), 'null');
            Assert.equal(errorMessage(42), '42');
            Assert.equal(errorMessage({ message: 'Looks like an Error' }), '[object Object]');
        });
    });

    Test.group('errorFromUnknown', function() {
        Test.case('returns the same instance when given an Error', function() {
            const error = new RangeError('Out of range');

            Assert.same(errorFromUnknown(error), error);
        });

        Test.case('wraps a thrown string in an Error with that message', function() {
            const error = errorFromUnknown('timeout');

            Assert.instanceOf(error, Error);
            Assert.equal(error.message, 'timeout');
        });

        Test.case('wraps a value that is not an Error in an Error with its string form', function() {
            Assert.equal(errorFromUnknown(undefined).message, 'undefined');
            Assert.equal(errorFromUnknown(7).message, '7');
        });
    });
});
