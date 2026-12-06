// A directory no one may read, for a test that holds a reader to refusing a history it can't read whole, rather than
// reading it as one that holds nothing.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import type { TestCaseOptionsInterface, TestContext } from '@nexus/source/testing/Test';

// The options of a case that needs a directory no one may read: skipped when the process runs as root, which reads
// every directory whatever its permissions.
export const UnreadableCaseOptions: TestCaseOptionsInterface =
    process.getuid?.() === 0 ? { skip: 'root reads a directory with no permissions, so none is unreadable here' } : {};

// Takes every permission from directory for the rest of the case, and gives them back as the case ends, before
// anything the case made is removed. A directory that still lists with none fails the case, so a case that would show
// nothing never passes.
export function makeUnreadable(testContext: TestContext, directory: string): void {
    Assert.succeeded(File.setPermissions(directory, 0));
    testContext.afterTest(function() {
        Assert.succeeded(File.setPermissions(directory, 0o755));
    });
    Assert.true(
        Directory.list(directory).outcome === 'Failure',
        'a directory with no permissions still lists here, so it shows nothing unreadable',
    );
}
