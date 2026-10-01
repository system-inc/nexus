// Dependencies - Nexus
import { errorFromUnknown, errorMessage } from '@nexus/source/errors/ThrownValue';

describe('ThrownValue', function() {
    describe('errorMessage', function() {
        it('should return the message of an Error', function() {
            expect(errorMessage(new Error('The disk is full'))).toBe('The disk is full');
        });

        it('should return the message of an Error subclass', function() {
            expect(errorMessage(new TypeError('Not a function'))).toBe('Not a function');
        });

        it('should return a thrown string as itself', function() {
            expect(errorMessage('timeout')).toBe('timeout');
        });

        it('should return the string form of a value that is not an Error', function() {
            expect(errorMessage(undefined)).toBe('undefined');
            expect(errorMessage(null)).toBe('null');
            expect(errorMessage(42)).toBe('42');
            expect(errorMessage({ message: 'Looks like an Error' })).toBe('[object Object]');
        });
    });

    describe('errorFromUnknown', function() {
        it('should return the same instance when given an Error', function() {
            const error = new RangeError('Out of range');

            expect(errorFromUnknown(error)).toBe(error);
        });

        it('should wrap a thrown string in an Error with that message', function() {
            const error = errorFromUnknown('timeout');

            expect(error).toBeInstanceOf(Error);
            expect(error.message).toBe('timeout');
        });

        it('should wrap a value that is not an Error in an Error with its string form', function() {
            expect(errorFromUnknown(undefined).message).toBe('undefined');
            expect(errorFromUnknown(7).message).toBe('7');
        });
    });
});
