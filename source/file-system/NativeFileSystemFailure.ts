/*
 * A file system failure in this machine's own words, as its system says them. It reads the system's error table, so it
 * lives apart from FileSystemResult.ts, which states failures in Adamic's words and loads wherever the code runs.
 */

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { fileSystemFailureCause, type FileSystemFailureInterface } from '@nexus/source/file-system/FileSystemResult';

// The number the system gives each error code it names, as `ENOENT` is 2.
const systemErrorNumbers: ReadonlyMap<string, number> = new Map(Object.entries(NodeOperatingSystem.constants.errno));

/*
 * What the system itself says for a failure's code, as Node writes it in an error's message: "no such file or directory"
 * for `ENOENT`, where the failure's own message says "no such file". A message that quotes the system's words, as git's
 * do, reads them here. A failure with no system code, as the seal's refusal, says its own words.
 */
export function fileSystemFailureSystemWords(failure: FileSystemFailureInterface): string {
    const number = failure.code === undefined ? undefined : systemErrorNumbers.get(failure.code);
    if(number === undefined) {
        return fileSystemFailureCause(failure);
    }
    // Node takes the negative number libuv uses, where the system's own is positive.
    return NodeUtil.getSystemErrorMessage(-number);
}
