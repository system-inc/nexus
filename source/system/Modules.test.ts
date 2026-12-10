/*
 * Holds Modules to what Node's module system does with packages and files the case writes into its own temporary
 * directory: where a specifier leads, what loading it gives, and what a load hook is shown and decides. Every module a
 * case loads is a file of its own directory, so Node's module cache, one per process, never answers one case with
 * another's.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    currentModules,
    Modules,
    type ModulesAdapterInterface,
    type ModulesLoadingInterface,
    runWithModules,
} from '@nexus/source/system/Modules';
import { ModulesNativeAdapter } from '@nexus/source/system/modules/ModulesNativeAdapter';
import { Test, type TestContext } from '@nexus/source/testing/Test';

// The case's directory as Node resolves into it, every link followed, as /private/var on macOS.
function realDirectory(testContext: TestContext): string {
    return requireSuccessOutcome(File.realPath(testContext.temporaryDirectory())).realPath;
}

// Writes each file under directory, by its path relative to it, making the directories between.
function writeFiles(directory: string, files: Readonly<Record<string, string>>): void {
    for(const [relativePath, text] of Object.entries(files)) {
        requireSuccessOutcome(File.write(Path.join(directory, relativePath), text, { createDirectories: true }));
    }
}

// A package named fixture-package beside the importing file, whose entry exports its name and whose exports field
// offers only that entry.
function writeFixturePackage(directory: string): void {
    writeFiles(directory, {
        'node_modules/fixture-package/package.json': JSON.stringify({
            name: 'fixture-package',
            exports: { '.': './Entry.cjs' },
        }),
        'node_modules/fixture-package/Entry.cjs': "module.exports = { name: 'fixture-package' };",
        'node_modules/fixture-package/Hidden.cjs': 'module.exports = {};',
    });
}

Test.group('Modules', function() {
    Test.group('resolve', function() {
        Test.case("finds a package's entry from the file that imports it", function(testContext) {
            const directory = realDirectory(testContext);
            writeFixturePackage(directory);

            Assert.equal(Modules.resolve('fixture-package', Path.join(directory, 'Importer.ts')), {
                outcome: 'Success',
                path: Path.join(directory, 'node_modules', 'fixture-package', 'Entry.cjs'),
            });
        });

        Test.case("finds a relative specifier from the importing file's directory", function(testContext) {
            const directory = realDirectory(testContext);
            writeFiles(directory, { 'library/Helper.cjs': 'module.exports = 1;' });

            Assert.equal(Modules.resolve('./library/Helper.cjs', Path.join(directory, 'Importer.ts')), {
                outcome: 'Success',
                path: Path.join(directory, 'library', 'Helper.cjs'),
            });
        });

        Test.case('fails NotFound for a package nothing above the importing file holds', function(testContext) {
            const importer = Path.join(realDirectory(testContext), 'Importer.ts');

            Assert.equal(Modules.resolve('fixture-package-nowhere', importer), {
                outcome: 'Failure',
                failure: 'NotFound',
                message: `cannot find fixture-package-nowhere from ${importer}`,
                code: 'MODULE_NOT_FOUND',
            });
        });

        Test.case(
            'fails NotExported for a path the package is there for but exports nothing at',
            function(testContext) {
                const directory = realDirectory(testContext);
                writeFixturePackage(directory);
                const importer = Path.join(directory, 'Importer.ts');

                Assert.equal(Modules.resolve('fixture-package/Hidden.cjs', importer), {
                    outcome: 'Failure',
                    failure: 'NotExported',
                    message: `cannot find fixture-package/Hidden.cjs from ${importer}: its package exports no entry for that path`,
                    code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
                });
            },
        );

        Test.case('fails Builtin for a module built into Node, which has no file', function(testContext) {
            const importer = Path.join(realDirectory(testContext), 'Importer.ts');

            Assert.equal(Modules.resolve('node:fs', importer), {
                outcome: 'Failure',
                failure: 'Builtin',
                message: `cannot find node:fs from ${importer}: it is built into Node and has no file`,
                code: undefined,
            });
        });

        Test.case('refuses a relative file to read the specifier from', function() {
            Assert.throws(
                function() {
                    return Modules.resolve('fixture-package', 'relative/Importer.ts');
                },
                { name: 'RangeError', message: /absolute file path, and was given 'relative\/Importer\.ts'/ },
            );
        });
    });

    Test.group('load', function() {
        Test.case('answers what the module exports and the file it came from', function(testContext) {
            const directory = realDirectory(testContext);
            writeFixturePackage(directory);

            Assert.equal(Modules.load('fixture-package', Path.join(directory, 'Importer.ts')), {
                outcome: 'Success',
                module: { name: 'fixture-package' },
                path: Path.join(directory, 'node_modules', 'fixture-package', 'Entry.cjs'),
            });
        });

        Test.case(
            'answers the same exports to a second load, as Node keeps a module once loaded',
            function(testContext) {
                const directory = realDirectory(testContext);
                writeFixturePackage(directory);
                const importer = Path.join(directory, 'Importer.ts');

                const first = requireSuccessOutcome(Modules.load('fixture-package', importer));
                const second = requireSuccessOutcome(Modules.load('fixture-package', importer));
                Assert.same(second.module, first.module);
            },
        );

        Test.case('fails NotFound for a package that is not there', function(testContext) {
            const importer = Path.join(realDirectory(testContext), 'Importer.ts');

            Assert.failed(Modules.load('fixture-package-nowhere', importer), {
                message: `cannot find fixture-package-nowhere from ${importer}`,
            });
        });

        Test.case(
            'fails LoadFailed, not NotFound, for a package that is there and imports a file that is not',
            function(testContext) {
                const directory = realDirectory(testContext);
                writeFiles(directory, {
                    'node_modules/broken-package/package.json': JSON.stringify({ main: 'Entry.cjs' }),
                    'node_modules/broken-package/Entry.cjs': "module.exports = require('./Missing.cjs');",
                });
                const loaded = Modules.load('broken-package', Path.join(directory, 'Importer.ts'));

                Assert.failed(loaded, { message: /broken-package\/Entry\.cjs threw as it loaded: Cannot find module/ });
                Assert.has(loaded, { failure: 'LoadFailed', code: 'MODULE_NOT_FOUND' });
            },
        );

        Test.case('fails LoadFailed for a module whose own code throws as it loads', function(testContext) {
            const directory = realDirectory(testContext);
            writeFiles(directory, { 'Throws.cjs': "throw new Error('refused to load');" });
            const loaded = Modules.load('./Throws.cjs', Path.join(directory, 'Importer.ts'));

            Assert.failed(loaded, { message: /Throws\.cjs threw as it loaded: refused to load$/ });
            Assert.has(loaded, { failure: 'LoadFailed', code: undefined });
        });
    });

    Test.group('isBuiltin', function() {
        Test.case('answers a built-in in either spelling Node reads it in, and nothing else', function() {
            Assert.equal(
                ['fs', 'node:fs', 'fs/promises', 'node:test', 'test', 'node:nothing', 'fixture-package'].map(
                    Modules.isBuiltin,
                ),
                [true, true, true, true, false, false, false],
            );
        });
    });

    Test.group('hookLoading', function() {
        Test.case(
            'loads the source a hook replaces a module with, and shows it the file its URL names, decoded',
            async function(testContext) {
                const directory = Path.join(realDirectory(testContext), 'with space');
                writeFiles(directory, { 'Replaced.mjs': "export const value = 'real';" });
                const replaced = Path.join(directory, 'Replaced.mjs');
                const shown: ModulesLoadingInterface[] = [];
                const hooked = Modules.hookLoading(function(module) {
                    if(module.path !== replaced) {
                        return { decision: 'Load' };
                    }
                    shown.push(module);
                    return { decision: 'Replace', format: 'Module', source: "export const value = 'replaced';" };
                });
                testContext.afterTest(function() {
                    hooked.remove();
                });

                Assert.has<unknown>(await import(`${Path.toFileUrl(replaced)}?query`), { value: 'replaced' });
                Assert.equal(shown, [{ url: `${Path.toFileUrl(replaced)}?query`, path: replaced }]);
            },
        );

        Test.case('fails the import of a module a hook refuses, with its message', async function(testContext) {
            const directory = realDirectory(testContext);
            writeFiles(directory, { 'Refused.mjs': 'export const value = 1;' });
            const refused = Path.join(directory, 'Refused.mjs');
            const hooked = Modules.hookLoading(function(module) {
                return module.path === refused
                    ? { decision: 'Refuse', message: `refused ${module.path}` }
                    : { decision: 'Load' };
            });
            testContext.afterTest(function() {
                hooked.remove();
            });

            await Assert.rejects(import(Path.toFileUrl(refused)), { message: `refused ${refused}` });
        });

        Test.case('shows a module that is no file with no path', async function(testContext) {
            const shown: ModulesLoadingInterface[] = [];
            const hooked = Modules.hookLoading(function(module) {
                if(module.url.startsWith('data:')) {
                    shown.push(module);
                }
                return { decision: 'Load' };
            });
            testContext.afterTest(function() {
                hooked.remove();
            });
            const url = 'data:text/javascript,export default "shown"';

            Assert.has<unknown>(await import(url), { default: 'shown' });
            Assert.equal(shown, [{ url, path: undefined }]);
        });

        Test.case('shows a removed hook nothing loaded after it is removed', async function(testContext) {
            const directory = realDirectory(testContext);
            writeFiles(directory, { 'Before.mjs': 'export const value = 1;', 'After.mjs': 'export const value = 2;' });
            const shown: string[] = [];
            const hooked = Modules.hookLoading(function(module) {
                if(module.path?.startsWith(directory) === true) {
                    shown.push(Path.name(module.path));
                }
                return { decision: 'Load' };
            });
            testContext.afterTest(function() {
                hooked.remove();
            });

            await import(Path.toFileUrl(Path.join(directory, 'Before.mjs')));
            hooked.remove();
            await import(Path.toFileUrl(Path.join(directory, 'After.mjs')));
            Assert.equal(shown, ['Before.mjs']);
        });
    });

    Test.group('runWithModules', function() {
        Test.case(
            'hands the work, and everything it awaits, the module system given, and the native one after',
            async function() {
                const modules: ModulesAdapterInterface = {
                    ...ModulesNativeAdapter,
                    resolve: function(specifier) {
                        return { outcome: 'Success', path: `/stand-in/${specifier}.js` };
                    },
                };

                const resolved = await runWithModules(modules, async function() {
                    await Promise.resolve();
                    return Modules.resolve('fixture-package', '/project/Importer.ts');
                });

                Assert.equal(resolved, { outcome: 'Success', path: '/stand-in/fixture-package.js' });
                Assert.equal(currentModules(), ModulesNativeAdapter);
                Assert.has(Modules.resolve('fixture-package', '/project/Importer.ts'), { failure: 'NotFound' });
            },
        );
    });
});
