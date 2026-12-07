// A test file's own directory under the system's temporary directory, holding every directory its tests make and
// removed whole when the file ends, and a way to lay files in one.

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';

export class Scratch {
    readonly root: string;

    constructor(prefix: string) {
        this.root = requireSuccessOutcome(
            Directory.createTemporary(NodePath.join(NodeOperatingSystem.tmpdir(), prefix)),
        ).path;
    }

    // A fresh, empty directory of its own.
    directory(): string {
        return requireSuccessOutcome(Directory.createTemporary(NodePath.join(this.root, 'case-'))).path;
    }

    remove(): void {
        requireSuccessOutcome(Directory.remove(this.root));
    }
}

// Writes each file, by its path relative to directory with forward slashes, making the directories it needs.
export function layFiles(directory: string, files: Readonly<Record<string, string>>): void {
    for(const [path, content] of Object.entries(files)) {
        requireSuccessOutcome(
            File.write(NodePath.join(directory, ...path.split('/')), content, { createDirectories: true }),
        );
    }
}
