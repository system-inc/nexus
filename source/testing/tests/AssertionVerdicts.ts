/*
 * The bootstrap's proof of each assertion, run as a test file of its own: TestBootstrap.test.ts runs it in a child under
 * the house's reporter and reads that every test here passed. Each assertion is called with a value that must fail it,
 * held to failing by node:assert rather than by the assertion under proof, and one it must pass. It sits here rather
 * than in the bootstrap because importing Test.ts arms its seal, which a file written on node:test alone can't carry.
 */

// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';

// Dependencies - Nexus
import { Assert, Check } from '@nexus/source/errors/Assert';
import { AssertionError } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// Holds call to failing as an assertion fails: throwing a AssertionError, saying what pattern says when given. The
// failure is marked judged, since a failed assertion caught and not judged still fails the case.
function failsAssertion(call: () => unknown, pattern?: RegExp): void {
    NodeAssert.throws(call, function(error) {
        if(!(error instanceof AssertionError)) {
            return false;
        }
        error.judged = true;
        return pattern === undefined || pattern.test(error.message);
    });
}

async function rejectsAssertion(call: () => Promise<unknown>): Promise<void> {
    await NodeAssert.rejects(call, function(error) {
        if(!(error instanceof AssertionError)) {
            return false;
        }
        error.judged = true;
        return true;
    });
}

Test.group('each assertion fails what it must and passes what it may', function() {
    Test.case('equal', function() {
        Assert.equal({ list: [1, 2], bytes: new Uint8Array([1]) }, { list: [1, 2], bytes: new Uint8Array([1]) });
        failsAssertion(function() {
            Assert.equal({ list: [1, 2] }, { list: [1, 3] });
        });
        failsAssertion(function() {
            Assert.equal(0, -0);
        });
        failsAssertion(function() {
            Assert.equal<unknown>(new Uint8Array([1]), [1]);
        });
    });

    Test.case('notEqual', function() {
        Assert.notEqual([1], [2]);
        failsAssertion(function() {
            Assert.notEqual([1], [1]);
        });
    });

    Test.case('true and false', function() {
        Assert.true(true);
        Assert.false(false);
        failsAssertion(function() {
            Assert.true(false);
        });
        failsAssertion(function() {
            Assert.false(true);
        });
    });

    Test.case('matches', function() {
        Assert.matches('a cut tree', /cut/u);
        failsAssertion(function() {
            Assert.matches('a cut tree', /whole/u);
        });
    });

    Test.case('notMatches', function() {
        Assert.doesNotMatch('a cut tree', /whole/u);
        failsAssertion(function() {
            Assert.doesNotMatch('a cut tree', /cut/u);
        });
    });

    Test.case('contains', function() {
        Assert.contains('a cut tree', 'cut');
        Assert.contains([{ a: 1 }, { a: 2 }], { a: 2 });
        failsAssertion(function() {
            Assert.contains('a cut tree', 'whole');
        });
        failsAssertion(function() {
            Assert.contains(new Set([1, 2]), 3);
        });
    });

    Test.case('notContains', function() {
        Assert.doesNotContain('a cut tree', 'whole');
        Assert.doesNotContain([{ a: 1 }], { a: 2 });
        failsAssertion(function() {
            Assert.doesNotContain('a cut tree', 'cut');
        });
        failsAssertion(function() {
            Assert.doesNotContain(new Set([{ a: 1 }]), { a: 1 });
        });
    });

    Test.case('throws', function() {
        const thrown = Assert.throws(
            function() {
                throw new RangeError('out of range');
            },
            { name: 'RangeError', message: 'out of range' },
        );
        NodeAssert.ok(thrown instanceof RangeError);
        Assert.throws(
            function() {
                throw new RangeError('out of range');
            },
            { message: /of range/u },
        );
        failsAssertion(function() {
            Assert.throws(function() {
                return 'returned';
            });
        });
        failsAssertion(function() {
            Assert.throws(function() {
                return Promise.resolve();
            });
        }, /the call returned a promise, which rejects rather than throws/u);
        failsAssertion(function() {
            Assert.throws(
                function() {
                    throw new RangeError('out of range');
                },
                { name: 'TypeError' },
            );
        });
        failsAssertion(function() {
            Assert.throws(
                function() {
                    throw new RangeError('out of range');
                },
                { message: 'out' },
            );
        });
        failsAssertion(function() {
            Assert.throws(
                function() {
                    throw new RangeError('out of range');
                },
                { message: /^range/u },
            );
        });
    });

    Test.case('rejects', async function() {
        const failure = new Error('refused');
        NodeAssert.equal(await Assert.rejects(Promise.reject(failure), { message: 'refused' }), failure);
        await Assert.rejects(
            async function() {
                await Promise.resolve();
                throw failure;
            },
            { name: 'Error' },
        );
        await rejectsAssertion(function() {
            return Assert.rejects(Promise.resolve('resolved'));
        });
        await rejectsAssertion(function() {
            return Assert.rejects(function(): Promise<unknown> {
                throw failure;
            });
        });
        await rejectsAssertion(function() {
            return Assert.rejects(Promise.reject(failure), { message: 'accepted' });
        });
    });

    Test.case('fail', function() {
        failsAssertion(function() {
            Assert.fail('it was never meant to get here');
        });
    });

    Test.case('holds', function() {
        Assert.passes({ outcome: 'Success' });
        failsAssertion(function() {
            Assert.passes({ outcome: 'Failure', message: 'the port is 81' });
        }, /^Assert\.passes failed: the port is 81$/u);
        failsAssertion(function() {
            Assert.passes({ outcome: 'Failure', message: 'the port is 81' }, 'for the sample');
        }, /^Assert\.passes failed: the port is 81\nreason: for the sample$/u);
    });

    Test.case('success and failure', function() {
        const parsed:
            | { readonly outcome: 'Success'; readonly value: number }
            | { readonly outcome: 'Failure'; readonly message: string } = {
            outcome: 'Success',
            value: 8080,
        };
        Assert.succeeded(parsed);
        // Narrowed by the assertion, so the value reads without a check of its own.
        NodeAssert.equal(parsed.value, 8080);
        Assert.failed({ outcome: 'Failure', message: 'the port is past 65535' }, { message: /port/u });
        Assert.failed({ outcome: 'Failure', message: 'the port is past 65535' }, { message: 'the port is past 65535' });
        failsAssertion(function() {
            Assert.succeeded({ outcome: 'Failure', message: 'the port is past 65535' });
        }, /^Assert\.succeeded failed: the result is a Failure\nmessage: 'the port is past 65535'$/u);
        failsAssertion(function() {
            Assert.failed({ outcome: 'Success' });
        }, /^Assert\.failed didn't pass: the result is a Success/u);
        failsAssertion(function() {
            Assert.failed({ outcome: 'Failure', message: 'the port is past 65535' }, { message: /host/u });
        }, /the failure's message doesn't match/u);
        failsAssertion(function() {
            Assert.failed({ outcome: 'Failure' }, { message: /port/u });
        }, /the failure has no message/u);
    });

    Test.case('each check answers a value and stops nothing', function() {
        NodeAssert.deepEqual(Check.equal(1, 1), { outcome: 'Success' });
        NodeAssert.deepEqual(Check.equal(2, 3, 'for count 3'), {
            outcome: 'Failure',
            message: 'Check.equal failed: the values differ\nreason: for count 3\nexpected: 3\ncame:     2',
        });
        NodeAssert.equal(Check.notEqual(1, 2).outcome, 'Success');
        NodeAssert.equal(Check.notEqual(1, 1).outcome, 'Failure');
        NodeAssert.equal(Check.true(true).outcome, 'Success');
        NodeAssert.equal(Check.true(false).outcome, 'Failure');
        NodeAssert.equal(Check.false(false).outcome, 'Success');
        NodeAssert.equal(Check.false(true).outcome, 'Failure');
        NodeAssert.equal(Check.matches('a cut tree', /cut/u).outcome, 'Success');
        NodeAssert.equal(Check.matches('a cut tree', /whole/u).outcome, 'Failure');
        NodeAssert.equal(Check.doesNotMatch('a cut tree', /whole/u).outcome, 'Success');
        NodeAssert.equal(Check.doesNotMatch('a cut tree', /cut/u).outcome, 'Failure');
        NodeAssert.equal(Check.contains([1, 2], 2).outcome, 'Success');
        NodeAssert.equal(Check.contains('a cut tree', 'whole').outcome, 'Failure');
        NodeAssert.equal(Check.doesNotContain([1, 2], 3).outcome, 'Success');
        NodeAssert.equal(Check.doesNotContain('a cut tree', 'cut').outcome, 'Failure');
        NodeAssert.equal(Check.succeeded({ outcome: 'Success' }).outcome, 'Success');
        NodeAssert.equal(Check.succeeded({ outcome: 'Failure', message: 'no' }).outcome, 'Failure');
        NodeAssert.equal(Check.failed({ outcome: 'Failure', message: 'no' }, { message: 'no' }).outcome, 'Success');
        NodeAssert.equal(Check.failed({ outcome: 'Success' }).outcome, 'Failure');
        NodeAssert.deepEqual(Check.all([Check.equal(1, 1), Check.true(true)]), { outcome: 'Success' });
        NodeAssert.deepEqual(Check.all([Check.equal(1, 2), Check.true(true), Check.false(true)]), {
            outcome: 'Failure',
            message:
                'Check.equal failed: the values differ\nexpected: 2\ncame:     1\n\nCheck.false failed: the condition is true',
        });
    });
});
