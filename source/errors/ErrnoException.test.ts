// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { isErrnoException } from '@nexus/source/errors/ErrnoException';

describe('ErrnoException', function() {
    describe('isErrnoException', function() {
        it('should accept the error a failed file system call throws', function() {
            const missingPath = NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-errno-exception-missing', 'file');
            let thrown: unknown;
            try {
                NodeFileSystem.readFileSync(missingPath);
            }
            catch(error) {
                thrown = error;
            }

            expect(isErrnoException(thrown) && thrown.code).toBe('ENOENT');
        });

        it('should accept an Error with a string code', function() {
            const error = Object.assign(new Error('Permission denied'), { code: 'EPERM' });

            expect(isErrnoException(error)).toBe(true);
        });

        it('should accept an Error with no code', function() {
            expect(isErrnoException(new Error('Something failed'))).toBe(true);
        });

        it('should reject an Error whose code is a number', function() {
            const error = Object.assign(new Error('Process exited'), { code: 1 });

            expect(isErrnoException(error)).toBe(false);
        });

        it('should reject a value that is not an Error, even one carrying a code', function() {
            expect(isErrnoException({ code: 'ENOENT', message: 'Looks like an error' })).toBe(false);
            expect(isErrnoException('ENOENT')).toBe(false);
            expect(isErrnoException(undefined)).toBe(false);
            expect(isErrnoException(null)).toBe(false);
        });
    });
});
