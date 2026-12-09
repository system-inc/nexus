/*
 * The machine's own file system, through node:fs: the one every door answers from outside every run of
 * runWithFileSystem (see FileSystem.ts), and the one the test's seal wraps for each case.
 */

// Dependencies - Nexus
import type { FileSystemInterface } from '@nexus/source/file-system/FileSystem';
import { NativeDirectory } from '@nexus/source/file-system/NativeDirectory';
import { NativeFile } from '@nexus/source/file-system/NativeFile';
import { NativeFileDescriptor } from '@nexus/source/file-system/NativeFileDescriptor';
import { NativeFilePipe } from '@nexus/source/file-system/NativeFilePipe';
import { NativeFileStream } from '@nexus/source/file-system/NativeFileStream';
import { NativeFileWatch } from '@nexus/source/file-system/NativeFileWatch';

/*
 * Each owner is read when it is asked for, never as this module loads: the native owners reach the doors, as
 * NativeDirectory reads the temporary directory through Machine and File, and the doors reach this module, so whichever
 * of them loads first would find the others not yet made.
 */
export const NativeFileSystem: FileSystemInterface = {
    get file() {
        return NativeFile;
    },
    get directory() {
        return NativeDirectory;
    },
    get stream() {
        return NativeFileStream;
    },
    get pipe() {
        return NativeFilePipe;
    },
    get descriptor() {
        return NativeFileDescriptor;
    },
    get watch() {
        return NativeFileWatch;
    },
};
