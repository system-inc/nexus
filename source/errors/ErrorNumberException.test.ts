// Holds isFileNotFoundError to the error a system call throws for a missing path and to nothing else, and
// errorCauseWithoutPath to the cause Node writes with its code and path taken off. The real error comes from
// process.chdir, which throws Node's own system error for a directory that isn't there, as File never throws one.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    errorCauseWithoutPath,
    isErrorNumberException,
    isFileNotFoundError,
} from '@nexus/source/errors/ErrorNumberException';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Path } from '@nexus/source/file-system/Path';
import { Machine } from '@nexus/source/system/Machine';
import { Test } from '@nexus/source/testing/Test';

// The directory a change below is refused on, under a directory that isn't there.
const missingPath = Path.join(
    requireSuccessOutcome(Machine.temporaryDirectory()).path,
    'nexus-error-number-exception-missing',
    'directory',
);

// Changes the working directory to one that isn't there, which Node refuses with its own system error.
function changeToMissingDirectory(): void {
    // cohere-disable-next-line nexus/correctness-require-working-directory -- Node's own system error for a missing directory is what these cases judge, and only the real process throws it
    process.chdir(missingPath);
}

// What a call threw, or undefined when it threw nothing.
function thrownBy(call: () => unknown): unknown {
    try {
        call();
    }
    catch(error) {
        return error;
    }
    return undefined;
}

Test.group('isFileNotFoundError', function() {
    Test.case('is true for the error a change to a missing directory throws', function() {
        Assert.equal(isFileNotFoundError(thrownBy(changeToMissingDirectory)), true);
    });

    Test.case('is false for a system error with another code', function() {
        Assert.equal(isFileNotFoundError(Object.assign(new Error('denied'), { code: 'EACCES' })), false);
    });

    Test.case('is false for an error with no code, and for a value that is no error', function() {
        Assert.equal(isFileNotFoundError(new Error('ENOENT')), false);
        Assert.equal(isFileNotFoundError({ code: 'ENOENT' }), false);
        Assert.equal(isFileNotFoundError(undefined), false);
    });
});

Test.group('errorCauseWithoutPath', function() {
    Test.case("keeps the cause of a missing directory's error and names no path", function() {
        const cause = errorCauseWithoutPath(thrownBy(changeToMissingDirectory));
        Assert.equal(cause, 'no such file or directory');
    });

    Test.case('takes the code and the call off a message Node wrote', function() {
        Assert.equal(
            errorCauseWithoutPath(new Error("EACCES: permission denied, open '/home/someone/a.txt'")),
            'permission denied',
        );
    });

    Test.case('keeps a message with neither part whole, and reads a value that is no error as text', function() {
        Assert.equal(errorCauseWithoutPath(new Error('it is cut off')), 'it is cut off');
        Assert.equal(errorCauseWithoutPath('plain words'), 'plain words');
    });
});

Test.group('ErrorNumberException', function() {
    Test.group('isErrorNumberException', function() {
        Test.case('accepts the error a failed system call throws', function() {
            const thrown = thrownBy(changeToMissingDirectory);

            Assert.equal(isErrorNumberException(thrown) && thrown.code, 'ENOENT');
        });

        Test.case('accepts an Error with a string code', function() {
            const error = Object.assign(new Error('Permission denied'), { code: 'EPERM' });

            Assert.equal(isErrorNumberException(error), true);
        });

        Test.case('accepts an Error with no code', function() {
            Assert.equal(isErrorNumberException(new Error('Something failed')), true);
        });

        Test.case('rejects an Error whose code is a number', function() {
            const error = Object.assign(new Error('Process exited'), { code: 1 });

            Assert.equal(isErrorNumberException(error), false);
        });

        Test.case('rejects a value that is not an Error, even one carrying a code', function() {
            Assert.equal(isErrorNumberException({ code: 'ENOENT', message: 'Looks like an error' }), false);
            Assert.equal(isErrorNumberException('ENOENT'), false);
            Assert.equal(isErrorNumberException(undefined), false);
            Assert.equal(isErrorNumberException(null), false);
        });
    });
});
