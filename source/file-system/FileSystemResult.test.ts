// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { FileSystemFailureKindType } from '@nexus/source/file-system/FileSystemResult';
import {
    fileSystemFailure,
    fileSystemFailureCause,
    fileSystemFailureOf,
} from '@nexus/source/file-system/FileSystemResult';
import { Test } from '@nexus/source/testing/Test';

// A system error as Node throws one: an Error carrying the code.
function systemError(code: string): Error {
    return Object.assign(new Error(`${code}: what the system said, open '/a/b'`), { code });
}

interface CodeRowInterface {
    readonly name: string;
    readonly failure: FileSystemFailureKindType;
    readonly words: string;
}

Test.group('FileSystemResult', function() {
    Test.table(
        'reads the kind from the code, never the message',
        [
            { name: 'ENOENT', failure: 'NotFound', words: 'no such file' },
            { name: 'ENOTDIR', failure: 'NotFound', words: 'no such file' },
            { name: 'EACCES', failure: 'AccessDenied', words: 'permission denied' },
            { name: 'EPERM', failure: 'NotPermitted', words: 'permission denied' },
            { name: 'EISDIR', failure: 'IsDirectory', words: 'is a directory' },
            { name: 'ERR_FS_EISDIR', failure: 'IsDirectory', words: 'is a directory' },
            { name: 'EEXIST', failure: 'AlreadyExists', words: 'already exists' },
            { name: 'ENOTEMPTY', failure: 'NotEmpty', words: 'not empty' },
            { name: 'ENOSPC', failure: 'DiskFull', words: 'no space left on the volume' },
            { name: 'EDQUOT', failure: 'QuotaExceeded', words: 'the disk quota is spent' },
            { name: 'EROFS', failure: 'ReadOnly', words: 'the volume is read-only' },
            { name: 'ENAMETOOLONG', failure: 'NameTooLong', words: 'the name is too long' },
            { name: 'ELOOP', failure: 'LinkLoop', words: 'its symbolic links go around in a loop' },
            { name: 'EXDEV', failure: 'CrossesDevices', words: 'it would cross from one volume to another' },
            { name: 'EMFILE', failure: 'TooManyOpen', words: 'this process has too many files open' },
            { name: 'ENFILE', failure: 'TooManyOpenInSystem', words: 'the system has too many files open' },
            { name: 'EIO', failure: 'DeviceFailed', words: 'the disk failed to read or write' },
            { name: 'EBUSY', failure: 'Busy', words: 'it is busy' },
            { name: 'EINVAL', failure: 'Other', words: 'failed (EINVAL)' },
            { name: 'ECONNREFUSED', failure: 'Other', words: 'failed (ECONNREFUSED)' },
        ] satisfies readonly CodeRowInterface[],
        function(testContext, row) {
            Assert.equal(fileSystemFailure(systemError(row.name), 'Read', '/a/b'), {
                outcome: 'Failure',
                failure: row.failure,
                message: `cannot read /a/b: ${row.words}`,
                path: '/a/b',
                code: row.name,
            });
        },
    );

    Test.case('reads a code as the call says it means where that differs', function() {
        Assert.has(
            fileSystemFailure(systemError('ENOTDIR'), 'List', '/a', { codeMeanings: { ENOTDIR: 'NotDirectory' } }),
            { failure: 'NotDirectory', message: 'cannot list /a: not a directory', code: 'ENOTDIR' },
        );
    });

    Test.case('names the target of a move or copy after the path', function() {
        Assert.has(fileSystemFailure(systemError('ENOENT'), 'Move', '/a', { target: '/b' }), {
            message: 'cannot move /a to /b: no such file',
            path: '/a',
        });
    });

    Test.case('throws on an error with no code, since it is a bug and no system error', function() {
        Assert.throws(
            function() {
                fileSystemFailure(new Error('a bug in the caller'), 'Read', '/a');
            },
            { message: 'a bug in the caller' },
        );
    });

    Test.case('throws on an error whose code is a number, as a child process exit carries', function() {
        Assert.throws(
            function() {
                fileSystemFailure(Object.assign(new Error('exited'), { code: 1 }), 'Read', '/a');
            },
            { message: 'exited' },
        );
    });

    Test.case('throws on a thrown value that is not an Error', function() {
        Assert.throws(function() {
            fileSystemFailure({ code: 'ENOENT' }, 'Read', '/a');
        });
    });

    Test.case('states a failure the module names itself in its own words or the words given', function() {
        Assert.equal(
            fileSystemFailureOf({ failure: 'NotDirectory', code: 'ENOTDIR', operation: 'Remove', path: '/a' }),
            {
                outcome: 'Failure',
                failure: 'NotDirectory',
                message: 'cannot remove /a: not a directory',
                path: '/a',
                code: 'ENOTDIR',
            },
        );
        Assert.has(
            fileSystemFailureOf({
                failure: 'Sealed',
                code: undefined,
                operation: 'Read',
                path: '/a',
                words: 'outside',
            }),
            { message: 'cannot read /a: outside', code: undefined },
        );
    });

    Test.case('says a failure without its path, for a message someone else reads', function() {
        Assert.equal(
            fileSystemFailureCause(fileSystemFailure(systemError('ENOENT'), 'Read', '/home/someone/a')),
            'no such file',
        );
        Assert.equal(fileSystemFailureCause(fileSystemFailure(systemError('EINVAL'), 'Read', '/a')), 'failed (EINVAL)');
    });
});
