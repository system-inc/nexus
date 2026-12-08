/*
 * Holds the reader to the golden reports in tests/GoldenReports.json, the reports that show the format's edges to
 * every language that reads it while a second language writes or reads reports: frames cut into pieces, multi-byte
 * text, each refusal a reader must name, and the newest fields. steward-go reads the same file.
 *
 * The file is one JSON array, each entry one report:
 * - `name` names it and `description` says the rule in a sentence.
 * - `form` is `Log` (a runner's log, frames among ordinary lines) or `File` (plain JSON lines, as `--report <path>`
 *   writes them).
 * - `input` is the whole input as text, every byte of it, newlines and all. Every input is valid UTF-8: an object
 *   whose bytes aren't travels inside a frame's base64.
 * - `exit`, when present, is the steward's exit code the reader is handed; absent, it is handed none.
 * - `declaration`, when present, is the events declaration the reader is handed, from an event's name to its fields'
 *   types.
 * - `expected` is the answer: `{"answer": "Read", "outcome", "notes": [{"note", "step"?}], "objects": [...]}`, the
 *   objects as JSON values, or `{"answer": "Refused", "reason", "line"?, "object"?, "field"?, "early"}`, where `early`
 *   is how many objects were read before the refusal.
 * A reader compares its answer with `expected` as JSON values.
 */

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeObject } from '@nexus/source/steward/report/StewardReportEncode';
import type { FieldType, StewardDeclaredEventInterface } from '@nexus/source/steward/report/StewardReportObjects';
import type {
    ReadObjectInterface,
    ReadOptions,
    ReadResultType,
} from '@nexus/source/steward/report/StewardReportReader';
import { readFile, readLog } from '@nexus/source/steward/report/StewardReportReader';
import { answerAsJson, decodeJsonValue, readJsonValue } from '@nexus/source/steward/tests/StewardTestJson';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import type { StrictJsonValueType } from '@nexus/source/structured-text/json/StrictJson';
import { Test } from '@nexus/source/testing/Test';

// A JSON object, its members by key.
type JsonObjectType = Readonly<Record<string, StrictJsonValueType | undefined>>;

const goldenReports = readJsonValue(Path.join(import.meta.dirname, 'tests', 'GoldenReports.json'));
const fieldTypes: readonly FieldType[] = ['String', 'Number', 'Boolean'];

// Every golden report the file holds, by name, in the file's order, each a case of its own.
const goldenReportRows = [
    { name: 'ReadsAroundOrdinaryOutput' },
    { name: 'ReadsAnObjectInManyPieces' },
    { name: 'ReadsAMessageAtItsBound' },
    { name: 'ReadsEveryKindOfObject' },
    { name: 'ReadsAPartWithAStepNotAsked' },
    { name: 'ReadsADeclarationBuiltFromTheBaseWithAnInstall' },
    { name: 'RefusesAFieldADeclarationDoesNotList' },
    { name: 'ReadsAFileWithoutItsLastNewline' },
    { name: 'RefusesALineTooLong' },
    { name: 'RefusesACarriageReturn' },
    { name: 'RefusesAPieceMissing' },
    { name: 'RefusesAStrayFrameBetweenObjects' },
    { name: 'RefusesAnyFrameAfterTheEndLine' },
    { name: 'RefusesAnObjectTooLarge' },
    { name: 'RefusesNoEndLine' },
    { name: 'RefusesACountThatDisagrees' },
    { name: 'RefusesAHashThatDisagrees' },
    { name: 'RefusesAStrayFrameWithTheNextNumber' },
    { name: 'RefusesDuplicateKeys' },
    { name: 'RefusesAVersionUnknown' },
    { name: 'RefusesAReasonBeforeTheSecondsItFollows' },
    { name: 'RefusesACountWithAFraction' },
    { name: 'RefusesAReasonWithALineSeparator' },
    { name: 'RefusesStepsPastTheirBound' },
    { name: 'RefusesAReasonOnAStepThatWasNotSkipped' },
    { name: 'RefusesAnObjectThatIsNotUtf8' },
    { name: 'ReadsAMeasurementThatFailedAsAFinding' },
    { name: 'ReadsALandingAfterAMeasureStepSkipped' },
    { name: 'ReadsAProofThatPassed' },
    { name: 'ReadsAProofRefusedForAPublishStep' },
    { name: 'ReadsAProofWhoseMeasurementSkipped' },
    { name: 'RefusesALandingInAProof' },
    { name: 'ReadsALandThatNamesItsEvent' },
    { name: 'RefusesAnEventOutsideItsSet' },
    { name: 'ReadsTheStandardTestCounts' },
    { name: 'ReadsACutThatPassed' },
    { name: 'ReadsAProofWhoseStepSaysItsScope' },
    { name: 'ReadsAScopeInARunNamingNoEvent' },
    { name: 'RefusesAScopeInALand' },
    { name: 'RefusesAScopeOnASkippedStep' },
    { name: 'RefusesAScopePastItsBound' },
];

function isJsonObject(value: StrictJsonValueType | undefined): value is JsonObjectType {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The file's reports, each an object.
function goldenEntries(): JsonObjectType[] {
    if(!Array.isArray(goldenReports)) {
        throw new Error('tests/GoldenReports.json is no array');
    }
    return goldenReports.filter(isJsonObject);
}

// The report the file names name.
function goldenEntry(name: string): JsonObjectType {
    const entry = goldenEntries().find(function(candidate) {
        return candidate.name === name;
    });
    if(entry === undefined) {
        throw new Error(`tests/GoldenReports.json holds no report named ${name}`);
    }
    return entry;
}

// The declaration an entry hands its reader, in the entry's own order, which the strict parser keeps.
function declaredEvents(declaration: JsonObjectType): StewardDeclaredEventInterface[] {
    return Object.entries(declaration).map(function([name, fields]) {
        return {
            name,
            fields: Object.entries(isJsonObject(fields) ? fields : {}).map(function([fieldName, fieldType]) {
                return {
                    name: fieldName,
                    type:
                        fieldTypes.find(function(known) {
                            return known === fieldType;
                        }) ?? 'String',
                };
            }),
        };
    });
}

Test.group('the golden reports', function() {
    Test.case("are each read by a case below, in the file's order", function() {
        Assert.equal(
            goldenEntries().map(function(entry) {
                return entry.name;
            }),
            goldenReportRows.map(function(row) {
                return row.name;
            }),
        );
    });

    Test.table('reads each as its expected answer says', goldenReportRows, function(_, row) {
        const entry = goldenEntry(row.name);
        if(typeof entry.input !== 'string') {
            throw new Error(`${row.name} holds no input`);
        }
        const early: ReadObjectInterface[] = [];
        const options: ReadOptions = {
            ...(typeof entry.exit === 'number' ? { exit: entry.exit } : {}),
            ...(isJsonObject(entry.declaration) ? { declaration: { events: declaredEvents(entry.declaration) } } : {}),
            onObject: function(read) {
                early.push(read);
            },
        };

        let result: ReadResultType;
        if(entry.form === 'Log') {
            result = readLog(utf8ToBytes(entry.input), options);
        }
        else if(entry.form === 'File') {
            result = readFile(utf8ToBytes(entry.input), options);
        }
        else {
            throw new Error(`form ${encodeJson(entry.form ?? null)} is neither Log nor File`);
        }

        Assert.equal(answerAsJson(result), entry.expected ?? null);
        // Every object read was handed to the caller early, in order, the same object the answer holds.
        Assert.equal(early, result.objects);
        // The typed objects carry everything the text did: written again, each is the same JSON value.
        for(const read of result.objects) {
            const encoded = encodeObject(read.object, []);
            Assert.missing(encoded.problem, `object ${String(read.number)} doesn't encode again`);
            if(encoded.text !== undefined) {
                Assert.equal(
                    decodeJsonValue(encoded.text, 'the object written again'),
                    decodeJsonValue(read.text, 'the object as read'),
                    `object ${String(read.number)} encodes again as ${encoded.text}, from ${read.text}`,
                );
            }
        }
    });
});
