// Holds the reader of a report written to a file: its objects' JSON text, one a line, with no frames and no end
// line, a blank line refused and a file with no objects read as no report.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    expectFile,
    fileOf,
    GreenVerify,
    read,
    refusedAtObject,
    refusedWhole,
    replacedFirst,
    wholeReport,
} from '@nexus/source/steward/report/tests/StewardTestReportTexts';
import { Test } from '@nexus/source/testing/Test';

Test.group('a report in a file', function() {
    Test.case('a green report as plain lines reads', function() {
        expectFile(fileOf(GreenVerify), { exit: 0 }, read('Passed', GreenVerify));
    });

    Test.case("a file with no objects at all is refused as a report whose first object isn't Begin", function() {
        expectFile(new Uint8Array(), { exit: 0 }, refusedWhole('FirstNotBegin', 0));
    });

    Test.case("a blank line isn't an object", function() {
        expectFile(
            utf8ToBytes(replacedFirst(wholeReport(GreenVerify), '\n', '\n\n')),
            { exit: 0 },
            refusedAtObject('NotJson', 2),
        );
    });
});
