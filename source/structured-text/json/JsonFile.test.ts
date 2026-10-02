// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { readJsonFile } from '@nexus/source/structured-text/json/JsonFile';
import { isNumber, objectGuard } from '@nexus/source/validation/Guard';

const isCounter = objectGuard({ count: isNumber });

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

    it('returns the value checked against the guard', function() {
        const readOutcome = readJsonFile(writeFile('{"count":2}'), 'counter', isCounter);
        expect(readOutcome.outcome).toBe('Parsed');
        if(readOutcome.outcome === 'Parsed') {
            // Typed by the guard: arithmetic on `count` compiles with no cast.
            expect(readOutcome.value.count + 1).toBe(3);
        }
    });

    it('is Invalid when the file parses but is not the guarded shape', function() {
        const file = writeFile('{"count":"two"}');
        const readOutcome = readJsonFile(file, 'counter', isCounter);
        expect(readOutcome).toEqual({
            outcome: 'Invalid',
            message: `counter: ${file}: valid JSON, but not the expected shape`,
        });
    });

    it('is Invalid when the file is not JSON, and Unreadable when it is absent', function() {
        const absentFile = NodePath.join(rootDirectory, 'absent.json');
        expect(readJsonFile(writeFile('{'), 'counter', isCounter).outcome).toBe('Invalid');
        expect(readJsonFile(absentFile, 'counter', isCounter).outcome).toBe('Unreadable');
    });
});
