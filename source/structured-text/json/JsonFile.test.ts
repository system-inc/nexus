// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { readJsonFile } from '@nexus/source/structured-text/json/JsonFile';
import { Schema } from '@nexus/source/validation/schema/Schema';

const counterSchema = Schema.object({ count: Schema.number() });

describe('readJsonFile', function() {
    let rootDirectory: string;

    beforeEach(function() {
        rootDirectory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'json-file-'));
    });

    afterEach(function() {
        NodeFileSystem.rmSync(rootDirectory, { recursive: true, force: true });
    });

    function writeFile(contents: string): string {
        const file = NodePath.join(rootDirectory, 'value.json');
        NodeFileSystem.writeFileSync(file, contents);
        return file;
    }

    it('returns the value checked against the schema', function() {
        const readOutcome = readJsonFile(writeFile('{"count":2}'), 'counter', counterSchema);
        expect(readOutcome.outcome).toBe('Parsed');
        if(readOutcome.outcome === 'Parsed') {
            // Typed by the schema: arithmetic on `count` compiles with no cast.
            expect(readOutcome.value.count + 1).toBe(3);
        }
    });

    it('is Invalid when the file parses but is not the shape the schema checks', function() {
        const file = writeFile('{"count":"two"}');
        const readOutcome = readJsonFile(file, 'counter', counterSchema);
        expect(readOutcome).toEqual({
            outcome: 'Invalid',
            message: `counter: ${file}: valid JSON, but not the expected shape`,
        });
    });

    it('is Invalid when the file is not JSON, and Unreadable when it is absent', function() {
        const absentFile = NodePath.join(rootDirectory, 'absent.json');
        expect(readJsonFile(writeFile('{'), 'counter', counterSchema).outcome).toBe('Invalid');
        expect(readJsonFile(absentFile, 'counter', counterSchema).outcome).toBe('Unreadable');
    });
});
