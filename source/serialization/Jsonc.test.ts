// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { Jsonc } from '@nexus/source/serialization/Jsonc';
import { Test } from '@nexus/source/testing/Test';

/*
 * The TypeScript compiler's JSON with Comments (JSONC) reader, which Jsonc.decode replaced, kept here as the oracle: whatever
 * it reads a text as, Jsonc.decode must read it as too.
 */
function parseWithCompiler(text: string): unknown {
    const result = TypeScript.parseConfigFileTextToJson('oracle.jsonc', text);
    if(result.error) {
        throw new Error(TypeScript.flattenDiagnosticMessageText(result.error.messageText, '\n'));
    }
    return result.config;
}

/*
 * Samples in the shapes of the house's own Cohere.jsonc and TypeScriptConfiguration.jsonc as they stood on Dec 7, not
 * their contents, which live in private repositories while nexus is public: an extends array, comments, trailing
 * commas at every depth, globs holding a slash and a star, a paths map, and overrides. Kept here so the case reads only
 * nexus's own files.
 */
const configurationSamplePaths = ['CohereSample.jsonc', 'TypeScriptConfigurationSample.jsonc'].map(function(fileName) {
    return Path.join(import.meta.dirname, 'tests', fileName);
});

Test.group('Jsonc.decode', function() {
    Test.case('reads each configuration sample as the TypeScript compiler does', function() {
        for(const filePath of configurationSamplePaths) {
            const text = requireSuccessOutcome(File.readText(filePath)).text;
            const decodeOutcome = Jsonc.decode(text, filePath);
            Assert.equal(
                { filePath, decodeOutcome },
                {
                    filePath,
                    decodeOutcome: { outcome: 'Decoded', value: parseWithCompiler(text) },
                },
            );
        }
    });

    Test.table(
        'reads each sample as the compiler does',
        [
            { name: 'a // inside a string', text: '{ "url": "https://example.com//path" }' },
            { name: 'a /* inside a string', text: '{ "glob": "src/*/index.ts", "note": "/* not a comment */" }' },
            {
                name: 'an escaped quote before a comment',
                text: '{ "quoted": "say \\"hi\\" // still the string" } // a comment',
            },
            {
                name: 'one escaped quote before a // in the same string',
                text: '{ "quoted": "one \\" quote // still the string" }',
            },
            { name: 'an escaped backslash ending a string', text: '{ "path": "C:\\\\", "next": 1 }' },
            { name: 'a comment after the last element', text: '{\n    "a": 1, // the last one\n}' },
            // Wrapped in an object: the oracle reads a tsconfig, whose root must be one.
            { name: 'a block comment after the last element', text: '{ "list": [1, 2 /* two */,\n] }' },
            { name: 'nested trailing commas', text: '{ "list": [1, [2, 3,], { "x": 4, },], }' },
            { name: 'a trailing comma behind comments', text: '{ "a": 1, /* one */ // and done\n }' },
            { name: 'an emoji before a block comment', text: '{ "face": "😀" /* a comment */, "b": 2 }' },
            { name: 'line comments with carriage returns', text: '{\r\n    // a comment\r\n    "a": 1\r\n}\r\n' },
            { name: 'a comma inside a string beside a bracket', text: '{ "a": ",]", "b": ",}" }' },
            { name: 'a file of nothing but comments', text: '// emptied out\n/* nothing left */\n' },
            { name: 'an empty file', text: '' },
        ],
        function(testContext, row) {
            Assert.equal(Jsonc.decode(row.text, 'case'), { outcome: 'Decoded', value: parseWithCompiler(row.text) });
        },
    );

    Test.case('names the context when the text is not JSONC', function() {
        const decodeOutcome = Jsonc.decode('{ "a": }', 'ProjectSecrets.jsonc');
        Assert.equal(decodeOutcome.outcome, 'Invalid');
        if(decodeOutcome.outcome === 'Invalid') {
            Assert.contains(decodeOutcome.message, 'ProjectSecrets.jsonc: not valid JSONC');
        }
    });

    Test.case('refuses a block comment that never closes', function() {
        const decodeOutcome = Jsonc.decode('{ "a": 1 /* never closed', 'unclosed.jsonc');
        Assert.equal(decodeOutcome, {
            outcome: 'Invalid',
            message: 'unclosed.jsonc: not valid JSONC (a block comment never closes)',
        });
    });

    Test.case('does not import the TypeScript compiler, which a container bootstrap cannot load', function() {
        const source = requireSuccessOutcome(File.readText(Path.join(import.meta.dirname, 'Jsonc.ts'))).text;
        Assert.false(/from 'typescript'|require\('typescript'\)/u.test(source));
    });
});
