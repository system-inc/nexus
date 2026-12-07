// Holds each object's shape to contract/Report.md's tables: every field it lists checked in its table's order for
// missing, wrong type, outside its set and past its bound, a field whose presence depends on another checked right
// after it, a container's values in the order it holds them, and then every field it doesn't list.

// Dependencies - Nexus
import type { ReasonType } from '@nexus/source/steward/report/StewardReportReasons';
import {
    BaseCommit,
    BeginExplain,
    BeginMeasure,
    BeginVerify,
    BuildPassed,
    BuildStarted,
    EndExplainPassed,
    EndPassed,
    expectFile,
    expectLog,
    expectLogRefusedByName,
    expectObjectRefused,
    expectReads,
    ExplainDeclared,
    failureWithMessage,
    fileOf,
    framedLog,
    GreenVerify,
    inserted,
    MeasurePassed,
    MeasureStarted,
    read,
    RedVerify,
    refusedAtObject,
    replacedAt,
    replacedFirst,
    TestsFailed,
    TestsFailure,
    TestsStarted,
} from '@nexus/source/steward/report/tests/StewardTestReportTexts';
import { Test } from '@nexus/source/testing/Test';

// The green verify report with Begin's fields extended.
function beginWith(fields: string): string {
    return `${BeginVerify.slice(0, -1)},${fields}}`;
}

// An explain report whose steward was built from the base, with its declaration extended.
const beginExplainFromBase = `${BeginExplain.slice(0, -1)},"commit":"0123456789abcdef0123456789abcdef01234567","base":"${BaseCommit}","builtFrom":"${BaseCommit}"}`;

function declaredWith(fields: string): string {
    return `${ExplainDeclared.slice(0, -1)},${fields}}`;
}

const installPaths = '".gitmodules","go.mod","go.sum","pnpm-lock.yaml"';

const installModules = [
    `{"system":"Git","name":"libraries/structure","version":"${BaseCommit}"}`,
    '{"system":"Go","name":"golang.org/x/mod","version":"v0.22.0"}',
    '{"system":"Go","name":"golang.org/x/sys","version":"v0.29.0"}',
    '{"system":"Go","name":"golang.org/x/sys","version":"v0.30.0"}',
    '{"system":"Npm","name":"@types/node","version":"22.10.1"}',
    '{"system":"Npm","name":"typescript","version":"5.7.2"}',
];

function installOf(paths: string, modules: readonly string[]): string {
    return `"install":{"paths":[${paths}],"modules":[${modules.join(',')}]}`;
}

// An explain report whose declaration holds fields, refused at the declaration.
function expectDeclarationRefused(fields: string, reason: ReasonType, field: string): void {
    expectLog(
        framedLog([beginExplainFromBase, declaredWith(fields), EndExplainPassed]),
        { exit: 0 },
        refusedAtObject(reason, 2, field),
    );
}

// A report whose step Assemble, after Build passed, ends with fields.
function assembleEnded(fields: string): string[] {
    return [
        BeginVerify,
        BuildStarted,
        BuildPassed,
        '{"type":"StepStarted","name":"Assemble","phase":"Package"}',
        `{"type":"StepEnded","name":"Assemble","phase":"Package",${fields}}`,
        EndPassed,
    ];
}

function assembleSkipped(reason: string): string[] {
    return assembleEnded(`"outcome":"Skipped","seconds":0.01,"reason":${reason}`);
}

function expectAssembleRefused(objects: readonly string[], reason: ReasonType): void {
    expectLog(framedLog(objects), { exit: 0 }, refusedAtObject(reason, 5, 'reason'));
}

function stepNames(count: number): string {
    return Array.from({ length: count }, function(_, index) {
        return `"step${String(index + 1)}"`;
    }).join(',');
}

Test.group('the order a shape is checked in', function() {
    Test.case('a type outside the closed set is TypeUnknown', function() {
        expectObjectRefused(2, '{"type":"StepBegan","name":"Build","phase":"Build"}', 'TypeUnknown', 'type');
    });

    Test.case('a field a type requires is missing', function() {
        expectObjectRefused(2, '{"type":"StepStarted","name":"Build"}', 'FieldMissing', 'phase');
    });

    Test.case("a field a type doesn't list is unknown", function() {
        expectObjectRefused(
            2,
            '{"type":"StepStarted","name":"Build","phase":"Build","owner":"someone"}',
            'FieldUnknown',
            'owner',
        );
    });

    Test.case('a field missing is met before a field unknown', function() {
        expectObjectRefused(2, '{"type":"StepStarted","name":"Build","owner":"someone"}', 'FieldMissing', 'phase');
    });

    Test.case("fields are checked in their table's order: outcome before seconds", function() {
        expectObjectRefused(3, '{"type":"StepEnded","name":"Build","phase":"Build"}', 'FieldMissing', 'outcome');
    });

    Test.case('a value of another JSON type is the wrong type', function() {
        expectObjectRefused(
            3,
            '{"type":"StepEnded","name":"Build","phase":"Build","outcome":"Passed","seconds":"41.2"}',
            'FieldWrongType',
            'seconds',
        );
    });

    Test.case('a nested field of the wrong type is named by its path', function() {
        expectObjectRefused(
            5,
            '{"type":"StepEnded","name":"Tests","phase":"Test","outcome":"Passed","seconds":778.3,"parts":[{"name":"plain","seconds":"512"}]}',
            'FieldWrongType',
            'parts.0.seconds',
        );
    });

    Test.case('within a field, values are checked in the order it holds them', function() {
        expectObjectRefused(
            1,
            `{"type":"Machine","toolchains":{"go":"${'v'.repeat(401)}","swift":6}}`,
            'FieldPastBound',
            'toolchains.go',
        );
    });
});

Test.group("Begin's format and version", function() {
    Test.case("another format's word is VersionUnknown", function() {
        expectObjectRefused(
            0,
            '{"type":"Begin","format":"OtherReport","version":1,"command":"Verify","project":"example"}',
            'VersionUnknown',
            'format',
        );
    });

    Test.case('the format word StewardRecord is VersionUnknown, refused by name', function() {
        expectLogRefusedByName(
            framedLog(
                replacedAt(
                    GreenVerify,
                    0,
                    '{"type":"Begin","format":"StewardRecord","version":1,"command":"Verify","project":"example"}',
                ),
            ),
            refusedAtObject('VersionUnknown', 1, 'format'),
            '"StewardRecord"',
        );
    });

    // Checked right before command, so a Begin naming its command in verb hears verb, not command missing.
    Test.case('a Begin carrying verb is FieldUnknown at verb, refused by name', function() {
        expectLogRefusedByName(
            framedLog(
                replacedAt(
                    GreenVerify,
                    0,
                    '{"type":"Begin","format":"StewardReport","version":1,"verb":"Verify","project":"example"}',
                ),
            ),
            refusedAtObject('FieldUnknown', 1, 'verb'),
            '"verb"',
        );
    });

    // Checked right before commands, so a Declaration naming its commands in verbs hears verbs, not commands missing.
    Test.case('a Declaration carrying verbs is FieldUnknown at verbs, refused by name', function() {
        expectLogRefusedByName(
            framedLog([
                beginExplainFromBase,
                replacedFirst(ExplainDeclared, '"commands":', '"verbs":'),
                EndExplainPassed,
            ]),
            refusedAtObject('FieldUnknown', 2, 'verbs'),
            '"verbs"',
        );
    });

    // Checked right before install, so a Declaration naming what a box holds in lay hears lay and the name to use.
    Test.case('a Declaration carrying lay is FieldUnknown at lay, refused by name', function() {
        expectLogRefusedByName(
            framedLog([
                beginExplainFromBase,
                declaredWith(installOf(installPaths, installModules).replace('"install":', '"lay":')),
                EndExplainPassed,
            ]),
            refusedAtObject('FieldUnknown', 2, 'lay'),
            '"lay" is a field refused by name; this contract\'s is "install"',
        );
    });
});

Test.group('values held to their sets', function() {
    Test.case('a phase outside the closed set', function() {
        expectObjectRefused(2, '{"type":"StepStarted","name":"Build","phase":"Compile"}', 'ValueNotInSet', 'phase');
    });

    Test.case('seconds below zero', function() {
        expectObjectRefused(
            3,
            '{"type":"StepEnded","name":"Build","phase":"Build","outcome":"Passed","seconds":-1}',
            'ValueNotInSet',
            'seconds',
        );
    });

    Test.case('seconds past what a 64-bit float holds', function() {
        expectObjectRefused(
            3,
            '{"type":"StepEnded","name":"Build","phase":"Build","outcome":"Passed","seconds":1e400}',
            'ValueNotInSet',
            'seconds',
        );
    });

    Test.case('a commit of 7 hex digits', function() {
        expectObjectRefused(
            0,
            '{"type":"Begin","format":"StewardReport","version":1,"command":"Verify","project":"example","commit":"0123456"}',
            'ValueNotInSet',
            'commit',
        );
    });

    Test.case('a shard past its count', function() {
        expectObjectRefused(
            5,
            '{"type":"UnitEnded","step":"Build","name":"reader","outcome":"Passed","seconds":1,"shard":{"index":4,"of":3}}',
            'ValueNotInSet',
            'shard.index',
        );
    });

    Test.case("a count is written with no minus sign, so -0 isn't one", function() {
        expectObjectRefused(6, '{"type":"Count","name":"packages run","value":-0}', 'ValueNotInSet', 'value');
    });

    Test.case('a count above 9,007,199,254,740,991', function() {
        expectObjectRefused(
            6,
            '{"type":"Count","name":"packages run","value":9007199254740992}',
            'ValueNotInSet',
            'value',
        );
    });
});

Test.group('relative paths and file names', function() {
    Test.case("a finding's file climbing out of the project's root", function() {
        expectObjectRefused(
            4,
            '{"type":"Finding","step":"Build","file":"../elsewhere/x.go","rule":"r","message":"m"}',
            'ValueNotInSet',
            'file',
        );
    });

    Test.case("a relative path's segments are never empty", function() {
        expectObjectRefused(
            4,
            '{"type":"Finding","step":"Build","file":"reader//frames.go","rule":"r","message":"m"}',
            'ValueNotInSet',
            'file',
        );
    });

    Test.case("a relative path's segments are never `.`", function() {
        expectObjectRefused(
            4,
            '{"type":"Finding","step":"Build","file":"./reader/frames.go","rule":"r","message":"m"}',
            'ValueNotInSet',
            'file',
        );
    });

    Test.case("an artifact's name is a file name, never a path", function() {
        const artifacts = [
            '{"type":"Begin","format":"StewardReport","version":1,"command":"Release","project":"example","commit":"0123456789abcdef0123456789abcdef01234567"}',
            '{"type":"StepStarted","name":"Package","phase":"Package"}',
            '{"type":"Artifact","step":"Package","name":"dist/example.tar.gz","bytes":1,"sha256":"0000000000000000000000000000000000000000000000000000000000000001"}',
            '{"type":"StepEnded","name":"Package","phase":"Package","outcome":"Passed","seconds":12}',
            '{"type":"End","outcome":"Passed","seconds":15.5}',
        ];
        expectLog(framedLog(artifacts), { exit: 0 }, refusedAtObject('ValueNotInSet', 3, 'name'));
    });

    // A name that starts with a dot is hidden where it lands, so a runner listing the directory would pass it over.
    Test.case("an artifact's name never starts with a dot", function() {
        const artifacts = [
            '{"type":"Begin","format":"StewardReport","version":1,"command":"Release","project":"example","commit":"0123456789abcdef0123456789abcdef01234567"}',
            '{"type":"StepStarted","name":"Package","phase":"Package"}',
            '{"type":"Artifact","step":"Package","name":".example.tar.gz","bytes":1,"sha256":"0000000000000000000000000000000000000000000000000000000000000001"}',
            '{"type":"StepEnded","name":"Package","phase":"Package","outcome":"Passed","seconds":12}',
            '{"type":"End","outcome":"Passed","seconds":15.5}',
        ];
        expectLog(framedLog(artifacts), { exit: 0 }, refusedAtObject('ValueNotInSet', 3, 'name'));
    });
});

Test.group('bounds', function() {
    Test.case('a message of 4,001 characters', function() {
        expectLog(
            framedLog(replacedAt(RedVerify, 4, failureWithMessage(4001))),
            { exit: 1 },
            refusedAtObject('FieldPastBound', 5, 'message'),
        );
    });

    Test.case('a Failure with 31 lines', function() {
        const thirtyOneLines = Array.from({ length: 31 }, function() {
            return '"l"';
        }).join(',');
        expectLog(
            framedLog(
                replacedAt(RedVerify, 4, `{"type":"Failure","step":"Tests","message":"m","lines":[${thirtyOneLines}]}`),
            ),
            { exit: 1 },
            refusedAtObject('FieldPastBound', 5, 'lines'),
        );
    });

    Test.case("an event's String of 401 characters", function() {
        expectObjectRefused(
            5,
            `{"type":"Event","name":"BlockBuilt","fields":{"block":"${'s'.repeat(401)}"}}`,
            'FieldPastBound',
            'fields.block',
        );
    });

    Test.case('a Baseline whose JSON text is 65,537 bytes', function() {
        const emptyBaseline = '{"type":"Baseline","value":""}';
        const largeBaseline = `{"type":"Baseline","value":"${'b'.repeat(65537 - emptyBaseline.length)}"}`;
        expectLog(
            framedLog([BeginMeasure, MeasureStarted, largeBaseline, MeasurePassed, EndPassed]),
            { exit: 0 },
            refusedAtObject('FieldPastBound', 3, 'value'),
        );
    });

    Test.case("a step's description is text, at most 400 characters", function() {
        const describedDeclaration =
            '{"type":"Declaration","commands":{"Verify":{"steps":[{"name":"Build","phase":"Build","description":"compiles every package"},{"name":"Tests","phase":"Test"}]}},"toolchains":{},"inputs":[],"metrics":[],"events":{}}';
        expectLog(
            framedLog([
                BeginExplain,
                replacedFirst(describedDeclaration, 'compiles every package', 'd'.repeat(401)),
                EndExplainPassed,
            ]),
            { exit: 0 },
            refusedAtObject('FieldPastBound', 2, 'commands.Verify.steps.0.description'),
        );
    });
});

Test.group("a Metric's value, present exactly when measured", function() {
    Test.case("measured is Measured, and there's no value", function() {
        expectObjectRefused(
            5,
            '{"type":"Metric","name":"warm root","unit":"s","better":"Lower","measured":"Measured"}',
            'FieldMissing',
            'value',
        );
    });

    Test.case("measured is NotQuiet, and there's a value", function() {
        expectObjectRefused(
            5,
            '{"type":"Metric","name":"warm root","value":0.42,"unit":"s","better":"Lower","measured":"NotQuiet"}',
            'FieldUnknown',
            'value',
        );
    });
});

Test.group("End's reason, present exactly when the run judged nothing", function() {
    Test.case("a run refused before any step reads, saying why in End's reason", function() {
        expectReads(
            [
                BeginVerify,
                '{"type":"End","outcome":"Refused","seconds":0.01,"reason":"STEWARD_EVENT holds Merge, which isn\'t Land, Fill, Push or Ask"}',
            ],
            2,
            'Refused',
        );
    });

    Test.case('a TimedOut End with no reason', function() {
        expectObjectRefused(6, '{"type":"End","outcome":"TimedOut","seconds":90}', 'FieldMissing', 'reason');
    });

    Test.case('a Passed End has its report to speak for it, and no reason', function() {
        expectObjectRefused(
            6,
            '{"type":"End","outcome":"Passed","seconds":830.1,"reason":"all good"}',
            'FieldUnknown',
            'reason',
        );
    });
});

Test.group("Begin's steps", function() {
    Test.case('`Begin` names steps only when steps were named, and then at least one', function() {
        expectObjectRefused(0, beginWith('"steps":[]'), 'ValueNotInSet', 'steps');
    });

    Test.case('`Begin` names 256 steps, its bound', function() {
        expectReads(replacedAt(GreenVerify, 0, beginWith(`"steps":[${stepNames(256)}]`)), 0, 'Passed');
    });

    Test.case('a step named twice: the second is refused', function() {
        expectObjectRefused(0, beginWith('"steps":["Build","Tests","Build"]'), 'ValueNotInSet', 'steps.2');
    });

    Test.case("Begin's builtFrom is a commit, never the word Base", function() {
        expectObjectRefused(0, beginWith('"builtFrom":"Base"'), 'ValueNotInSet', 'builtFrom');
    });
});

Test.group("Begin's event", function() {
    Test.case('`Begin` names each event a runner sets, Proof and Cut among them', function() {
        for(const event of ['Land', 'Proof', 'Fill', 'Cut', 'Push', 'Ask']) {
            expectReads(replacedAt(GreenVerify, 0, beginWith(`"event":"${event}"`)), 0, 'Passed');
        }
    });

    Test.case('an event outside the set is refused', function() {
        expectObjectRefused(0, beginWith('"event":"Merge"'), 'ValueNotInSet', 'event');
    });

    Test.case('an event is a word, never another type', function() {
        expectObjectRefused(0, beginWith('"event":1'), 'FieldWrongType', 'event');
    });
});

Test.group("a Skipped step's reason, a line", function() {
    Test.case('a step skipped after the run failed says so in its own words', function() {
        const skippedAfterFailure = [
            BeginVerify,
            TestsStarted,
            TestsFailure,
            TestsFailed,
            '{"type":"StepEnded","name":"Measure","phase":"Measure","outcome":"Skipped","seconds":0,"reason":"after the run failed at Tests"}',
            '{"type":"End","outcome":"Failed","seconds":148.0}',
        ];
        expectLog(framedLog(skippedAfterFailure), { exit: 1 }, read('Failed', skippedAfterFailure));
    });

    Test.case('a step that skipped itself ends Skipped with its reason, and the run still passes', function() {
        expectReads(assembleSkipped('"this run\'s stage is build"'), 0, 'Passed');
    });

    Test.case('a reason of 400 characters, 800 bytes, is within its bound, which counts characters', function() {
        expectReads(assembleSkipped(`"${'é'.repeat(400)}"`), 0, 'Passed');
    });

    Test.case('a reason on a passed step is met before seconds below zero', function() {
        expectAssembleRefused(
            assembleEnded('"outcome":"Passed","seconds":-1,"reason":"this run\'s stage is build"'),
            'FieldUnknown',
        );
    });

    Test.case('a newline is a control character', function() {
        expectAssembleRefused(assembleSkipped('"this run\'s stage\\nis build"'), 'ValueNotInSet');
    });

    Test.case('a tab is a control character', function() {
        expectAssembleRefused(assembleSkipped('"this run\'s stage\\tis build"'), 'ValueNotInSet');
    });

    Test.case('a right-to-left override is a format character', function() {
        expectAssembleRefused(assembleSkipped('"this run\'s stage is \u202Ebuild"'), 'ValueNotInSet');
    });

    Test.case('a reason of 401 characters is past its bound', function() {
        expectAssembleRefused(assembleSkipped(`"${'r'.repeat(401)}"`), 'FieldPastBound');
    });

    Test.case('a reason is text', function() {
        expectAssembleRefused(assembleSkipped('3'), 'FieldWrongType');
    });
});

Test.group('a Finding about no file, and its lines', function() {
    Test.case('a Finding about no file reads, with its rule, message and lines', function() {
        expectReads(
            inserted(
                GreenVerify,
                3,
                '{"type":"Finding","step":"Build","rule":"MeasurementFailed","message":"the benchmark harness exited 2","lines":["harness: exit status 2"]}',
            ),
            0,
            'Passed',
        );
    });

    Test.case('a line without a file is unknown', function() {
        expectObjectRefused(
            3,
            '{"type":"Finding","step":"Build","line":3,"rule":"r","message":"m"}',
            'FieldUnknown',
            'line',
        );
    });

    Test.case('a column without a line is unknown', function() {
        expectObjectRefused(
            3,
            '{"type":"Finding","step":"Build","file":"reader/frames.go","column":4,"rule":"r","message":"m"}',
            'FieldUnknown',
            'column',
        );
    });

    Test.case('a line is checked right after file, so a line without a file is met before a rule missing', function() {
        expectObjectRefused(3, '{"type":"Finding","step":"Build","line":3,"message":"m"}', 'FieldUnknown', 'line');
    });

    Test.case("a Finding's lines are bounded as a Failure's: 31 lines are past it", function() {
        const thirtyOneLines = Array.from({ length: 31 }, function() {
            return '"l"';
        }).join(',');
        expectObjectRefused(
            3,
            `{"type":"Finding","step":"Build","rule":"MeasurementFailed","message":"m","lines":[${thirtyOneLines}]}`,
            'FieldPastBound',
            'lines',
        );
    });

    Test.case("each of a Finding's lines is text of at most 400 characters", function() {
        expectObjectRefused(
            3,
            `{"type":"Finding","step":"Build","rule":"MeasurementFailed","message":"m","lines":["${'l'.repeat(401)}"]}`,
            'FieldPastBound',
            'lines.0',
        );
    });
});

// A Landing whose measureSkipped is the JSON text given.
function landingWith(measureSkipped: string): string {
    return `{"type":"Landing","tree":"${BaseCommit}","message":"Stamp the version","measureSkipped":${measureSkipped}}`;
}

Test.group("a Landing's measureSkipped", function() {
    Test.case('present only when a Measure step skipped, so an empty one is outside its set', function() {
        expectObjectRefused(6, landingWith('[]'), 'ValueNotInSet', 'measureSkipped');
    });

    Test.case('each reason is a line: a newline is outside its set', function() {
        expectObjectRefused(
            6,
            landingWith('[{"step":"Speed","reason":"the machine\\nis busy"}]'),
            'ValueNotInSet',
            'measureSkipped.0.reason',
        );
    });

    Test.case('each entry names its reason', function() {
        expectObjectRefused(6, landingWith('[{"step":"Speed"}]'), 'FieldMissing', 'measureSkipped.0.reason');
    });

    Test.case('each entry holds exactly step and reason', function() {
        expectObjectRefused(
            6,
            landingWith('[{"step":"Speed","reason":"busy","seconds":0.4}]'),
            'FieldUnknown',
            'measureSkipped.0.seconds',
        );
    });
});

Test.group("a Declaration's builtFrom and install", function() {
    Test.case("a declaration's builtFrom is Base or absent", function() {
        expectDeclarationRefused('"builtFrom":"Candidate"', 'ValueNotInSet', 'builtFrom');
    });

    Test.case('an install path with a part that is `..`', function() {
        expectDeclarationRefused(
            installOf('"go.mod","vendor/../go.sum"', installModules),
            'ValueNotInSet',
            'install.paths.1',
        );
    });

    Test.case('an install path of 13 parts, one more than its grammar holds', function() {
        expectDeclarationRefused(
            installOf(`"go.mod","${Array.from({ length: 13 }, () => 'p').join('/')}"`, installModules),
            'ValueNotInSet',
            'install.paths.1',
        );
    });

    Test.case('an install path whose part is 65 bytes', function() {
        expectDeclarationRefused(
            installOf(`"go.mod","p/${'q'.repeat(65)}"`, installModules),
            'ValueNotInSet',
            'install.paths.1',
        );
    });

    Test.case('an install path of 129 bytes: its 128 bytes are grammar, not a bound', function() {
        expectDeclarationRefused(
            installOf(`"go.mod","p/${'q'.repeat(64)}/${'r'.repeat(62)}"`, installModules),
            'ValueNotInSet',
            'install.paths.1',
        );
    });

    Test.case('install paths out of order are refused at the first not greater than the one before', function() {
        expectDeclarationRefused(
            installOf('".gitmodules","go.sum","go.mod"', installModules),
            'ValueNotInSet',
            'install.paths.2',
        );
    });

    Test.case('an install path named twice', function() {
        expectDeclarationRefused(installOf('"go.mod","go.mod"', installModules), 'ValueNotInSet', 'install.paths.1');
    });

    Test.case('an install of 513 paths, one past its bound', function() {
        const paths = Array.from({ length: 513 }, function(_, index) {
            return `"p${String(index).padStart(3, '0')}"`;
        }).join(',');
        expectDeclarationRefused(installOf(paths, installModules), 'FieldPastBound', 'install.paths');
    });

    Test.case("a module's system is Go, Npm or Git", function() {
        expectDeclarationRefused(
            installOf(installPaths, ['{"system":"Cargo","name":"serde","version":"1.0.217"}']),
            'ValueNotInSet',
            'install.modules.0.system',
        );
    });

    Test.case("a Git module's name is held to the install's path grammar", function() {
        expectDeclarationRefused(
            installOf(installPaths, [`{"system":"Git","name":"../structure","version":"${BaseCommit}"}`]),
            'ValueNotInSet',
            'install.modules.0.name',
        );
    });

    Test.case("a Git module's version is a commit", function() {
        expectDeclarationRefused(
            installOf(installPaths, ['{"system":"Git","name":"libraries/structure","version":"v1.2.3"}']),
            'ValueNotInSet',
            'install.modules.0.version',
        );
    });

    Test.case('modules sorted by system first: an Npm module before a Go one is refused at the Go one', function() {
        expectDeclarationRefused(
            installOf(installPaths, [
                '{"system":"Npm","name":"typescript","version":"5.7.2"}',
                '{"system":"Go","name":"golang.org/x/mod","version":"v0.22.0"}',
            ]),
            'ValueNotInSet',
            'install.modules.1',
        );
    });

    Test.case('a module named twice', function() {
        expectDeclarationRefused(
            installOf(installPaths, [
                '{"system":"Go","name":"golang.org/x/mod","version":"v0.22.0"}',
                '{"system":"Go","name":"golang.org/x/mod","version":"v0.22.0"}',
            ]),
            'ValueNotInSet',
            'install.modules.1',
        );
    });

    Test.case('an install of 8,193 modules, one past its bound', function() {
        const modules = Array.from({ length: 8193 }, function(_, index) {
            return `{"system":"Npm","name":"m${String(index).padStart(4, '0')}","version":"1"}`;
        });
        expectFile(
            fileOf([beginExplainFromBase, declaredWith(installOf(installPaths, modules)), EndExplainPassed]),
            { exit: 0 },
            refusedAtObject('FieldPastBound', 2, 'install.modules'),
        );
    });

    Test.case('an install holds exactly paths and modules', function() {
        expectDeclarationRefused(
            `"install":{"paths":[${installPaths}],"modules":[],"mirror":"https://example.com"}`,
            'FieldUnknown',
            'install.mirror',
        );
    });

    Test.case('an install without paths', function() {
        expectDeclarationRefused('"install":{"modules":[]}', 'FieldMissing', 'install.paths');
    });

    Test.case('an install module holds exactly system, name and version', function() {
        expectDeclarationRefused(
            installOf(installPaths, ['{"system":"Npm","name":"typescript","version":"5.7.2","integrity":"sha512-x"}']),
            'FieldUnknown',
            'install.modules.0.integrity',
        );
    });
});
