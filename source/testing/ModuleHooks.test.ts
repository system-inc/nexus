// Holds stubAssetImports to the module an asset import loads as, and standInBuiltinExport to the export every importer
// of a built-in sees while the test runs, and the real one after.

// Dependencies - Node
import * as NodeModule from 'node:module';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';
import * as NodeUrl from 'node:url';

// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { standInBuiltinExport, stubAssetImports } from '@nexus/source/testing/ModuleHooks';
import { Test, TestContext } from '@nexus/source/testing/Test';

// A test context of this file's own, not the case's, so a case can end it and see what it puts back.
function separateTestContext(): TestContext {
    return new TestContext(0, false, undefined, noOperation);
}

// What node:os's hostname is to an importer that requires it, as a CommonJS module does.
function requiredHostname(): unknown {
    const required: unknown = NodeModule.createRequire(import.meta.url)('node:os');
    return typeof required === 'object' && required !== null ? Reflect.get(required, 'hostname') : undefined;
}

Test.group('stubAssetImports', function() {
    Test.case(
        'loads an image, a style sheet and a font as a module whose default draws nothing',
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            for(const name of ['logo.svg', 'photo.PNG', 'page.css', 'type.woff2']) {
                requireSuccessOutcome(File.write(NodePath.join(directory, name), 'not JavaScript'));
            }
            const importer = NodePath.join(directory, 'importer.mjs');
            requireSuccessOutcome(
                File.write(
                    importer,
                    [
                        "import logo from './logo.svg';",
                        "import photo from './photo.PNG?width=200';",
                        "import './page.css';",
                        "import type from './type.woff2';",
                        'export const drawn = [logo(), photo(), type()];',
                        'export const kinds = [typeof logo, typeof photo, typeof type];',
                    ].join('\n'),
                ),
            );
            stubAssetImports();
            // Called twice, as two test files sharing a process would, it still registers one hook.
            stubAssetImports();
            const loaded: unknown = await import(NodeUrl.pathToFileURL(importer).href);
            Assert.has<unknown>(loaded, {
                drawn: [null, null, null],
                kinds: ['function', 'function', 'function'],
            });
        },
    );
});

Test.group('standInBuiltinExport', function() {
    Test.case(
        "stands in a built-in's export for every importer, and puts the real one back when the test ends",
        async function() {
            const realHostname = NodeOperatingSystem.hostname;
            const testContext = separateTestContext();
            standInBuiltinExport(testContext, NodeOperatingSystem, 'hostname', function() {
                return 'stood-in';
            });
            Assert.equal(NodeOperatingSystem.hostname(), 'stood-in');
            Assert.notEqual(requiredHostname(), realHostname);
            await testContext.undoAll();
            Assert.same(NodeOperatingSystem.hostname, realHostname);
            Assert.same(requiredHostname(), realHostname);
        },
    );

    Test.case('stands in through the case it is given', function(testContext) {
        standInBuiltinExport(testContext, NodeOperatingSystem, 'hostname', function() {
            return "the case's own";
        });
        Assert.equal(NodeOperatingSystem.hostname(), "the case's own");
    });

    Test.case('refuses a second stand-in for an export already stood in, as a bug', async function() {
        const testContext = separateTestContext();
        standInBuiltinExport(testContext, NodeOperatingSystem, 'hostname', function() {
            return 'first';
        });
        Assert.throws(
            function() {
                standInBuiltinExport(separateTestContext(), NodeOperatingSystem, 'hostname', function() {
                    return 'second';
                });
            },
            { name: 'BugError', message: /hostname is already stood in/ },
        );
        Assert.equal(NodeOperatingSystem.hostname(), 'first');
        await testContext.undoAll();
        // Once put back, it may be stood in again.
        const again = separateTestContext();
        standInBuiltinExport(again, NodeOperatingSystem, 'hostname', function() {
            return 'again';
        });
        Assert.equal(NodeOperatingSystem.hostname(), 'again');
        await again.undoAll();
    });

    Test.case("refuses a module that isn't built in, whose namespace no stand-in reaches", async function() {
        const notBuiltIn = await import('@nexus/source/coordination/Function');
        Assert.throws(
            function() {
                standInBuiltinExport(separateTestContext(), notBuiltIn, 'noOperation', function(): never {
                    throw new Error('stood in: never called');
                });
            },
            { name: 'TypeError', message: /is no built-in module's namespace/ },
        );
        Assert.same(notBuiltIn.noOperation, noOperation);
    });
});
