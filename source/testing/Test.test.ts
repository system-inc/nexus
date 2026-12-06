// Holds each assertion's failure to saying what was expected and what came, in plain words, with the note when one is
// given and a line diff when a value spans lines. Whether each one fails at all is the bootstrap's to prove.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { AssertionError } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// What call failed with, held to being an assertion's failure.
function failureMessage(call: () => unknown): string {
    const thrown = Assert.throws(call, { name: 'AssertionError' });
    Assert.true(thrown instanceof AssertionError);
    return thrown.message;
}

Test.group('a failed assertion says', function() {
    Test.case('both values on a line each when they are short', function() {
        Assert.equal(
            failureMessage(function() {
                Assert.equal('abd', 'abc');
            }),
            "Assert.equal failed: the values differ\nexpected: 'abc'\ncame:     'abd'",
        );
    });

    Test.case('its note after the headline', function() {
        Assert.equal(
            failureMessage(function() {
                Assert.equal(2, 3, 'for count 3');
            }),
            'Assert.equal failed: the values differ\nreason: for count 3\nexpected: 3\ncame:     2',
        );
    });

    Test.case('a line diff when a value spans lines', function() {
        const expected = { first: 'a'.repeat(40), second: 'b'.repeat(40), third: 'c'.repeat(40) };
        const came = { first: 'a'.repeat(40), second: 'B'.repeat(40), third: 'c'.repeat(40) };
        Assert.equal(
            failureMessage(function() {
                Assert.equal(came, expected);
            }),
            [
                'Assert.equal failed: the values differ',
                '(- expected, + came)',
                '  {',
                `    first: '${'a'.repeat(40)}',`,
                `-   second: '${'b'.repeat(40)}',`,
                `+   second: '${'B'.repeat(40)}',`,
                `    third: '${'c'.repeat(40)}'`,
                '  }',
            ].join('\n'),
        );
    });

    Test.case('that two values printing the same still differ', function() {
        Assert.contains(
            failureMessage(function() {
                // Two functions print by their name, and are equal only when they are the same function.
                Assert.equal<unknown>(
                    function named() {
                        return 1;
                    },
                    function named() {
                        return 2;
                    },
                );
            }),
            'They print the same but differ',
        );
    });

    Test.case("an error's message that differs, and the pattern it didn't match", function() {
        const refusing = function(): never {
            throw new RangeError('out of range');
        };
        Assert.equal(
            failureMessage(function() {
                Assert.throws(refusing, { message: 'in range' });
            }),
            "Assert.throws failed: the error's message differs\nexpected: 'in range'\ncame:     'out of range'",
        );
        Assert.equal(
            failureMessage(function() {
                Assert.throws(refusing, { message: /^range/u });
            }),
            "Assert.throws failed: the error's message doesn't match\npattern: /^range/u\ncame:     'out of range'",
        );
    });

    Test.case('what a call returned when it should have thrown', function() {
        Assert.equal(
            failureMessage(function() {
                Assert.throws(function() {
                    return 42;
                });
            }),
            'Assert.throws failed: the call returned without throwing\nreturned: 42',
        );
    });

    Test.case('the part a text lacks, and the item a collection lacks', function() {
        Assert.equal(
            failureMessage(function() {
                Assert.contains('a cut tree', 'whole');
            }),
            "Assert.contains failed: the text doesn't contain the part\npart: 'whole'\ntext: 'a cut tree'",
        );
        Assert.equal(
            failureMessage(function() {
                Assert.contains([1, 2], 3);
            }),
            "Assert.contains failed: the collection doesn't contain the item\nitem:       3\ncollection: [ 1, 2 ]",
        );
    });

    Test.case('why the test was failed by hand', function() {
        Assert.equal(
            failureMessage(function() {
                Assert.fail('the base build never arrived');
            }),
            'Assert.fail: the base build never arrived',
        );
    });
});

Test.group('an assertion that holds', function() {
    Test.case('throws answers what was thrown', function() {
        const failure = new Error('refused');
        Assert.equal(
            Assert.throws(function() {
                throw failure;
            }),
            failure,
        );
    });

    Test.case('rejects answers the rejection', async function() {
        const failure = new Error('refused');
        Assert.equal(await Assert.rejects(Promise.reject(failure)), failure);
    });

    Test.case('equal compares maps, sets and bytes by what they hold', function() {
        Assert.equal(new Map([['a', new Set([1])]]), new Map([['a', new Set([1])]]));
        Assert.equal(new Uint8Array([1, 2]), new Uint8Array([1, 2]));
        Assert.notEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]));
    });
});
