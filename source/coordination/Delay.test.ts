// Dependencies - Nexus
import { backoffNext, delay, waitUntil } from '@nexus/source/coordination/Delay';

describe('backoffNext', function() {
    beforeEach(function() {
        jest.clearAllMocks();
        // Mock Math.random to return predictable values
        jest.spyOn(Math, 'random').mockReturnValue(0.5);
    });

    afterEach(function() {
        jest.restoreAllMocks();
    });

    describe('parameter validation', function() {
        it('should throw error for attempt number less than 1', function() {
            expect(() => backoffNext(0)).toThrow('Attempt number must be at least 1.');
            expect(() => backoffNext(-1)).toThrow('Attempt number must be at least 1.');
        });

        it('should throw error when minMs is greater than maxMs', function() {
            expect(() => backoffNext(1, 5000, 1000)).toThrow(
                'Minimum delay must be less than or equal to maximum delay.',
            );
        });
    });

    describe('exponential backoff calculation', function() {
        it('should calculate correct backoff for attempt 1', function() {
            const result = backoffNext(1, 1000, 10000, false);
            expect(result).toBe(1000);
        });

        it('should calculate correct backoff for attempt 2', function() {
            const result = backoffNext(2, 1000, 10000, false);
            expect(result).toBe(2000);
        });

        it('should calculate correct backoff for attempt 3', function() {
            const result = backoffNext(3, 1000, 10000, false);
            expect(result).toBe(4000);
        });

        it('should cap backoff at maxMs', function() {
            const result = backoffNext(10, 1000, 5000, false);
            expect(result).toBe(5000);
        });
    });

    describe('jitter application', function() {
        it('should apply jitter when enabled (default)', function() {
            // Math.random returns 0.5, so jitter should be 0.5 + 0.5 * 0.5 = 0.75
            // Backoff for attempt 2 is 2000, with jitter: Math.floor(2000 * 0.75) = 1500
            const result = backoffNext(2, 1000, 10000);
            expect(result).toBe(1500);
        });

        it('should not apply jitter when disabled', function() {
            const result = backoffNext(2, 1000, 10000, false);
            expect(result).toBe(2000);
        });

        it('should ensure jittered value is at least minMs', function() {
            // Mock Math.random to return 0 (minimum jitter)
            jest.spyOn(Math, 'random').mockReturnValue(0);
            const result = backoffNext(1, 1000, 10000);
            expect(result).toBe(1000);
        });

        it('should ensure jittered value does not exceed maxMs', function() {
            // Test with a scenario where jitter could exceed maxMs
            // Attempt 10 gives 1000 * 2^9 = 512000, capped at 2000, then jittered to Math.floor(2000 * 0.75) = 1500
            const result = backoffNext(10, 1000, 2000);
            expect(result).toBe(1500);
        });
    });

    describe('default parameters', function() {
        it('should use default values when not provided', function() {
            const result = backoffNext(1);
            // Default: attempt 1, min=1000, max=180000
            // Backoff = 1000 * 2^0 = 1000, jittered = Math.floor(1000 * 0.75) = 750, clamped to min=1000
            expect(result).toBe(1000);
        });

        it('should use default maxMs when not provided', function() {
            const result = backoffNext(1, 2000);
            // attempt 1, min=2000, max=180000 (default)
            // Backoff = 2000 * 2^0 = 2000, jittered = Math.floor(2000 * 0.75) = 1500, clamped to min=2000
            expect(result).toBe(2000);
        });
    });

    describe('edge cases', function() {
        it('should handle minMs equal to maxMs', function() {
            const result = backoffNext(5, 1000, 1000, false);
            expect(result).toBe(1000);
        });

        it('should handle very large attempt numbers', function() {
            const result = backoffNext(20, 100, 5000, false);
            expect(result).toBe(5000);
        });

        it('should handle small delay values', function() {
            const result = backoffNext(1, 1, 10, false);
            expect(result).toBe(1);
        });
    });

    describe('randomness verification', function() {
        it('should produce different jittered values with different random values', function() {
            // First call with Math.random = 0.2
            jest.spyOn(Math, 'random').mockReturnValueOnce(0.2);
            const result1 = backoffNext(2, 1000, 10000);
            // Backoff = 2000, jitter = 0.5 + 0.2 * 0.5 = 0.6, result = Math.floor(2000 * 0.6) = 1200
            expect(result1).toBe(1200);

            // Second call with Math.random = 0.8
            jest.spyOn(Math, 'random').mockReturnValueOnce(0.8);
            const result2 = backoffNext(2, 1000, 10000);
            // Backoff = 2000, jitter = 0.5 + 0.8 * 0.5 = 0.9, result = Math.floor(2000 * 0.9) = 1800
            expect(result2).toBe(1800);
        });
    });
});

describe('waitUntil', function() {
    it('resolves with the first truthy value the condition returns', async function() {
        let asks = 0;
        const value = await waitUntil(
            function() {
                asks += 1;
                return asks >= 3 ? `ready after ${asks}` : undefined;
            },
            { intervalInMilliseconds: 1 },
        );
        expect(value).toBe('ready after 3');
    });

    it('awaits an async condition', async function() {
        let asks = 0;
        const value = await waitUntil(
            async function() {
                asks += 1;
                // A real await, so the condition genuinely settles later than it is called.
                await delay(1);
                return asks >= 2;
            },
            { intervalInMilliseconds: 1 },
        );
        expect(value).toBe(true);
    });

    it('rejects on timeout, naming the wait, rather than giving up silently', async function() {
        const startedAt = Date.now();
        await expect(
            waitUntil(
                function() {
                    return false;
                },
                { timeoutInMilliseconds: 40, intervalInMilliseconds: 5, description: 'the gate to open' },
            ),
        ).rejects.toThrow('Timed out after 40 ms waiting for the gate to open');
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(40);
    });

    it('asks once more at the deadline, so a condition true by then is heard', async function() {
        const deadlineAt = Date.now() + 30;
        const value = await waitUntil(
            function() {
                return Date.now() >= deadlineAt;
            },
            { timeoutInMilliseconds: 30, intervalInMilliseconds: 1_000 },
        );
        expect(value).toBe(true);
    });

    it('rejects with the condition own error when it throws, without asking again', async function() {
        let asks = 0;
        await expect(
            waitUntil(
                function() {
                    asks += 1;
                    throw new Error('the condition broke');
                },
                { timeoutInMilliseconds: 1_000, intervalInMilliseconds: 1 },
            ),
        ).rejects.toThrow('the condition broke');
        expect(asks).toBe(1);
    });
});
