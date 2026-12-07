// Holds isDefect and rethrowDefect to which thrown values are defects, each kind shown as one and each failure shown
// coming back for the catch to handle.

// Dependencies - Node
import * as NodeVirtualMachine from 'node:vm';

// Dependencies - Nexus
import { Assert, AssertionError, collectAssertionFailures } from '@nexus/source/errors/Assert';
import { isDefect, rethrowDefect } from '@nexus/source/errors/Defect';
import { Test } from '@nexus/source/testing/Test';

// An error a class marks as a defect, as a project's own bug-class errors do.
class MarkedDefectError extends Error {
    readonly defect = true;
}

// A thrown value, named by what it is.
interface ThrownRowInterface {
    readonly name: string;
    readonly value: unknown;
}

const defectRows: readonly ThrownRowInterface[] = [
    { name: 'a failed assertion', value: new AssertionError('broken') },
    { name: 'a type error', value: new TypeError('not a function') },
    { name: 'a reference error', value: new ReferenceError('not defined') },
    { name: 'a syntax error', value: new SyntaxError('unexpected token') },
    { name: 'an error whose class marks it a defect', value: new MarkedDefectError('our bug') },
    {
        name: 'a type error made in another realm',
        value: NodeVirtualMachine.runInNewContext('new TypeError("elsewhere")'),
    },
];

const failureRows: readonly ThrownRowInterface[] = [
    { name: 'a plain error', value: new Error('expected') },
    { name: 'a range error', value: new RangeError('out of range') },
    { name: 'a system error with a code', value: Object.assign(new Error('no such file'), { code: 'ENOENT' }) },
    { name: 'an error whose defect field is false', value: Object.assign(new Error('handled'), { defect: false }) },
    { name: 'an object that is no error, marked a defect', value: { name: 'TypeError', defect: true } },
    { name: 'a string', value: 'expected' },
    { name: 'undefined', value: undefined },
];

Test.group('isDefect', function() {
    Test.table('answers true for each kind of defect', defectRows, function(testContext, row) {
        Assert.true(isDefect(row.value));
    });

    Test.table('answers false for each failure a catch may handle', failureRows, function(testContext, row) {
        Assert.false(isDefect(row.value));
    });
});

Test.group('rethrowDefect', function() {
    Test.table('throws a defect again, the very same value', defectRows, function(testContext, row) {
        const thrown = Assert.throws(function() {
            rethrowDefect(row.value);
        });
        Assert.same(thrown, row.value);
    });

    Test.table('lets a failure pass, for the catch to handle', failureRows, function(testContext, row) {
        rethrowDefect(row.value);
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
                    rethrowDefect(error);
                });
            },
        );
        Assert.same(thrown, error);
        Assert.empty(told);
    });
});
