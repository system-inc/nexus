// A test file's own directory under the system's temporary directory, holding every directory its tests make and
// removed whole when the file ends, and a way to lay files in one.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';

export class Scratch {
    readonly root: string;

    constructor(prefix: string) {
        this.root = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), prefix));
    }

    // A fresh, empty directory of its own.
    directory(): string {
        return NodeFileSystem.mkdtempSync(NodePath.join(this.root, 'case-'));
    }

    remove(): void {
        NodeFileSystem.rmSync(this.root, { recursive: true, force: true });
    }
}

// Writes each file, by its path relative to directory with forward slashes, making the directories it needs.
export function layFiles(directory: string, files: Readonly<Record<string, string>>): void {
    for(const [path, content] of Object.entries(files)) {
        const full = NodePath.join(directory, ...path.split('/'));
        NodeFileSystem.mkdirSync(NodePath.dirname(full), { recursive: true });
        NodeFileSystem.writeFileSync(full, content);
    }
}
