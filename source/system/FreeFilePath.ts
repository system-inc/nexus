/*
 * Creating a file under the next free numbered name, as one step.
 *
 * Saving to `0.png`, `1.png`, ... is usually written as two steps: a loop that probes for a name
 * nobody has taken, then a write to that name. Between the two, another save (in this process or
 * another) can probe the same name, find it free too, and the second write silently replaces the
 * first. The gap is small and real: parallel downloads into one directory hit it every time.
 *
 * These claim the name in the step that creates the file. A write opens with the `wx` flag and a
 * copy passes `COPYFILE_EXCL`, so the filesystem itself refuses a name that already exists, with
 * `EEXIST`, and the loop moves to the next index. Two saves can never both own one name, because
 * the only thing that says a name is theirs is the creation succeeding.
 *
 * `pathForIndex` names the candidate for an index, and `firstIndex` is where the scan starts, so a
 * caller keeps its own naming (`${index}.mp4`, `${slug}-${padded}.png`). Any other failure is the
 * caller's: the async forms throw the system's error unchanged, and the sync forms, which write and
 * copy through File, throw it as an OutcomeFailureError.
 */

// Dependencies - Node
import * as NodeFileSystemPromises from 'node:fs/promises';

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';

/**
 * Writes `data` to the first free path at or after `firstIndex`, and answers the path it took.
 *
 * @example
 * const outputPath = await writeFileAtFreePath((index) => NodePath.join(directory, `${index}.mp4`), 0, bytes);
 */
export async function writeFileAtFreePath(
    pathForIndex: (index: number) => string,
    firstIndex: number,
    data: Uint8Array | string,
): Promise<string> {
    for(let index = firstIndex; ; index++) {
        const candidatePath = pathForIndex(index);
        try {
            await NodeFileSystemPromises.writeFile(candidatePath, data, { flag: 'wx' });
            return candidatePath;
        }
        catch(error) {
            if(!isErrorNumberException(error) || error.code !== 'EEXIST') throw error;
        }
    }
}

// The synchronous form of `writeFileAtFreePath`.
export function writeFileAtFreePathSync(
    pathForIndex: (index: number) => string,
    firstIndex: number,
    data: Uint8Array | string,
): string {
    for(let index = firstIndex; ; index++) {
        const candidatePath = pathForIndex(index);
        const written = File.write(candidatePath, data, { onlyIfMissing: true });
        if(written.outcome === 'Failure' && written.failure === 'AlreadyExists') {
            continue;
        }
        requireSuccessOutcome(written);
        return candidatePath;
    }
}

// Copies `sourcePath` to the first free path at or after `firstIndex`, and answers the path it took.
export async function copyFileToFreePath(
    pathForIndex: (index: number) => string,
    firstIndex: number,
    sourcePath: string,
): Promise<string> {
    for(let index = firstIndex; ; index++) {
        const candidatePath = pathForIndex(index);
        try {
            await NodeFileSystemPromises.copyFile(
                sourcePath,
                candidatePath,
                NodeFileSystemPromises.constants.COPYFILE_EXCL,
            );
            return candidatePath;
        }
        catch(error) {
            if(!isErrorNumberException(error) || error.code !== 'EEXIST') throw error;
        }
    }
}

// The synchronous form of `copyFileToFreePath`.
export function copyFileToFreePathSync(
    pathForIndex: (index: number) => string,
    firstIndex: number,
    sourcePath: string,
): string {
    for(let index = firstIndex; ; index++) {
        const candidatePath = pathForIndex(index);
        const copied = File.copy(sourcePath, candidatePath, { onlyIfMissing: true });
        if(copied.outcome === 'Failure' && copied.failure === 'AlreadyExists') {
            continue;
        }
        requireSuccessOutcome(copied);
        return candidatePath;
    }
}
