/*
 * Holds nexus to its list of files that reach node:fs directly (tests/DirectFileSystemUsers.json), the honest record
 * of what the test's seal can't see: it sees only calls through this module. The test reads nexus's own source with the
 * TypeScript compiler and fails when a file not on the list imports node:fs or node:fs/promises, and when a listed
 * file no longer does, so the list only ever shrinks and never goes stale. It covers nexus only; Structure and ahra
 * come later, with a cohere rule.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { modulesLoadedAtRuntime } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { decodeJsonOrThrow } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';
import { isObjectRecord, isString } from '@nexus/source/validation/Guard';

// The names a module can import Node's file system by.
const fileSystemModules = new Set(['fs', 'node:fs', 'fs/promises', 'node:fs/promises']);

// Nexus's root, which the list's paths are relative to: the directory above source/.
const nexusRoot = Path.absolute('../..', import.meta.dirname);

// Whether source reaches node:fs or node:fs/promises at run time (see ModulesLoadedAtRuntime.ts for what counts).
function reachesFileSystem(fileName: string, source: string): boolean {
    return modulesLoadedAtRuntime(fileName, source).some(function(specifier) {
        return fileSystemModules.has(specifier);
    });
}

// Every TypeScript file under nexus's source/ that reaches node:fs, relative to nexus's root.
function directFileSystemUsers(): string[] {
    const source = Path.join(nexusRoot, 'source');
    const listing = Directory.list(source, { recursive: true });
    Assert.succeeded(listing, "nexus's source is beside this test");
    const users: string[] = [];
    for(const entry of listing.entries) {
        if(entry.type !== 'File' || !/\.(?:ts|tsx|mts|cts)$/u.test(entry.name)) {
            continue;
        }
        const path = Path.join(source, entry.name);
        const text = File.readText(path);
        Assert.succeeded(text, 'a file the listing named is there to read');
        if(reachesFileSystem(path, text.text)) {
            users.push(Path.join('source', entry.name));
        }
    }
    return users;
}

// Whether a value is the list's shape: an object from each path to the line of text saying why.
function isReasonsByPath(value: unknown): value is Record<string, string> {
    return (
        isObjectRecord(value) &&
        Object.values(value).every(function(reason) {
            return isString(reason) && reason.trim() !== '';
        })
    );
}

// The list, each file with the one line saying why it reaches node:fs directly.
function allowedUsers(text: string): ReadonlyMap<string, string> {
    return new Map(Object.entries(decodeJsonOrThrow(text, 'tests/DirectFileSystemUsers.json', isReasonsByPath)));
}

interface DetectionRowInterface {
    readonly name: string;
    readonly source: string;
    readonly reaches: boolean;
}

Test.group('DirectFileSystemUsers', function() {
    Test.table(
        'finds every way a file reaches node:fs, and nothing else',
        [
            { name: 'namespace import', source: "import * as NodeFileSystem from 'node:fs';", reaches: true },
            { name: 'named import', source: "import { readFileSync } from 'fs';", reaches: true },
            { name: 'default import', source: "import fs from 'node:fs';", reaches: true },
            { name: 'promises import', source: "import * as F from 'node:fs/promises';", reaches: true },
            { name: 'side effect import', source: "import 'node:fs';", reaches: true },
            {
                name: 'mixed type and value import',
                source: "import { type Stats, statSync } from 'node:fs';",
                reaches: true,
            },
            { name: 'export from', source: "export { readFileSync } from 'node:fs';", reaches: true },
            { name: 'import equals require', source: "import fs = require('fs');", reaches: true },
            { name: 'dynamic import', source: "const fs = await import('node:fs');", reaches: true },
            { name: 'require', source: "const fs = require('fs/promises');", reaches: true },
            { name: 'getBuiltinModule', source: "const fs = process.getBuiltinModule('node:fs');", reaches: true },
            { name: 'type import', source: "import type { Stats } from 'node:fs';", reaches: false },
            { name: 'every name a type', source: "import { type Stats } from 'node:fs';", reaches: false },
            { name: 'type export', source: "export type { Stats } from 'node:fs';", reaches: false },
            { name: 'another module', source: "import * as NodePath from 'node:path';", reaches: false },
            { name: 'the name in text', source: "const text = 'node:fs';", reaches: false },
        ] satisfies readonly DetectionRowInterface[],
        function(testContext, row) {
            Assert.equal(reachesFileSystem('Sample.ts', row.source), row.reaches);
        },
    );

    Test.case('lists every nexus file that reaches node:fs directly', function(testContext) {
        const allowed = allowedUsers(testContext.readTestFile('DirectFileSystemUsers.json'));
        const unlisted = directFileSystemUsers().filter(function(path) {
            return !allowed.has(path);
        });

        Assert.empty(
            unlisted,
            'a file reaches the file system through nexus/source/file-system, which the seal sees; one that must use ' +
                'node:fs directly is added to tests/DirectFileSystemUsers.json with the reason',
        );
    });

    Test.case('lists only files that still reach node:fs directly', function(testContext) {
        const users = new Set(directFileSystemUsers());
        const stale = [...allowedUsers(testContext.readTestFile('DirectFileSystemUsers.json')).keys()].filter(
            function(path) {
                return !users.has(path);
            },
        );

        Assert.empty(stale, 'a file that no longer reaches node:fs directly comes off the list, so it only shrinks');
    });
});
