// Filesystem case setup and assertions shared by path, stream and descriptor tests.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File, type FileIdentityInterface } from '@nexus/source/file-system/File';

// Writes text at path, asserting the write succeeded, for a case's setup.
export function writeText(path: string, text: string): void {
    Assert.succeeded(File.write(path, text), `the fixture can write ${path}`);
}

// The text at path, asserting the read succeeded.
export function textAt(path: string): string {
    const read = File.readText(path);
    Assert.succeeded(read, `the fixture can read the text at ${path}`);
    return read.text;
}

// A system error as Node throws one, carrying its code.
export function systemError(code: string): Error {
    return Object.assign(new Error(`${code}: stood in by the test`), { code });
}

// The identity of the file at path, asserting it was read.
export function succeededIdentity(path: string): FileIdentityInterface {
    const read = File.identity(path);
    Assert.succeeded(read, `the fixture can identify ${path}`);
    return read.identity;
}
