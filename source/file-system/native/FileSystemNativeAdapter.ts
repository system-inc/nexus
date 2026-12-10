/*
 * The machine's own file system, through node:fs: the one every file capability answers from outside every run of
 * runWithFileSystem (see FileSystem.ts), and the one the test's seal wraps for each case.
 */

// Dependencies - Nexus
import type { FileSystemAdapterInterface } from '@nexus/source/file-system/FileSystem';
import { NativeDirectory } from '@nexus/source/file-system/native/NativeDirectory';
import { NativeFile } from '@nexus/source/file-system/native/NativeFile';
import { NativeFileDescriptor } from '@nexus/source/file-system/native/NativeFileDescriptor';
import { NativeFilePipe } from '@nexus/source/file-system/native/NativeFilePipe';
import { NativeFileStream } from '@nexus/source/file-system/native/NativeFileStream';
import { NativeFileWatch } from '@nexus/source/file-system/native/NativeFileWatch';

/*
 * Each owner is read when it is asked for, never as this module loads: the native owners reach the capabilities, as
 * NativeDirectory reads the temporary directory through Machine and File, and the capabilities reach this module, so
 * whichever of them loads first would find the others not yet made.
 */
export const FileSystemNativeAdapter: FileSystemAdapterInterface = {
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
