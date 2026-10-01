// Dependencies - Nexus
import { randomSleep } from '@nexus/source/coordination/Delay';
import { assert } from '@nexus/source/errors/Assert';

/*
 * Observes the timer rather than mocking `delay`.
 *
 * `randomSleep` and `delay` live in the same module now, so `randomSleep` calls `delay` directly
 * and a module mock cannot intercept that call. Spying on `setTimeout` watches the same value from
 * one level lower: whatever duration `randomSleep` computed is what `delay` hands the timer, so the
 * arithmetic these tests exist to pin is still exactly what is asserted.
 */
// Stubs the timer to fire its callback at once, so the spy records each duration without waiting it out.
function spyOnSetTimeoutFiringImmediately() {
    return jest.spyOn(global, 'setTimeout').mockImplementation(function(callback: () => void) {
        callback();
        return 0 as unknown as NodeJS.Timeout;
    } as unknown as typeof setTimeout);
}

let setTimeoutSpy: ReturnType<typeof spyOnSetTimeoutFiringImmediately>;

describe('randomSleep', function() {
    beforeEach(function() {
        jest.clearAllMocks();
        // Predictable randomness, so a duration is a fixed function of the arguments.
        jest.spyOn(Math, 'random').mockReturnValue(0.5);
        // Fire the callback immediately, and record the duration it was scheduled with.
        setTimeoutSpy = spyOnSetTimeoutFiringImmediately();
    });

    afterEach(function() {
        jest.restoreAllMocks();
    });

    describe('default parameters', function() {
        it('should use default min and max values', async function() {
            await randomSleep();

            // Default min: 100, max: 10000
            // Math.random() = 0.5, so duration = 0.5 * (10000 - 100) + 100 = 5050
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 5050);
        });

        it('should use default max when only min provided', async function() {
            await randomSleep(200);

            // min: 200, max: 10000 (default)
            // Math.random() = 0.5, so duration = 0.5 * (10000 - 200) + 200 = 5100
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 5100);
        });
    });

    describe('custom parameters', function() {
        it('should use provided min and max values', async function() {
            await randomSleep(1000, 2000);

            // min: 1000, max: 2000
            // Math.random() = 0.5, so duration = 0.5 * (2000 - 1000) + 1000 = 1500
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 1500);
        });

        it('should handle equal min and max values', async function() {
            await randomSleep(500, 500);

            // min: 500, max: 500
            // Math.random() = 0.5, so duration = 0.5 * (500 - 500) + 500 = 500
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 500);
        });

        it('should handle zero values', async function() {
            await randomSleep(0, 1000);

            // min: 0, max: 1000
            // Math.random() = 0.5, so duration = 0.5 * (1000 - 0) + 0 = 500
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 500);
        });

        it('should handle very small ranges', async function() {
            await randomSleep(100, 101);

            // min: 100, max: 101
            // Math.random() = 0.5, so duration = 0.5 * (101 - 100) + 100 = 100.5
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 100.5);
        });

        it('should handle large values', async function() {
            await randomSleep(60000, 120000);

            // min: 60000, max: 120000
            // Math.random() = 0.5, so duration = 0.5 * (120000 - 60000) + 60000 = 90000
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 90000);
        });
    });

    describe('randomness calculation', function() {
        it('should calculate minimum duration when Math.random returns 0', async function() {
            jest.spyOn(Math, 'random').mockReturnValue(0);

            await randomSleep(1000, 2000);

            // duration = 0 * (2000 - 1000) + 1000 = 1000
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 1000);
        });

        it('should calculate maximum duration when Math.random returns close to 1', async function() {
            jest.spyOn(Math, 'random').mockReturnValue(0.9999999);

            await randomSleep(1000, 2000);

            // duration = 0.9999999 * (2000 - 1000) + 1000 = 1999.9999
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 1999.9999);
        });

        it('should calculate different durations with different random values', async function() {
            // First call with Math.random = 0.2
            jest.spyOn(Math, 'random').mockReturnValueOnce(0.2);
            await randomSleep(1000, 2000);
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 1200); // 0.2 * 1000 + 1000

            jest.clearAllMocks();

            // Second call with Math.random = 0.8
            jest.spyOn(Math, 'random').mockReturnValueOnce(0.8);
            await randomSleep(1000, 2000);
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 1800); // 0.8 * 1000 + 1000
        });

        it('should handle fractional results correctly', async function() {
            jest.spyOn(Math, 'random').mockReturnValue(0.333);

            await randomSleep(100, 200);

            // duration = 0.333 * (200 - 100) + 100 = 133.3
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 133.3);
        });
    });

    describe('parameter validation and edge cases', function() {
        it('should handle negative min value', async function() {
            await randomSleep(-100, 100);

            // Math.random() = 0.5, so duration = 0.5 * (100 - (-100)) + (-100) = 0
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 0);
        });

        it('should handle when min is greater than max', async function() {
            await randomSleep(2000, 1000);

            // This creates a negative range: 0.5 * (1000 - 2000) + 2000 = 1500
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 1500);
        });

        it('should handle decimal input values', async function() {
            await randomSleep(100.5, 200.7);

            // Math.random() = 0.5, so duration = 0.5 * (200.7 - 100.5) + 100.5 = 150.6
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 150.6);
        });

        it('should handle very large numbers', async function() {
            jest.spyOn(Math, 'random').mockReturnValue(0.5);

            await randomSleep(1000000, 2000000);

            // duration = 0.5 * (2000000 - 1000000) + 1000000 = 1500000
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 1500000);
        });

        it('should handle zero range', async function() {
            await randomSleep(1000, 1000);

            // duration = 0.5 * (1000 - 1000) + 1000 = 1000
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 1000);
        });
    });

    describe('integration with delay function', function() {
        it('should call delay function once', async function() {
            await randomSleep(100, 200);

            expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
        });

        it('should pass calculated duration to delay', async function() {
            jest.spyOn(Math, 'random').mockReturnValue(0.75);

            await randomSleep(400, 800);

            // duration = 0.75 * (800 - 400) + 400 = 700
            expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 700);
        });

        it('should return a promise that resolves once the timer fires', async function() {
            /*
             * Was two tests that stubbed `delay`'s return value to assert identity and rejection.
             * Both were describing `delay` rather than `randomSleep`, and neither can be written
             * now that the two share a module. What `randomSleep` actually owns is that it hands
             * back something awaitable that settles when the wait is over.
             */
            const result = randomSleep(100, 200);

            expect(result).toBeInstanceOf(Promise);
            await expect(result).resolves.toBeUndefined();
        });
    });

    describe('multiple calls', function() {
        it('should generate different durations on multiple calls', async function() {
            const randomValues = [0.1, 0.3, 0.7, 0.9];
            let callCount = 0;

            jest.spyOn(Math, 'random').mockImplementation(function() {
                return randomValues[callCount++] || 0.5;
            });

            await randomSleep(1000, 2000);
            expect(setTimeoutSpy).toHaveBeenNthCalledWith(1, expect.any(Function), 1100); // 0.1 * 1000 + 1000

            await randomSleep(1000, 2000);
            expect(setTimeoutSpy).toHaveBeenNthCalledWith(2, expect.any(Function), 1300); // 0.3 * 1000 + 1000

            await randomSleep(1000, 2000);
            expect(setTimeoutSpy).toHaveBeenNthCalledWith(3, expect.any(Function), 1700); // 0.7 * 1000 + 1000

            await randomSleep(1000, 2000);
            expect(setTimeoutSpy).toHaveBeenNthCalledWith(4, expect.any(Function), 1900); // 0.9 * 1000 + 1000
        });

        it('should work with concurrent calls', async function() {
            const randomValues = [0.2, 0.8, 0.5];
            let callCount = 0;

            jest.spyOn(Math, 'random').mockImplementation(function() {
                return randomValues[callCount++] || 0.5;
            });

            const promises = [randomSleep(100, 300), randomSleep(100, 300), randomSleep(100, 300)];

            await Promise.all(promises);

            expect(setTimeoutSpy).toHaveBeenCalledTimes(3);
            expect(setTimeoutSpy).toHaveBeenNthCalledWith(1, expect.any(Function), 140); // 0.2 * 200 + 100
            expect(setTimeoutSpy).toHaveBeenNthCalledWith(2, expect.any(Function), 260); // 0.8 * 200 + 100
            expect(setTimeoutSpy).toHaveBeenNthCalledWith(3, expect.any(Function), 200); // 0.5 * 200 + 100
        });
    });

    describe('return value', function() {
        it('should return a promise', function() {
            const result = randomSleep(100, 200);
            expect(result).toBeInstanceOf(Promise);
        });

        it('should resolve to undefined', async function() {
            await expect(randomSleep(100, 200)).resolves.toBeUndefined();
        });
    });

    describe('real randomness verification', function() {
        beforeEach(function() {
            /*
             * Real `Math.random` for these, but the timer still has to be stubbed: a hundred real
             * sleeps of up to two seconds would take three minutes and prove nothing extra.
             */
            jest.restoreAllMocks();
            setTimeoutSpy = spyOnSetTimeoutFiringImmediately();
        });

        it('should produce values within expected range', async function() {
            const minimum = 1000;
            const maximum = 2000;
            const calls: number[] = [];

            // Make multiple calls with real randomness
            for(let attempt = 0; attempt < 100; attempt++) {
                await randomSleep(minimum, maximum);
            }

            // Read the durations back off the timer, which saw every one of them.
            for(const call of setTimeoutSpy.mock.calls) {
                const duration = call[1];
                assert(typeof duration === 'number', 'randomSleep always hands the timer a numeric duration');
                calls.push(duration);
            }

            // All values should be within range
            calls.forEach(function(duration) {
                expect(duration).toBeGreaterThanOrEqual(minimum);
                expect(duration).toBeLessThanOrEqual(maximum);
            });

            // Should have some variation (not all the same value)
            const uniqueValues = new Set(calls);
            expect(uniqueValues.size).toBeGreaterThan(10);
        });
    });
});
