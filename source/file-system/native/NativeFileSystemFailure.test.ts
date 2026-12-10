// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { fileSystemFailure, fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureSystemWords } from '@nexus/source/file-system/native/NativeFileSystemFailure';
import { systemError } from '@nexus/source/file-system/tests/FileFixtures';
import { Test } from '@nexus/source/testing/Test';

Test.group('NativeFileSystemFailure', function() {
    Test.case(
        "says the system's own words for a failure's code, and its own for one the system never gave",
        function() {
            Assert.equal(
                fileSystemFailureSystemWords(fileSystemFailure(systemError('ENOENT'), 'Read', '/a')),
                'no such file or directory',
            );
            Assert.equal(
                fileSystemFailureSystemWords(fileSystemFailure(systemError('EACCES'), 'Read', '/a')),
                'permission denied',
            );
            Assert.equal(
                fileSystemFailureSystemWords(fileSystemFailure(systemError('ERR_FS_CP_EINVAL'), 'Copy', '/a')),
                'failed (ERR_FS_CP_EINVAL)',
            );
            Assert.equal(
                fileSystemFailureSystemWords(
                    fileSystemFailureOf({ failure: 'NotNamedPipe', code: undefined, operation: 'Write', path: '/a' }),
                ),
                'not a named pipe',
            );
        },
    );
});
