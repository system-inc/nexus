/*
 * Checks the tripwires: off unless asked; in Record mode a call from the house's code inside a case written once with
 * its caller and the call going through; in Throw mode the same call refused, naming the caller and the capability call
 * to use; a call outside every case going through untouched; and the globals put back once the tripwires are let go.
 * Each case lays them and puts the globals back before it ends, so no other case or file sees them.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { installTestTripwires, testTripwiresMode } from '@nexus/source/testing/TestTripwires';

Test.group('testTripwiresMode', function() {
    Test.table(
        'reads the mode the variable asks for, and Off for anything else',
        [
            { name: 'Throw', value: 'Throw', mode: 'Throw' },
            { name: 'Record', value: 'Record', mode: 'Record' },
            { name: 'unset', value: undefined, mode: 'Off' },
            { name: 'a word it does not know', value: 'throw', mode: 'Off' },
        ],
        function(testContext, row) {
            Assert.equal(testTripwiresMode(row.value), row.mode);
        },
    );
});

Test.group('installTestTripwires', function() {
    Test.case('lays nothing when it is off', function() {
        const dateNow = Date.now;

        const release = installTestTripwires({
            mode: 'Off',
            runningCase: function() {
                return 'a case';
            },
        });
        release();

        Assert.same(Date.now, dateNow);
    });

    Test.case('records a call from house code inside a case once, naming the caller, and lets it through', function() {
        const written: string[] = [];
        const release = installTestTripwires({
            mode: 'Record',
            runningCase: function() {
                return 'reads the time';
            },
            write: function(line) {
                written.push(line);
            },
        });
        const reads: number[] = [];
        try {
            // The same caller twice, which is written once.
            for(let count = 0; count < 2; count++) {
                // cohere-disable-next-line nexus/correctness-require-clock -- the platform's own call is the tripwire this case trips on purpose
                reads.push(Date.now());
            }
        }
        finally {
            release();
        }

        Assert.true(
            reads.every(function(read) {
                return read > 0;
            }),
        );
        Assert.equal(written.length, 1);
        Assert.matches(
            written[0] ?? '',
            /^nexus tripwire: Date\.now from \/.*\/TestTripwires\.test\.ts:\d+:\d+ in 'reads the time' of /u,
        );
    });

    Test.case(
        'throws at a call from house code inside a case, naming the caller and the capability call to use',
        function() {
            const release = installTestTripwires({
                mode: 'Throw',
                runningCase: function() {
                    return 'draws a number';
                },
            });
            try {
                Assert.throws(
                    function() {
                        // cohere-disable-next-line nexus/correctness-require-random -- the platform's own call is the tripwire this case trips on purpose
                        Math.random();
                    },
                    {
                        name: 'BugError',
                        message:
                            /^Math\.random was called from \/.*\/TestTripwires\.test\.ts:\d+:\d+ in a test case; use Random/u,
                    },
                );
            }
            finally {
                release();
            }
        },
    );

    Test.case('lets a call outside every case through untouched', function() {
        const release = installTestTripwires({
            mode: 'Throw',
            runningCase: function() {
                return undefined;
            },
        });
        try {
            // cohere-disable-next-line nexus/correctness-require-clock -- the platform's own call is the tripwire this case proves stays quiet outside a case
            Assert.true(Date.now() > 0);
        }
        finally {
            release();
        }
    });

    Test.case('puts every global back once it is let go', function() {
        const originals = [Date.now, Math.random, globalThis.setTimeout, globalThis.setInterval];

        installTestTripwires({
            mode: 'Throw',
            runningCase: function() {
                return undefined;
            },
        })();

        Assert.equal([Date.now, Math.random, globalThis.setTimeout, globalThis.setInterval], originals);
    });
});
