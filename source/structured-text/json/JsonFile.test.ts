// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { readJsonFile } from '@nexus/source/structured-text/json/JsonFile';
import { Test } from '@nexus/source/testing/Test';
import { Schema } from '@nexus/source/validation/schema/Schema';

const counterSchema = Schema.object({ count: Schema.number() });

Test.group('readJsonFile', function() {
    function writeFile(rootDirectory: string, contents: string): string {
        const file = NodePath.join(rootDirectory, 'value.json');
        Assert.succeeded(File.write(file, contents));
        return file;
    }

    Test.case('returns the value checked against the schema', function(testContext) {
        const rootDirectory = testContext.temporaryDirectory();

        const readOutcome = readJsonFile(writeFile(rootDirectory, '{"count":2}'), 'counter', counterSchema);
        Assert.equal(readOutcome.outcome, 'Parsed');
        if(readOutcome.outcome === 'Parsed') {
            // Typed by the schema: arithmetic on `count` compiles with no cast.
            Assert.equal(readOutcome.value.count + 1, 3);
        }
    });

    Test.case('is Invalid when the file parses but is not the shape the schema checks', function(testContext) {
        const rootDirectory = testContext.temporaryDirectory();

        const file = writeFile(rootDirectory, '{"count":"two"}');
        const readOutcome = readJsonFile(file, 'counter', counterSchema);
        Assert.equal(readOutcome, {
            outcome: 'Invalid',
            message: `counter: ${file}: valid JSON, but not the expected shape`,
        });
    });

    Test.case('is Invalid when the file is not JSON, and Unreadable when it is absent', function(testContext) {
        const rootDirectory = testContext.temporaryDirectory();

        const absentFile = NodePath.join(rootDirectory, 'absent.json');
        Assert.equal(readJsonFile(writeFile(rootDirectory, '{'), 'counter', counterSchema).outcome, 'Invalid');
        Assert.equal(readJsonFile(absentFile, 'counter', counterSchema).outcome, 'Unreadable');
    });
});
