// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { readPackageJson } from '@nexus/source/system/PackageJson';
import { Schema } from '@nexus/source/validation/schema/Schema';

const workersFolderSliceSchema = Schema.object({
    base: Schema.object({ workersFolder: Schema.string() }).partial(),
}).partial();

describe('PackageJson', function() {
    let rootDirectory: string;

    beforeEach(function() {
        rootDirectory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'package-json-'));
    });

    afterEach(function() {
        NodeFileSystem.rmSync(rootDirectory, { recursive: true, force: true });
    });

    function writePackageJson(contents: string): string {
        const packageJsonFile = NodePath.join(rootDirectory, 'package.json');
        NodeFileSystem.writeFileSync(packageJsonFile, contents);
        return packageJsonFile;
    }

    test('should read a valid file and narrow to the requested shape', function() {
        const file = writePackageJson(JSON.stringify({ name: 'example', base: { workersFolder: './workers' } }));

        const readOutcome = readPackageJson(file, workersFolderSliceSchema);

        expect(readOutcome.outcome).toBe('Read');
        if(readOutcome.outcome !== 'Read') throw new Error('unreachable');
        expect(readOutcome.value.base?.workersFolder).toBe('./workers');
    });

    test('should report Missing rather than throwing when the file is not there', function() {
        const readOutcome = readPackageJson(NodePath.join(rootDirectory, 'nothing-here.json'));
        expect(readOutcome.outcome).toBe('Missing');
    });

    test('should report Invalid with the file named in the message', function() {
        /*
         * The message carries the path because the callers walking a tree read several files, and a
         * bare "Unexpected token" says nothing about which of them was the broken one.
         */
        const file = writePackageJson('{not json');

        const readOutcome = readPackageJson(file);

        expect(readOutcome.outcome).toBe('Invalid');
        if(readOutcome.outcome !== 'Invalid') throw new Error('unreachable');
        expect(readOutcome.message).toContain(file);
    });

    test('should distinguish Missing from Invalid', function() {
        /*
         * The distinction the callers depend on. A directory with no package.json is ordinary and a
         * walk keeps climbing past it, while one holding a package.json that will not parse still
         * marks a package boundary, so `findWorkspaceRoot` counts it as a fallback.
         */
        const missingOutcome = readPackageJson(NodePath.join(rootDirectory, 'absent.json'));
        const invalidOutcome = readPackageJson(writePackageJson('{'));

        expect(missingOutcome.outcome).toBe('Missing');
        expect(invalidOutcome.outcome).toBe('Invalid');
    });

    test('should read a file that parses but holds nothing the caller asked for', function() {
        // Every field in the slice is optional, so an empty object passes the schema and answers undefined.
        const readOutcome = readPackageJson(writePackageJson('{}'), workersFolderSliceSchema);

        expect(readOutcome.outcome).toBe('Read');
        if(readOutcome.outcome !== 'Read') throw new Error('unreachable');
        expect(readOutcome.value.base).toBeUndefined();
    });

    test('should report Invalid when the file parses but is not the shape the schema checks', function() {
        const readOutcome = readPackageJson(
            writePackageJson('{"base":{"workersFolder":42}}'),
            workersFolderSliceSchema,
        );

        expect(readOutcome.outcome).toBe('Invalid');
        if(readOutcome.outcome !== 'Invalid') throw new Error('unreachable');
        expect(readOutcome.message).toContain('not the expected shape');
    });
});
