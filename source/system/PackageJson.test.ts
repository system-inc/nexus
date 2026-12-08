// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { readPackageJson } from '@nexus/source/system/PackageJson';
import { Test } from '@nexus/source/testing/Test';
import { Schema } from '@nexus/source/validation/schema/Schema';

const workersFolderSliceSchema = Schema.object({
    base: Schema.object({ workersFolder: Schema.string() }).partial(),
}).partial();

Test.group('PackageJson', function() {
    function writePackageJson(rootDirectory: string, contents: string): string {
        const packageJsonFile = Path.join(rootDirectory, 'package.json');
        Assert.succeeded(File.write(packageJsonFile, contents));
        return packageJsonFile;
    }

    Test.case('reads a valid file and narrows to the requested shape', function(testContext) {
        const rootDirectory = testContext.temporaryDirectory();

        const file = writePackageJson(
            rootDirectory,
            encodeJson({ name: 'example', base: { workersFolder: './workers' } }),
        );

        const readOutcome = readPackageJson(file, workersFolderSliceSchema);

        Assert.equal(readOutcome.outcome, 'Read');
        if(readOutcome.outcome !== 'Read') throw new Error('unreachable');
        Assert.equal(readOutcome.value.base?.workersFolder, './workers');
    });

    Test.case('reports Missing rather than throwing when the file is not there', function(testContext) {
        const rootDirectory = testContext.temporaryDirectory();

        const readOutcome = readPackageJson(Path.join(rootDirectory, 'nothing-here.json'));
        Assert.equal(readOutcome.outcome, 'Missing');
    });

    Test.case('reports Invalid with the file named in the message', function(testContext) {
        const rootDirectory = testContext.temporaryDirectory();

        /*
         * The message carries the path because the callers walking a tree read several files, and a
         * bare "Unexpected token" says nothing about which of them was the broken one.
         */
        const file = writePackageJson(rootDirectory, '{not json');

        const readOutcome = readPackageJson(file);

        Assert.equal(readOutcome.outcome, 'Invalid');
        if(readOutcome.outcome !== 'Invalid') throw new Error('unreachable');
        Assert.contains(readOutcome.message, file);
    });

    Test.case('distinguishes Missing from Invalid', function(testContext) {
        const rootDirectory = testContext.temporaryDirectory();

        /*
         * The distinction the callers depend on. A directory with no package.json is ordinary and a
         * walk keeps climbing past it, while one holding a package.json that will not parse still
         * marks a package boundary, so `findWorkspaceRoot` counts it as a fallback.
         */
        const missingOutcome = readPackageJson(Path.join(rootDirectory, 'absent.json'));
        const invalidOutcome = readPackageJson(writePackageJson(rootDirectory, '{'));

        Assert.equal(missingOutcome.outcome, 'Missing');
        Assert.equal(invalidOutcome.outcome, 'Invalid');
    });

    Test.case('reads a file that parses but holds nothing the caller asked for', function(testContext) {
        const rootDirectory = testContext.temporaryDirectory();

        // Every field in the slice is optional, so an empty object passes the schema and answers undefined.
        const readOutcome = readPackageJson(writePackageJson(rootDirectory, '{}'), workersFolderSliceSchema);

        Assert.equal(readOutcome.outcome, 'Read');
        if(readOutcome.outcome !== 'Read') throw new Error('unreachable');
        Assert.missing(readOutcome.value.base);
    });

    Test.case('reports Invalid when the file parses but is not the shape the schema checks', function(testContext) {
        const rootDirectory = testContext.temporaryDirectory();

        const readOutcome = readPackageJson(
            writePackageJson(rootDirectory, '{"base":{"workersFolder":42}}'),
            workersFolderSliceSchema,
        );

        Assert.equal(readOutcome.outcome, 'Invalid');
        if(readOutcome.outcome !== 'Invalid') throw new Error('unreachable');
        Assert.contains(readOutcome.message, 'not the expected shape');
    });
});
