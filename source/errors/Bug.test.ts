// Holds isBug, rethrowIfBug, recordIfBug and reportIfBug to which thrown values are bugs, each kind shown as one
// and each failure shown coming back for the catch to handle, and BugError to the name and marker its subclasses carry.

// Dependencies - Node
import * as NodeVirtualMachine from 'node:vm';

// Dependencies - Nexus
import { Assert, AssertionError, collectAssertionFailures } from '@nexus/source/errors/Assert';
import { BugError, isBug, recordIfBug, reportIfBug, rethrowIfBug } from '@nexus/source/errors/Bug';
import { Test } from '@nexus/source/testing/Test';

// A kind of bug with its own class, as a project's own bug-class errors are.
class SchemaDriftError extends BugError {}

// A thrown value, named by what it is.
interface ThrownRowInterface {
    readonly name: string;
    readonly value: unknown;
}

const bugRows: readonly ThrownRowInterface[] = [
    { name: 'a failed assertion', value: new AssertionError('broken') },
    { name: 'a type error', value: new TypeError('not a function') },
    { name: 'a reference error', value: new ReferenceError('not defined') },
    { name: 'a syntax error', value: new SyntaxError('unexpected token') },
    { name: 'a range error', value: new RangeError('out of range') },
    { name: 'a bug error', value: new BugError('our bug') },
    { name: 'an error of a class that extends BugError', value: new SchemaDriftError('the column moved') },
    {
        name: 'a type error made in another realm',
        value: NodeVirtualMachine.runInNewContext('new TypeError("elsewhere")'),
    },
    {
        name: 'an error made in another realm whose bug field is true',
        value: NodeVirtualMachine.runInNewContext('Object.assign(new Error("elsewhere"), { bug: true })'),
    },
];

const failureRows: readonly ThrownRowInterface[] = [
    { name: 'a plain error', value: new Error('expected') },
    { name: 'a system error with a code', value: Object.assign(new Error('no such file'), { code: 'ENOENT' }) },
    { name: 'an error whose bug field is false', value: Object.assign(new Error('handled'), { bug: false }) },
    { name: 'an object that is no error, marked a bug', value: { name: 'TypeError', bug: true } },
    { name: 'a string', value: 'expected' },
    { name: 'undefined', value: undefined },
];

Test.group('BugError', function() {
    Test.case('is named for the class it was made from', function() {
        Assert.equal(new BugError('our bug').name, 'BugError');
        Assert.equal(new SchemaDriftError('the column moved').name, 'SchemaDriftError');
    });

    Test.case('keeps its message', function() {
        Assert.equal(new SchemaDriftError('the column moved').message, 'the column moved');
    });
});

Test.group('isBug', function() {
    Test.table('answers true for each kind of bug', bugRows, function(testContext, row) {
        Assert.true(isBug(row.value));
    });

    Test.table('answers false for each failure a catch may handle', failureRows, function(testContext, row) {
        Assert.false(isBug(row.value));
    });
});

Test.group('rethrowIfBug', function() {
    Test.table('throws a bug again, the very same value', bugRows, function(testContext, row) {
        const thrown = Assert.throws(function() {
            rethrowIfBug(row.value);
        });
        Assert.same(thrown, row.value);
    });

    Test.table('lets a failure pass, for the catch to handle', failureRows, function(testContext, row) {
        rethrowIfBug(row.value);
    });

    Test.case('throws a failed assertion again telling no collector a second time', function() {
        const error = new AssertionError('broken');
        const told: AssertionError[] = [];
        const thrown = collectAssertionFailures(
            function(failure) {
                told.push(failure);
            },
            function() {
                return Assert.throws(function() {
                    rethrowIfBug(error);
                });
            },
        );
        Assert.same(thrown, error);
        Assert.empty(told);
    });
});

Test.group('reportIfBug', function() {
    Test.table('writes a bug, naming where, with its stack, and answers true', bugRows, function(testContext, row) {
        const written: string[] = [];
        Assert.true(
            reportIfBug(row.value, 'the claim sweep', function(text) {
                written.push(text);
            }),
        );
        Assert.equal(written.length, 1);
        Assert.matches(written[0] ?? '', /^bug in the claim sweep: /);
    });

    Test.case("writes a bug's stack, which says where the code went wrong", function() {
        const error = new TypeError('not a function');
        const written: string[] = [];
        reportIfBug(error, 'the claim sweep', function(text) {
            written.push(text);
        });
        Assert.equal(written, [`bug in the claim sweep: ${error.stack ?? ''}`]);
    });

    Test.case("writes the stack of a bug made in another realm, which instanceof wouldn't know", function() {
        const error: unknown = NodeVirtualMachine.runInNewContext('new TypeError("elsewhere")');
        const written: string[] = [];
        reportIfBug(error, 'the claim sweep', function(text) {
            written.push(text);
        });
        Assert.matches(written[0] ?? '', /^bug in the claim sweep: TypeError: elsewhere\n\s+at /);
    });

    Test.table('writes nothing for a failure and answers false', failureRows, function(testContext, row) {
        const written: string[] = [];
        Assert.false(
            reportIfBug(row.value, 'the claim sweep', function(text) {
                written.push(text);
            }),
        );
        Assert.empty(written);
    });
});

Test.group('recordIfBug', function() {
    Test.table('hands a bug to record, the very same error, and answers true', bugRows, function(testContext, row) {
        const recorded: Error[] = [];
        Assert.true(
            recordIfBug(row.value, function(bug) {
                recorded.push(bug);
            }),
        );
        Assert.equal(recorded.length, 1);
        Assert.same<unknown, unknown>(recorded[0], row.value);
    });

    Test.table('records nothing for a failure and answers false', failureRows, function(testContext, row) {
        const recorded: Error[] = [];
        Assert.false(
            recordIfBug(row.value, function(bug) {
                recorded.push(bug);
            }),
        );
        Assert.empty(recorded);
    });
});
