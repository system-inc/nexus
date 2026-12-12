/*
 * Holds nexus's pure folders to reaching no capability. Nexus splits its code in two: pure computation, the same
 * answer for the same input on every run, and capability modules, which reach outside the program (Capability.ts): the
 * clock, randomness, the file system, the network. Adamic will infer which functions reach which capabilities; until it
 * does, this test approximates that per module. Every production module in a pure folder, and each pure file named in a
 * folder that also holds capability modules, is walked through the modules it loads at run time, transitively within
 * nexus, and the test fails naming the module and the way it reaches a capability, unless tests/PureFolders.json names
 * it with why. A listed module that no longer reaches a capability fails too, so the list only ever shrinks.
 *
 * A capability module is one that calls defineCapability, an adapter (named for its kind, as ClockNativeAdapter.ts) or
 * a native implementation (named Native, as NativeFile.ts), which touches the machine behind a capability, or a module
 * of source/environment/. The host's AsyncLocalStorage is named Native too and is no capability module, since it holds
 * values through a program's awaits and reaches nothing outside it, and the seeded random is an adapter that only
 * computes. A capability that only picks an engine, answering the same bytes for the same input in every world, as Hash
 * does, is one pure code may reach: it and its adapters are neither capability modules nor walked past, and an entry
 * on that list that no longer calls defineCapability, or that no pure module reaches, fails, so that list only shrinks
 * too. A reach no import shows, as a read of performance.now or Date.now, is not seen. The call is found by its
 * name in the syntax, never by its arguments, so the test holds however defineCapability comes to be called. What
 * counts as loaded is what ModulesLoadedAtRuntime.ts reads: a type-only import vanishes when the code runs, so it
 * reaches nothing.
 */

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path, PortablePath } from '@nexus/source/file-system/Path';
import { modulesLoadedAtRuntime, reasonsByPath } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Test } from '@nexus/source/testing/Test';
import { camelCaseToKebabCase, lowercaseFirstCharacter } from '@nexus/source/text/String';

// Nexus's root, the directory above source/, which every path here is relative to, written with '/'.
const nexusRoot = Path.besideModule(import.meta, '..');

// The folders whose every production module is pure computation.
const pureFolders = [
    'source/encoding',
    'source/text',
    'source/collections',
    'source/numbers',
    'source/serialization',
    'source/markup',
    'source/validation',
    'source/types',
];

/*
 * The pure modules in folders that also hold capability modules: the file system's path arithmetic, the seeded random,
 * and the files of time that reach no capability. The rest of time reads the clock in effect, for "3 hours ago" or a
 * default of now, or loads a module that does.
 */
const pureFiles = [
    'source/file-system/Path.ts',
    'source/file-system/path/PathGlob.ts',
    'source/security/random/RandomSeededAdapter.ts',
    'source/time/Cron.ts',
    'source/time/ParseTime.ts',
    'source/time/QueryDate.ts',
    'source/time/TimeFormatType.ts',
    'source/time/TimeInterval.ts',
];

/*
 * The native modules and adapters that are no capability module: the host's AsyncLocalStorage, which
 * AsynchronousContext.ts holds a value in through a program's awaits, reaches nothing outside the program, and every
 * capability chooses its implementation through it, so Assert and everything else that records on the running work
 * loads it. The host's console formatting, which renders values into a string as console.log would and reaches nothing
 * outside the program either. And the seeded random, whose every draw is computed from its seed.
 */
const modulesNamedNativeOrAdapterThatAreNoCapability = [
    'source/coordination/asynchronous-context/NativeAsynchronousLocalStorage.ts',
    'source/text/console-format/NativeConsoleFormat.ts',
    'source/security/random/RandomSeededAdapter.ts',
];

/*
 * The capabilities that only pick an engine, which pure code may reach: each answers the same bytes for the same input
 * in every world, and its adapters differ only in which world's engine computes them, so reaching one reaches nothing
 * outside the program. Hash is one: node:crypto in Node and Web Crypto in a Worker or a page make the same hash of the
 * same bytes, and the environment picks which. Each counts with its adapters, the modules named for it and ending in
 * Adapter in the folder beside it named for it, as hash/HashNativeAdapter.ts beside Hash.ts.
 */
const engineOnlyCapabilities = ['source/encoding/hashing/Hash.ts'];

// The prefix every import within nexus is written with, standing for nexus's root.
const nexusImportPrefix = '@nexus/';

// Whether a path, relative to nexus's root, is a production module: TypeScript, and neither a test nor in a tests/ folder.
function isProductionModule(path: string): boolean {
    const isTypeScript = /\.(?:ts|tsx|mts|cts)$/u.test(path) && !path.endsWith('.d.ts');
    const isTest = /\.test\.(?:ts|tsx|mts|cts)$/u.test(path) || path.split('/').includes('tests');
    return isTypeScript && !isTest;
}

// Whether source calls defineCapability, by its own name or through a namespace, which only a capability module does.
// Its declaration, a mention in text or a comment, and an import of its types are not calls.
function callsDefineCapability(fileName: string, source: string): boolean {
    const sourceFile = TypeScript.createSourceFile(fileName, source, TypeScript.ScriptTarget.Latest, true);
    const visit = function(node: TypeScript.Node): boolean {
        if(TypeScript.isCallExpression(node)) {
            const callee = node.expression;
            if(
                (TypeScript.isIdentifier(callee) && callee.text === 'defineCapability') ||
                (TypeScript.isPropertyAccessExpression(callee) && callee.name.text === 'defineCapability')
            ) {
                return true;
            }
        }
        return TypeScript.forEachChild(node, visit) ?? false;
    };
    return visit(sourceFile);
}

// Whether a module is a capability module by where it is: an adapter or a native implementation, which its name says,
// other than the few that reach nothing outside the program, or a module of the environment, every one of which
// reaches outside it.
function isCapabilityModuleByPath(path: string): boolean {
    const name = PortablePath.name(path);
    const isNamedNativeOrAdapter = name.startsWith('Native') || /Adapter\.(?:ts|tsx|mts|cts)$/u.test(name);
    const reachesOutside = isNamedNativeOrAdapter && !modulesNamedNativeOrAdapterThatAreNoCapability.includes(path);
    return reachesOutside || path.startsWith('source/environment/');
}

// Each module's text as it was first read, or undefined for a path with no file, so a walk reads each file once.
const moduleTexts = new Map<string, string | undefined>();

function moduleText(path: string): string | undefined {
    if(!moduleTexts.has(path)) {
        const read = File.readText(Path.join(nexusRoot, path));
        moduleTexts.set(path, read.outcome === 'Success' ? read.text : undefined);
    }
    return moduleTexts.get(path);
}

/*
 * The module within nexus a specifier loads, relative to nexus's root, as 'source/file-system/Path.ts', or undefined for
 * a module outside nexus (a package, one built into Node) or a file that isn't TypeScript (JSON, an image), none of
 * which can call a capability. A specifier is written from nexus's root with @nexus/, or relative to the importer, and
 * without its extension, as the house writes them, so the file is found as the resolver finds it.
 */
function resolveImport(importer: string, specifier: string): string | undefined {
    let base: string;
    if(specifier.startsWith(nexusImportPrefix)) {
        base = PortablePath.normalize(specifier.slice(nexusImportPrefix.length));
    }
    else if(specifier.startsWith('./') || specifier.startsWith('../')) {
        base = PortablePath.join(PortablePath.directory(importer), specifier);
    }
    else {
        return undefined;
    }
    const candidates = /\.(?:ts|tsx|mts|cts)$/u.test(base) ? [base] : [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`];
    return candidates.find(function(candidate) {
        return moduleText(candidate) !== undefined;
    });
}

/*
 * The engine-only capability a module belongs to, itself or one of its adapters, or undefined for any other: an adapter
 * is in the folder beside the capability named for it in kebab case, its name starting with the capability's and
 * ending in Adapter, as source/encoding/hashing/hash/HashWebCryptoAdapter.ts belongs to source/encoding/hashing/Hash.ts.
 */
function engineOnlyCapabilityOf(path: string): string | undefined {
    return engineOnlyCapabilities.find(function(capability) {
        const capabilityName = PortablePath.stem(capability);
        const adapterFolder = PortablePath.join(
            PortablePath.directory(capability),
            camelCaseToKebabCase(lowercaseFirstCharacter(capabilityName)),
        );
        const name = PortablePath.name(path);
        return (
            path === capability ||
            (PortablePath.directory(path) === adapterFolder &&
                name.startsWith(capabilityName) &&
                /Adapter\.(?:ts|tsx|mts|cts)$/u.test(name))
        );
    });
}

// Whether a module is a capability module: by where it is, or by calling defineCapability, unless it is an engine-only
// capability or one of its adapters.
function isCapabilityModule(path: string): boolean {
    if(engineOnlyCapabilityOf(path) !== undefined) {
        return false;
    }
    const text = moduleText(path);
    return isCapabilityModuleByPath(path) || (text !== undefined && callsDefineCapability(path, text));
}

// What a walk from one module through what it loads finds.
interface CapabilityWalkInterface {
    // The shortest way to a capability module, the module first and the capability module last, or undefined.
    readonly way: readonly string[] | undefined;
    // The engine-only capabilities met before the walk ended, from outside each, never from itself or its own adapters.
    readonly enginesReached: ReadonlySet<string>;
}

/*
 * Walks from a module through what each module loads at run time, nearest first, to the shortest way to a capability
 * module. A capability module is not walked past, since reaching it is already the answer, and neither is an
 * engine-only capability or its adapter, which loads the environment to pick its engine but answers as pure code does.
 */
function walkToCapability(start: string): CapabilityWalkInterface {
    const enginesReached = new Set<string>();
    const startEngineOnlyCapability = engineOnlyCapabilityOf(start);
    // Each module reached, with the module that first loaded it, so the way back is read from the capability module.
    const loadedBy = new Map<string, string | undefined>([[start, undefined]]);
    const waiting = [start];
    // An array's iterator reads its length at every step, so each module pushed below is visited in turn, nearest first.
    for(const path of waiting) {
        const engineOnlyCapability = engineOnlyCapabilityOf(path);
        if(engineOnlyCapability !== undefined) {
            if(engineOnlyCapability !== startEngineOnlyCapability) {
                enginesReached.add(engineOnlyCapability);
            }
            continue;
        }
        if(isCapabilityModule(path)) {
            const way = [path];
            for(let previous = loadedBy.get(path); previous !== undefined; previous = loadedBy.get(previous)) {
                way.unshift(previous);
            }
            return { way, enginesReached };
        }
        const text = moduleText(path);
        if(text === undefined) {
            continue;
        }
        for(const specifier of modulesLoadedAtRuntime(path, text)) {
            const loaded = resolveImport(path, specifier);
            if(loaded !== undefined && !loadedBy.has(loaded)) {
                loadedBy.set(loaded, path);
                waiting.push(loaded);
            }
        }
    }
    return { way: undefined, enginesReached };
}

// Every module held pure: the production modules in the pure folders, and the pure files.
function pureModules(): string[] {
    const modules: string[] = [];
    for(const folder of pureFolders) {
        const listing = Directory.list(Path.join(nexusRoot, folder), { recursive: true });
        Assert.succeeded(listing, `nexus's ${folder}/ is a pure folder this test holds, so it is there`);
        for(const entry of listing.entries) {
            const path = `${folder}/${entry.name.split(Path.separator).join('/')}`;
            if(entry.type === 'File' && isProductionModule(path)) {
                modules.push(path);
            }
        }
    }
    return [...modules, ...pureFiles];
}

// A module held pure that reaches a capability, with the way it does.
interface CapabilityReachingModuleInterface {
    // The module, relative to nexus's root, as 'source/time/FormatTime.ts'.
    readonly path: string;
    // The modules from it to the capability module, each loading the next, the module first and that one last.
    readonly way: readonly string[];
}

// Every module held pure that reaches a capability, in the order the folders and files are named.
function capabilityReachingModules(): CapabilityReachingModuleInterface[] {
    const modules: CapabilityReachingModuleInterface[] = [];
    for(const path of pureModules()) {
        const walk = walkToCapability(path);
        if(walk.way !== undefined) {
            modules.push({ path, way: walk.way });
        }
    }
    return modules;
}

// The engine-only capabilities some module held pure reaches from outside the capability itself.
function engineOnlyCapabilitiesReached(): ReadonlySet<string> {
    return new Set(
        pureModules().flatMap(function(path) {
            return [...walkToCapability(path).enginesReached];
        }),
    );
}

// The list, each module with the one line saying why it reaches a capability though its folder is pure.
function allowedModules(text: string): ReadonlyMap<string, string> {
    return reasonsByPath(text, 'tests/PureFolders.json');
}

interface DetectionRowInterface {
    readonly name: string;
    readonly source: string;
    readonly calls: boolean;
}

interface PathRowInterface {
    readonly name: string;
    readonly path: string;
    readonly capability: boolean;
}

interface ResolutionRowInterface {
    readonly name: string;
    readonly importer: string;
    readonly specifier: string;
    readonly resolved: string | undefined;
}

Test.group('PureFolders', function() {
    Test.table(
        'finds a capability module by its call to defineCapability, and nothing that only names it',
        [
            { name: 'a call', source: "const Clock = defineCapability('Clock', nativeClock);", calls: true },
            {
                name: 'a call with type arguments',
                source: "const Clock = defineCapability<ClockInterface>('Clock', function() { return native; });",
                calls: true,
            },
            {
                name: 'a call through a namespace',
                source: "const Dns = Capability.defineCapability('Dns', nativeDns);",
                calls: true,
            },
            {
                name: 'a call with no arguments',
                source: 'export const Random = defineCapability();',
                calls: true,
            },
            {
                name: 'the declaration',
                source: 'export function defineCapability<Interface>(name: string, native: () => Interface) {}',
                calls: false,
            },
            {
                name: 'a type import',
                source: "import type { CapabilityDefinitionInterface } from '@nexus/source/capabilities/Capability';",
                calls: false,
            },
            { name: 'the name in text', source: "const text = 'defineCapability';", calls: false },
            { name: 'the name in a comment', source: '// defineCapability makes the choosing', calls: false },
        ] satisfies readonly DetectionRowInterface[],
        function(testContext, row) {
            Assert.equal(callsDefineCapability('Sample.ts', row.source), row.calls);
        },
    );

    Test.table(
        'names a capability module by where it is: an adapter, a native implementation, or a module of the environment',
        [
            { name: 'an adapter', path: 'source/time/clock/ClockNativeAdapter.ts', capability: true },
            { name: 'a native implementation', path: 'source/file-system/NativeFile.ts', capability: true },
            { name: 'the seeded random', path: 'source/security/random/RandomSeededAdapter.ts', capability: false },
            { name: 'adapter earlier in the name', path: 'source/text/AdapterNames.ts', capability: false },
            {
                name: "the host's asynchronous context",
                path: 'source/coordination/asynchronous-context/NativeAsynchronousLocalStorage.ts',
                capability: false,
            },
            { name: 'a module of the environment', path: 'source/environment/Environment.ts', capability: true },
            { name: 'a pure module', path: 'source/file-system/Path.ts', capability: false },
            { name: 'a folder that only starts alike', path: 'source/environmental/Sample.ts', capability: false },
            { name: 'native later in the name', path: 'source/text/ToNative.ts', capability: false },
        ] satisfies readonly PathRowInterface[],
        function(testContext, row) {
            Assert.equal(isCapabilityModuleByPath(row.path), row.capability);
        },
    );

    Test.table(
        'resolves an import to the module within nexus it loads, and nothing outside',
        [
            {
                name: 'from nexus root',
                importer: 'source/time/FormatTime.ts',
                specifier: '@nexus/source/file-system/Path',
                resolved: 'source/file-system/Path.ts',
            },
            {
                name: 'beside the importer',
                importer: 'source/file-system/Path.ts',
                specifier: './File',
                resolved: 'source/file-system/File.ts',
            },
            {
                name: 'above the importer',
                importer: 'source/file-system/Path.ts',
                specifier: '../encoding/ByteEncoding',
                resolved: 'source/encoding/ByteEncoding.ts',
            },
            {
                name: 'a module built into Node',
                importer: 'source/file-system/Path.ts',
                specifier: 'node:fs',
                resolved: undefined,
            },
            {
                name: 'a package',
                importer: 'source/file-system/Path.ts',
                specifier: 'typescript',
                resolved: undefined,
            },
            {
                name: 'a file that is not TypeScript',
                importer: 'source/encoding/Bech32.test.ts',
                specifier: './tests/Bech32TestVectors.json',
                resolved: undefined,
            },
        ] satisfies readonly ResolutionRowInterface[],
        function(testContext, row) {
            Assert.equal(resolveImport(row.importer, row.specifier), row.resolved);
        },
    );

    Test.case('names only files that are there', function() {
        Assert.empty(
            [...pureFiles, ...modulesNamedNativeOrAdapterThatAreNoCapability, ...engineOnlyCapabilities].filter(
                function(path) {
                    return moduleText(path) === undefined;
                },
            ),
            'a file this test names is gone: its new name goes here, or it comes off',
        );
    });

    Test.table(
        'counts an engine-only capability with its own adapters, and nothing else named like them',
        [
            { name: 'the capability', path: 'source/encoding/hashing/Hash.ts', capability: true },
            { name: 'its native adapter', path: 'source/encoding/hashing/hash/HashNativeAdapter.ts', capability: true },
            {
                name: 'its Web Crypto adapter',
                path: 'source/encoding/hashing/hash/HashWebCryptoAdapter.ts',
                capability: true,
            },
            { name: 'a module beside it', path: 'source/encoding/hashing/FileHash.ts', capability: false },
            {
                name: 'an adapter of another capability',
                path: 'source/security/random/RandomNativeAdapter.ts',
                capability: false,
            },
            {
                name: 'an adapter in another folder',
                path: 'source/encoding/hashing/HashNativeAdapter.ts',
                capability: false,
            },
            {
                name: 'a module in its folder not an adapter',
                path: 'source/encoding/hashing/hash/HashNames.ts',
                capability: false,
            },
        ] satisfies readonly PathRowInterface[],
        function(testContext, row) {
            Assert.equal(engineOnlyCapabilityOf(row.path) !== undefined, row.capability);
        },
    );

    Test.case('lists only engine-only capabilities that still pick an engine and that pure code reaches', function() {
        const reached = engineOnlyCapabilitiesReached();
        const stale = engineOnlyCapabilities.filter(function(path) {
            const text = moduleText(path);
            return text === undefined || !callsDefineCapability(path, text) || !reached.has(path);
        });

        Assert.empty(
            stale,
            'an engine-only capability that no longer calls defineCapability, or that no pure module reaches, comes ' +
                'off the list, so it only shrinks',
        );
    });

    Test.case('lists every module in the pure folders that reaches a capability', function(testContext) {
        const allowed = allowedModules(testContext.readTestFile('PureFolders.json'));
        const unlisted = capabilityReachingModules().filter(function(module) {
            return !allowed.has(module.path);
        });

        Assert.empty(
            unlisted.map(function(module) {
                return `${module.path} reaches a capability: ${module.way.join(' imports ')}`;
            }),
            'a module held pure reaches outside the program: the reach moves out to a caller, which hands in what it ' +
                'read, or the module moves out of the pure folder, or it goes on tests/PureFolders.json with the reason',
        );
    });

    Test.case('lists only modules that still reach a capability', function(testContext) {
        const reaching = new Set(
            capabilityReachingModules().map(function(module) {
                return module.path;
            }),
        );
        const stale = [...allowedModules(testContext.readTestFile('PureFolders.json')).keys()].filter(function(path) {
            return !reaching.has(path);
        });

        Assert.empty(stale, 'a module that no longer reaches a capability comes off the list, so it only shrinks');
    });
});
