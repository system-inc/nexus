/*
 * Holds nexus's module paths to naming each thing once. A caller imports `@nexus/source/system/Machine`, as Adamic will
 * import `adamic:system/Machine`: a module sits in its domain's folder, and a folder below a domain named after a
 * module, as system/machine/ is after Machine.ts, holds only what that module is made of, the files callers don't
 * import, as NativeMachine.ts. So no folder below a domain holds a production module of its own name, the stutter in
 * `serialization/json/Json` or `system/machine/Machine`: that module belongs one folder up.
 *
 * A domain, the first folder under source/, may hold a module of its own name, as environment/Environment.ts, since
 * the domain is the first word of every path in it. tests/ModulePaths.json names each folder that still stutters
 * with why, and a listed folder that no longer does fails too, so the list only ever shrinks.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { Path } from '@nexus/source/file-system/Path';
import { reasonsByPath } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which the list's paths are relative to.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// A folder's name as a module's would read it, its words run together without case: standard-streams is standardstreams.
function namePlain(name: string): string {
    return name.replaceAll('-', '').toLowerCase();
}

// Every module below a domain that sits in a folder of its own name, as 'source/serialization/json/Json.ts'.
function stutteringModules(): string[] {
    const listing = Directory.list(Path.join(nexusRoot, 'source'), { recursive: true });
    Assert.succeeded(listing, "nexus's source/ is beside this test");
    const stuttering: string[] = [];
    for(const entry of listing.entries) {
        const parts = entry.name.split(Path.separator);
        const fileName = parts.at(-1) ?? '';
        const isModule = /^[A-Z][A-Za-z0-9]*\.tsx?$/u.test(fileName) && !/\.test\.tsx?$/u.test(fileName);
        // parts is domain, folders below it, then the file: only a folder below the domain is judged.
        if(entry.type !== 'File' || !isModule || parts.includes('tests') || parts.length < 3) {
            continue;
        }
        const folder = parts.at(-2) ?? '';
        if(namePlain(folder) === namePlain(fileName.replace(/\.tsx?$/u, ''))) {
            stuttering.push(`source/${parts.join('/')}`);
        }
    }
    return stuttering.sort();
}

Test.group('ModulePaths', function() {
    Test.case('no module below a domain sits in a folder of its own name, but the listed ones', function(testContext) {
        const allowed = reasonsByPath(testContext.readTestFile('ModulePaths.json'), 'tests/ModulePaths.json');
        const unlisted = stutteringModules().filter(function(path) {
            return !allowed.has(path);
        });

        Assert.empty(
            unlisted,
            'a module in a folder of its own name says its name twice in every import: it moves up beside its ' +
                "domain's other modules, and the folder keeps only what it is made of, or the module goes on " +
                'tests/ModulePaths.json with why',
        );
    });

    Test.case('lists only folders that still say their module twice', function(testContext) {
        const allowed = reasonsByPath(testContext.readTestFile('ModulePaths.json'), 'tests/ModulePaths.json');
        const stuttering = new Set(stutteringModules());
        const stale = [...allowed.keys()].filter(function(path) {
            return !stuttering.has(path);
        });

        Assert.empty(stale, 'a module that moved up comes off the list, so it only shrinks');
    });
});
