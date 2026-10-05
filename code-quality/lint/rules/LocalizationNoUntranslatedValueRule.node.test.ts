// Dependencies - Node
import assert from 'node:assert/strict';
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { NexusJavaScriptAndTypeScriptPlugins } from '@nexus/code-quality/lint/NexusLintConfiguration';

const englishTranslations = "export default {\n    Greeting: 'Hello there',\n};\n";
const copiedFromEnglish = "export default {\n    Greeting: 'Hello there',\n};\n";

interface ReportedMessageInterface {
    messageId: unknown;
    line: number;
    column: number;
    message: string;
}

/*
 * Lays the files on disk, because the rule finds the English sibling on disk, and lints the subject through
 * the plugin consumers load. Returns the rule's findings.
 */
function reportedMessages(files: Record<string, string>, subjectRelativePath: string): ReportedMessageInterface[] {
    const directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-untranslated-'));
    try {
        for(const [relativePath, contents] of Object.entries(files)) {
            const fullPath = NodePath.join(directory, relativePath);
            NodeFileSystem.mkdirSync(NodePath.dirname(fullPath), { recursive: true });
            NodeFileSystem.writeFileSync(fullPath, contents);
        }
        const linter = new TypeScriptEsLintUtilities.Linter({ configType: 'flat', cwd: directory });
        const subjectPath = NodePath.join(directory, subjectRelativePath);
        const messages = linter.verify(
            NodeFileSystem.readFileSync(subjectPath, 'utf8'),
            [
                {
                    files: ['**/*.ts'],
                    languageOptions: { parser: TypeScriptEsLint.parser },
                    plugins: { nexus: NexusJavaScriptAndTypeScriptPlugins.nexus },
                    rules: { 'nexus/localization-no-untranslated-value': 'error' },
                },
            ],
            subjectPath,
        );
        assert.deepEqual(
            messages.filter(function(message) {
                return message.ruleId !== 'nexus/localization-no-untranslated-value';
            }),
            [],
            'the subject did not parse or was not linted, so this row proves nothing',
        );
        return messages.map(function(message): ReportedMessageInterface {
            return {
                // Read through `in`, because typescript-eslint's message type leaves out the id ESLint sets on it
                messageId: 'messageId' in message ? message.messageId : undefined,
                line: message.line,
                column: message.column,
                message: message.message,
            };
        });
    }
    finally {
        NodeFileSystem.rmSync(directory, { recursive: true, force: true });
    }
}

// The message ids alone, for the rows that only care what was reported
function reportedMessageIds(files: Record<string, string>, subjectRelativePath: string): unknown[] {
    return reportedMessages(files, subjectRelativePath).map(function(reported) {
        return reported.messageId;
    });
}

// A set with no English table reports once, at the file's start, naming both siblings it looked for, and
// compares nothing: the copied content would add identicalToSource if it did (#techtr1, cohere's
// localization_no_untranslated_value_test.go)
const missingSiblingRows: { name: string; files: Record<string, string>; subject: string }[] = [
    {
        name: 'a set with no English table',
        files: { 'translations/es.ts': copiedFromEnglish },
        subject: 'translations/es.ts',
    },
    {
        name: 'a misnamed English table',
        files: { 'translations/english.ts': englishTranslations, 'translations/es.ts': copiedFromEnglish },
        subject: 'translations/es.ts',
    },
    {
        name: 'English only in a sibling set',
        files: { 'translations/account/en.ts': englishTranslations, 'translations/support/es.ts': copiedFromEnglish },
        subject: 'translations/support/es.ts',
    },
    {
        name: 'an underscore set with no English table',
        files: { '_translations/fr.ts': copiedFromEnglish },
        subject: '_translations/fr.ts',
    },
];

for(const row of missingSiblingRows) {
    void test(`localization-no-untranslated-value reports ${row.name}`, function() {
        const reported = reportedMessages(row.files, row.subject);
        assert.deepEqual(
            reported.map(function(message) {
                return [message.messageId, message.line, message.column];
            }),
            [['missingEnglishSibling', 1, 1]],
        );
        assert.match(reported[0]?.message ?? '', /neither en\.ts nor en\.a is in its directory/u);
    });
}

// A full set compares, and an Adamic set's en.a counts as the English table being there, as in cohere
void test('localization-no-untranslated-value compares a full set', function() {
    assert.deepEqual(
        reportedMessageIds(
            { 'translations/en.ts': englishTranslations, 'translations/es.ts': copiedFromEnglish },
            'translations/es.ts',
        ),
        ['identicalToSource'],
    );
    assert.deepEqual(
        reportedMessageIds(
            {
                'translations/en.ts': englishTranslations,
                'translations/es.ts': "export default {\n    Greeting: 'Hola que tal',\n};\n",
            },
            'translations/es.ts',
        ),
        [],
    );
});

void test('localization-no-untranslated-value does not call a set with en.a missing its English', function() {
    assert.deepEqual(
        reportedMessageIds(
            { 'translations/en.a': englishTranslations, 'translations/es.ts': copiedFromEnglish },
            'translations/es.ts',
        ),
        [],
    );
});

// A helper in a set is not locale data, so it misses no English and copies none, with or without en.ts beside
// it; Structure kept a TranslationTemplate.ts type brand here (#xt9hkse, cohere's
// TestLocalizationNoUntranslatedValueLeavesAHelperInASetQuiet)
for(const helperName of [
    'TranslationTemplate.ts',
    'locales.ts',
    'AccountTranslations.ts',
    'AccountInterface.ts',
    'helpers.ts',
]) {
    void test(`localization-no-untranslated-value leaves the helper ${helperName} quiet in a set`, function() {
        const subject = `translations/${helperName}`;
        assert.deepEqual(reportedMessageIds({ [subject]: copiedFromEnglish }, subject), []);
        assert.deepEqual(
            reportedMessageIds({ 'translations/en.ts': englishTranslations, [subject]: copiedFromEnglish }, subject),
            [],
        );
    });
}

// A locale code with a region or script subtag is still a locale: zh-TW is in our sets, pt-BR and zh_Hant are
// the other spellings, and ckb is a three-letter code
for(const localeCode of ['zh-TW', 'pt-BR', 'zh_Hant', 'ckb']) {
    void test(`localization-no-untranslated-value recognizes ${localeCode}`, function() {
        const subject = `translations/${localeCode}.ts`;
        assert.deepEqual(
            reportedMessageIds({ 'translations/en.ts': englishTranslations, [subject]: copiedFromEnglish }, subject),
            ['identicalToSource'],
        );
        assert.deepEqual(reportedMessageIds({ [subject]: copiedFromEnglish }, subject), ['missingEnglishSibling']);
    });
}

// A file named like a locale outside a translations directory is ordinary code, so it stays quiet; the
// control above (a set with no English table) proves the same content reports inside one
for(const relativePath of ['source/fr.ts', 'translations-archive/fr.ts', 'locales/fr.ts', 'translations/index.ts']) {
    void test(`localization-no-untranslated-value leaves ${relativePath} quiet`, function() {
        assert.deepEqual(reportedMessageIds({ [relativePath]: copiedFromEnglish }, relativePath), []);
    });
}
