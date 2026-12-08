// Holds the typed objects a reader builds to the text they came from: every object of a report that reads decodes
// to a value that, written again, is the same JSON value, so nothing the text held is lost on the way.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { encodeObject } from '@nexus/source/steward/report/StewardReportEncode';
import { readLog } from '@nexus/source/steward/report/StewardReportReader';
import {
    BaseCommit,
    BeginExplain,
    BeginVerify,
    EndExplainPassed,
    expectAnswer,
    ExplainDeclared,
    framedLog,
    GreenVerify,
    logOf,
    read,
    replacedAt,
} from '@nexus/source/steward/report/tests/StewardTestReportTexts';
import { decodeJsonValue } from '@nexus/source/steward/tests/StewardTestJson';
import { Test } from '@nexus/source/testing/Test';

// Reads objects as a log under exit 0, holds the answer to Read Passed, and holds each object, written again from
// its typed value, to the same JSON value as its text.
function expectDecodedWhole(objects: readonly string[]): void {
    const result = readLog(logOf(framedLog(objects)), { exit: 0 });
    expectAnswer(result, read('Passed', objects));
    for(const object of result.objects) {
        const encoded = encodeObject(object.object, []);
        Assert.missing(encoded.problem, `object ${String(object.number)} doesn't encode again`);
        Assert.equal(
            decodeJsonValue(encoded.text ?? '', 'the object written again'),
            decodeJsonValue(object.text, 'the object as read'),
            `object ${String(object.number)} encodes again as ${encoded.text ?? ''}, from ${object.text}`,
        );
    }
}

Test.group('a report decodes whole', function() {
    Test.case("explain's report holds its one Declaration", function() {
        expectDecodedWhole([BeginExplain, ExplainDeclared, EndExplainPassed]);
    });

    Test.case("a Declaration's steps may each say in words what they do, and a step may say nothing", function() {
        expectDecodedWhole([
            BeginExplain,
            '{"type":"Declaration","commands":{"Verify":{"steps":[{"name":"Build","phase":"Build","description":"compiles every package"},{"name":"Tests","phase":"Test"}]}},"toolchains":{},"inputs":[],"metrics":[],"events":{}}',
            EndExplainPassed,
        ]);
    });

    Test.case('a release packages and publishes an artifact', function() {
        expectDecodedWhole([
            '{"type":"Begin","format":"StewardReport","version":1,"command":"Release","project":"example","commit":"0123456789abcdef0123456789abcdef01234567"}',
            '{"type":"StepStarted","name":"Package","phase":"Package"}',
            '{"type":"Artifact","step":"Package","name":"example-darwin-arm64.tar.gz","bytes":18874368,"sha256":"0000000000000000000000000000000000000000000000000000000000000001"}',
            '{"type":"StepEnded","name":"Package","phase":"Package","outcome":"Passed","seconds":12}',
            '{"type":"StepStarted","name":"Publish","phase":"Publish"}',
            '{"type":"Artifact","step":"Publish","name":"example-darwin-arm64.tar.gz","bytes":18874368,"sha256":"0000000000000000000000000000000000000000000000000000000000000001","where":"https://example.com/releases/1.0.0/example-darwin-arm64.tar.gz"}',
            '{"type":"StepEnded","name":"Publish","phase":"Publish","outcome":"Passed","seconds":3.5}',
            '{"type":"End","outcome":"Passed","seconds":15.5}',
        ]);
    });

    Test.case('`Begin` names the base, the commit the steward was built from, and the steps asked', function() {
        expectDecodedWhole(
            replacedAt(
                GreenVerify,
                0,
                `${BeginVerify.slice(0, -1)},"base":"${BaseCommit}","builtFrom":"${BaseCommit}","steps":["Build","Tests"]}`,
            ),
        );
    });
});
