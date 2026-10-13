/*
 * LintEngineParity — whether cohere and ESLint run the same rules, at the same severity, with the same
 * options, on a file.
 *
 * Each tier holds its house rulings twice: once in a cohere settings file and once in an ESLint
 * configuration. Nothing compared the two, so a ruling changed in one engine drifted from the other
 * silently, the same failure the tiers were built to end between projects (#mnmx9s4). This compares
 * what each engine resolved for a file, rule by rule, rather than the files of configuration, because
 * a rule's setting is decided by the whole chain of tiers, overrides and twin spellings, and only the
 * resolvers know the answer.
 *
 * # Options are compared after ESLint's defaults, on both sides
 *
 * ESLint fills each rule's `meta.defaultOptions` into what it resolves, so `eqeqeq: "error"` prints as
 * `[2, "always"]`, while cohere prints the options its settings wrote. Compared raw, 47 rules on ahra
 * differed that agreed. So cohere's settings are handed to ESLint's own config machinery, with ESLint's
 * own plugins, and compared as ESLint normalizes them: the defaults are applied by the same code on
 * both sides, and cohere's options are checked against each rule's schema while they are at it.
 *
 * # A difference is fixed, or its tier states why
 *
 * A rule only one engine implements cannot be made to agree, so the tier says why it differs, in a
 * table its ESLint configuration exports (ruled by @system_cohere, 2026-10-02). Every other difference
 * is settled by deciding which side is right. A stated reason that no longer matches a difference is
 * reported too, so the table cannot outlive what it explains.
 *
 * # Settings a plugin reads are compared where each engine keeps them
 *
 * A rule can decide with more than its options: eslint-plugin-boundaries reads its elements from
 * `settings`, and cohere's port of it carries them in the rule's options (see
 * `cohereOptionsCarryingEslintSettings`). Those values are lifted out of cohere's options and compared
 * with ESLint's resolved settings, so the rule agrees only when both its options and what it decides
 * with agree.
 *
 * # A directive must name the rule ESLint runs
 *
 * ESLint matches a disable directive by exact rule id, so where a Nexus twin replaces a core rule, a
 * directive naming the core id silences nothing in ESLint and the twin fires. cohere honors both
 * spellings, the twin's through its plugin-qualified suffix match and the core one because outside users
 * run core rules with no Nexus, so cohere alone cannot see the mismatch (#004vj72). This can: each file's
 * directives are read, and one naming a twinned rule's core id while ESLint runs the twin is reported
 * with the twin id to write.
 */

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Third-party
import { ESLint } from 'eslint';
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { parseJson, stringifyJsonWithSortedKeys } from '@nexus/source/structured-text/json/Json';
import { isObjectRecord, isString } from '@nexus/source/validation/Guard';
import { Schema } from '@nexus/source/validation/schema/Schema';

// Dependencies - Types
import type { Linter } from 'eslint';

// How the two engines differ on one rule.
export type LintEngineDifferenceKindType =
    // Both engines have the rule and run it at different severities, one of them possibly off.
    | 'Severity'
    // Same severity, different options after ESLint's defaults are applied to both.
    | 'Options'
    // Cohere runs a rule ESLint has and does not enable.
    | 'EslintDoesNotEnable'
    // Cohere runs a rule ESLint has no implementation of.
    | 'EslintHasNoImplementation'
    // ESLint runs a rule cohere has no implementation of.
    | 'CohereHasNoImplementation'
    // Cohere's options for a rule fail that rule's schema in ESLint, so they cannot be compared.
    | 'CohereOptionsRejectedByEslint'
    // Same severity and options, different plugin settings the rule decides with: ESLint's from
    // `settings`, cohere's from the options that carry them.
    | 'Settings'
    // ESLint runs a core rule beside the twin that is paired to replace it (see eslintTwinOfCohereRule).
    | 'EslintRunsTheOriginalBesideItsTwin';

// One rule the engines disagree on, with each engine's resolved entry: `[severity, ...options]`.
export interface LintEngineRuleDifferenceInterface {
    ruleName: string;
    kind: LintEngineDifferenceKindType;
    eslint: unknown[] | undefined;
    // Without the options that carry plugin settings, which `settings` holds.
    cohere: unknown[] | undefined;
    // The plugin settings the rule decides with on each side, for a rule that reads any.
    settings: { eslint: RuleSettingsType; cohere: RuleSettingsType } | undefined;
    // ESLint's own message, when it rejected cohere's options for the rule.
    rejection: string | undefined;
    // The tier's stated reason, when one is.
    reason: string | undefined;
}

/*
 * Why the engines differ on a rule. A string holds for every file. A reason scoped by `files` (globs,
 * relative to the project root) holds only for files they match: ESLint's JavaScript-only core rules
 * differ on a .js file and agree on a .ts one, so an unscoped reason for them would read as stale on
 * every TypeScript-only run, and one that never went stale would excuse a TypeScript difference too.
 */
export type LintEngineDifferenceReasonType = string | { files: string[]; reason: string };

const scopedDifferenceReasonSchema = Schema.object({ files: Schema.array(Schema.string()), reason: Schema.string() });

// Whether a value read from a configuration module is a reason in either form.
export function isLintEngineDifferenceReason(value: unknown): value is LintEngineDifferenceReasonType {
    return isString(value) || scopedDifferenceReasonSchema.check(value);
}

// What the comparison found for one file.
export interface LintEngineFileParityInterface {
    filePath: string;
    agreeingRuleCount: number;
    differences: LintEngineRuleDifferenceInterface[];
    // Directives naming a twinned rule's core id where ESLint runs the twin, so ESLint ignores them.
    directivesNamingTheCoreRule: LintEngineTwinDirectiveInterface[];
}

// A directive that names a twinned rule's core id where ESLint runs the twin, and the id to write.
export interface LintEngineTwinDirectiveInterface {
    // One-based.
    line: number;
    named: string;
    twin: string;
}

export interface LintEngineParityOptionsInterface {
    projectRoot: string;
    // The ESLint flat configuration, relative to the project root.
    eslintConfigurationPath: string;
    cohereBinaryPath: string;
    // Cohere's lint settings, relative to the project root. Cohere's own default when absent.
    cohereConfigurationPath?: string;
    filePaths: string[];
    // Rule name to why the engines differ on it, from the tiers' ESLint configurations.
    statedReasons: Record<string, LintEngineDifferenceReasonType>;
}

export interface LintEngineParityInterface {
    files: LintEngineFileParityInterface[];
    // Stated reasons this run shows are not needed: an unscoped one no file differs on, or a scoped one
    // that a file in its scope agrees on.
    unusedReasons: string[];
}

// A resolved rule entry. Both engines print `[severity, ...options]`, ESLint with a numeric severity.
type ResolvedRulesType = Record<string, unknown[]>;

// The plugin settings one rule decides with, by ESLint's settings key.
type RuleSettingsType = Record<string, unknown>;

// The fields of ESLint's resolved configuration read here; `calculateConfigForFile` is typed `any`.
const eslintResolvedConfigurationSchema = Schema.object({
    rules: Schema.record(Schema.array(Schema.unknown())),
    plugins: Schema.record(Schema.record(Schema.unknown())),
    settings: Schema.record(Schema.unknown()).optional(),
});

/*
 * The rules whose ESLint plugin reads settings that cohere's port takes in the rule's options instead:
 * every ESLint settings key under `settingsPrefix` is what the rule decides with, and
 * `optionForSettingsKey` names the option of cohere's that carries each one cohere has.
 *
 * eslint-plugin-boundaries reads its elements from `settings["boundaries/elements"]`. Cohere's
 * configuration has no plugin settings, its overrides carry rules alone, so its port takes them as the
 * rule's `elements` option, which ESLint's schema refuses. Until this table, that refusal was the
 * rule's whole comparison, passed on a stated reason, and the elements on neither side were read.
 *
 * Comparing the two places the same values live was chosen over teaching cohere to read plugin
 * settings the way ESLint does. That would give cohere's configuration a `settings` key its overrides
 * merge, carry it through the port and `--print-config`, and rewrite each tier that enables the rule,
 * for one rule in one project, and the comparison it leads to is this one: the same values, in the
 * same order, read from the same resolvers.
 *
 * Every key under the prefix is compared, not only the ones cohere carries, so a setting ESLint is
 * given that the port has no option for (`boundaries/include`, say) differs by name rather than going
 * unread. `import/resolver`, which the plugin also reads, is not under the prefix and is not compared:
 * cohere resolves an import through the program's own module resolution, which no setting changes.
 */
const cohereOptionsCarryingEslintSettings: Record<
    string,
    { settingsPrefix: string; optionForSettingsKey: Record<string, string> }
> = {
    'boundaries/dependencies': {
        settingsPrefix: 'boundaries/',
        optionForSettingsKey: { 'boundaries/elements': 'elements' },
    },
};

const coherePrintedConfigurationSchema = Schema.object({ rules: Schema.record(Schema.array(Schema.unknown())) });

// ESLint's name for the plugin holding its core rules, which `plugins` may not be configured with.
const eslintCorePluginName = '@';

// A rule name no engine registers, planted to prove the comparison can see a rule only cohere runs.
const plantedRuleName = 'nexus/lint-engine-parity-planted';

/*
 * A resolved entry's severity as a number: 0 off, 1 warn, 2 error.
 *
 * Both engines print numbers today. The string spellings are read too, because a resolver that one
 * day prints `"error"` would otherwise compare unequal to `2` and report a difference that is not one.
 */
function severityOf(entry: unknown[] | undefined): number {
    const severity = entry?.[0];
    if(severity === 'error') return 2;
    if(severity === 'warn') return 1;
    if(typeof severity === 'number') return severity;
    return 0;
}

// The same severity in the type ESLint's configuration takes.
function eslintSeverityOf(entry: unknown[] | undefined): Linter.Severity {
    const severity = severityOf(entry);
    return severity === 2 ? 2 : severity === 1 ? 1 : 0;
}

function optionsOf(entry: unknown[] | undefined): string {
    return stringifyJsonWithSortedKeys(entry?.slice(1) ?? []);
}

/*
 * Settings compared as values: key order and whitespace do not count, and an array's order does,
 * since eslint-plugin-boundaries gives a file to the first element whose pattern matches it.
 */
function settingsOf(settings: RuleSettingsType | undefined): string {
    return stringifyJsonWithSortedKeys(settings ?? {});
}

// The settings each rule that reads them decides with in ESLint: every resolved key under its prefix.
function eslintRuleSettingsOf(settings: Record<string, unknown> | undefined): Record<string, RuleSettingsType> {
    return Object.fromEntries(
        Object.entries(cohereOptionsCarryingEslintSettings).map(function([ruleName, carried]) {
            const ruleSettings = Object.entries(settings ?? {}).filter(function([settingsKey]) {
                return settingsKey.startsWith(carried.settingsPrefix);
            });
            return [ruleName, Object.fromEntries(ruleSettings)];
        }),
    );
}

/*
 * Cohere's entries with the options that carry plugin settings lifted out, and the settings they carried.
 *
 * The entries are what ESLint's schema judges and what is compared as options; the settings are
 * compared with ESLint's. A carried option sits in the rule's first options object, where the port
 * reads it. One cohere does not write is absent from its settings, so ESLint holding that key reads
 * as a difference rather than as agreement.
 */
function liftCohereCarriedSettings(cohereRules: ResolvedRulesType): {
    rules: ResolvedRulesType;
    settings: Record<string, RuleSettingsType>;
} {
    const rules: ResolvedRulesType = { ...cohereRules };
    const settings: Record<string, RuleSettingsType> = {};

    for(const [ruleName, carried] of Object.entries(cohereOptionsCarryingEslintSettings)) {
        const [severity, firstOption, ...otherOptions] = cohereRules[ruleName] ?? [];
        if(!isObjectRecord(firstOption)) {
            settings[ruleName] = {};
            continue;
        }
        const carriedOptionNames = Object.values(carried.optionForSettingsKey);
        const remainingOptions = Object.entries(firstOption).filter(function([optionName]) {
            return !carriedOptionNames.includes(optionName);
        });
        const carriedSettings = Object.entries(carried.optionForSettingsKey)
            .filter(function([, optionName]) {
                return Object.hasOwn(firstOption, optionName);
            })
            .map(function([settingsKey, optionName]): [string, unknown] {
                return [settingsKey, firstOption[optionName]];
            });
        rules[ruleName] = [severity, Object.fromEntries(remainingOptions), ...otherOptions];
        settings[ruleName] = Object.fromEntries(carriedSettings);
    }

    return { rules, settings };
}

/*
 * An ESLint `files` pattern matching exactly one file: its path relative to the project root, with every
 * character a glob gives meaning to escaped. Unescaped, a path does not match itself when it holds one,
 * as a Next.js route's `[entityKey]` (a character class) or `(group)` does. ESLint matches with
 * minimatch, which reads a backslash-escaped character literally, braces included.
 */
export function filesPatternForExactlyTheFile(projectRoot: string, filePath: string): string {
    return NodePath.relative(projectRoot, filePath).replace(/[\\*?[\](){}!+@]/g, '\\$&');
}

/*
 * The plugin that would hold a rule, and the rule's name inside it.
 *
 * A rule name is the plugin's configured name, a slash, then the rule, and a plugin's name can hold a
 * slash of its own (`@next/next`, `@eslint-community/eslint-comments`), so the longest configured
 * name that prefixes the rule wins. A name with no configured prefix is a core rule.
 */
function eslintPluginRuleOf(
    ruleName: string,
    plugins: Record<string, Record<string, unknown>>,
): { pluginName: string; pluginRuleName: string } {
    const pluginNames = Object.keys(plugins)
        .filter(function(pluginName) {
            return pluginName !== eslintCorePluginName && ruleName.startsWith(`${pluginName}/`);
        })
        .sort(function(first, second) {
            return second.length - first.length;
        });
    const [pluginName] = pluginNames;
    if(pluginName === undefined) {
        return { pluginName: eslintCorePluginName, pluginRuleName: ruleName };
    }
    return { pluginName, pluginRuleName: ruleName.slice(pluginName.length + 1) };
}

// Whether ESLint, configured with these plugins, has an implementation of the rule.
function eslintImplements(ruleName: string, plugins: Record<string, Record<string, unknown>>): boolean {
    const pluginRule = eslintPluginRuleOf(ruleName, plugins);
    const pluginRules = plugins[pluginRule.pluginName]?.rules;
    return isObjectRecord(pluginRules) && pluginRules[pluginRule.pluginRuleName] !== undefined;
}

// Runs cohere and returns what it printed, or throws naming the command.
function runCohere(options: LintEngineParityOptionsInterface, cohereArguments: string[]): string {
    const environment = { ...process.env };
    /*
     * The cohere dispatcher honors `COHERE_BINARY` too, so handing it down while spawning the binary it
     * names makes the dispatcher resolve to itself and exec in a loop. The binary is already chosen.
     */
    delete environment.COHERE_BINARY;

    const result = NodeChildProcess.spawnSync(options.cohereBinaryPath, cohereArguments, {
        cwd: options.projectRoot,
        encoding: 'utf8',
        env: environment,
        maxBuffer: 64 * 1024 * 1024,
    });
    if(result.status !== 0) {
        throw new Error(`cohere ${cohereArguments.join(' ')} exited ${result.status ?? 'by signal'}: ${result.stderr}`);
    }
    return result.stdout;
}

/*
 * Every rule cohere implements, from `cohere --rules`.
 *
 * Needed because `--print-config` leaves out a rule nobody configured, as ESLint's does, so a rule
 * absent from it may be one cohere has and leaves off. Only the registry tells that apart from one
 * cohere does not have. An empty registry is a failed read, not a cohere with no rules.
 */
function readCohereRegisteredRules(options: LintEngineParityOptionsInterface): Set<string> {
    const registered = new Set(
        runCohere(options, ['--rules'])
            .split('\n')
            .map(function(line) {
                return line.trim();
            })
            .filter(function(line) {
                return line !== '';
            }),
    );
    if(registered.size === 0) {
        throw new Error('cohere --rules printed no rules, so nothing can be said about what cohere implements.');
    }
    return registered;
}

// What cohere resolved for a file, read from `cohere --print-config`.
function readCohereResolvedRules(options: LintEngineParityOptionsInterface, filePath: string): ResolvedRulesType {
    const output = runCohere(options, [
        ...(options.cohereConfigurationPath === undefined ? [] : ['--lint-config', options.cohereConfigurationPath]),
        '--print-config',
        filePath,
    ]);

    const parsed = parseJson(output, `cohere --print-config ${filePath}`, coherePrintedConfigurationSchema);
    if(parsed.outcome === 'Invalid') {
        throw new Error(parsed.message);
    }
    return parsed.value.rules;
}

/*
 * ESLint's message when it rejected a rule's options, and rethrows anything else.
 *
 * ESLint names a schema failure `Key "rules": Key "<rule>": ...`. Any other failure means the
 * normalizing configuration itself is broken, and reading that as "cohere's options are wrong" turned
 * one plumbing error into 380 confident findings the first time this ran.
 */
function schemaRejectionMessage(error: unknown): string {
    if(!(error instanceof Error) || !error.message.startsWith('Key "rules": Key "')) {
        throw error;
    }
    return error.message;
}

/*
 * Cohere's entries for the rules ESLint implements, normalized by ESLint as its own would be.
 *
 * A second ESLint is configured with nothing but the first one's plugins and cohere's rules, and asked
 * what it resolved. That applies each rule's default options exactly as ESLint applies them to its own
 * configuration, and validates cohere's options against each rule's schema. A rule whose options fail
 * the schema is returned separately rather than thrown, so one bad option names itself instead of
 * hiding every other comparison behind it.
 */
async function normalizeCohereRulesThroughEslint(
    options: LintEngineParityOptionsInterface,
    filePath: string,
    cohereRules: ResolvedRulesType,
    plugins: Record<string, Record<string, unknown>>,
): Promise<{ normalized: ResolvedRulesType; rejected: Map<string, string> }> {
    const pluginsWithoutCore = Object.fromEntries(
        Object.entries(plugins).filter(function([pluginName]) {
            return pluginName !== eslintCorePluginName;
        }),
    );

    const resolve = async function(rules: ResolvedRulesType): Promise<ResolvedRulesType> {
        const eslint = new ESLint({
            cwd: options.projectRoot,
            overrideConfigFile: true,
            /*
             * The file itself as the pattern, escaped (see filesPatternForExactlyTheFile). ESLint treats a
             * pattern ending in `*` as universal, one that never by itself makes a file lintable, so `**`
             * + `/*` here resolved nothing at all.
             */
            overrideConfig: [
                {
                    files: [filesPatternForExactlyTheFile(options.projectRoot, filePath)],
                    plugins: pluginsWithoutCore,
                    rules: Object.fromEntries(
                        Object.entries(rules).map(function([ruleName, entry]): [string, Linter.RuleEntry] {
                            return [ruleName, [eslintSeverityOf(entry), ...entry.slice(1)]];
                        }),
                    ),
                },
            ],
        });
        const resolvedConfiguration: unknown = await eslint.calculateConfigForFile(filePath);
        if(!eslintResolvedConfigurationSchema.check(resolvedConfiguration)) {
            throw new Error(`ESLint resolved no configuration for ${filePath} from cohere's rules`);
        }
        return resolvedConfiguration.rules;
    };

    const implemented: ResolvedRulesType = Object.fromEntries(
        Object.entries(cohereRules).filter(function([ruleName]) {
            return eslintImplements(ruleName, plugins);
        }),
    );

    /*
     * Every rule handed in comes back, normalized or rejected. A configuration that resolved nothing
     * returned an empty set once, and every comparison against it read as cohere configuring no options.
     */
    const accountedFor = function(result: { normalized: ResolvedRulesType; rejected: Map<string, string> }) {
        const missing = Object.keys(implemented).filter(function(ruleName) {
            return !(ruleName in result.normalized) && !result.rejected.has(ruleName);
        });
        if(missing.length > 0) {
            throw new Error(
                `ESLint normalized ${Object.keys(implemented).length - missing.length} of cohere's ` +
                    `${Object.keys(implemented).length} rules for ${filePath}; ${missing[0]} and others came back with nothing.`,
            );
        }
        return result;
    };

    try {
        return accountedFor({ normalized: await resolve(implemented), rejected: new Map() });
    }
    catch(error) {
        schemaRejectionMessage(error);
        // Some rule's options failed its schema. Resolve each rule alone to find which.
        const ruleResults = await Promise.all(
            Object.entries(implemented).map(async function([ruleName, entry]) {
                try {
                    return { ruleName, normalized: await resolve({ [ruleName]: entry }), rejection: undefined };
                }
                catch(ruleError) {
                    return { ruleName, normalized: undefined, rejection: schemaRejectionMessage(ruleError) };
                }
            }),
        );
        const normalized: ResolvedRulesType = {};
        const rejected = new Map<string, string>();
        for(const ruleResult of ruleResults) {
            if(ruleResult.rejection !== undefined) rejected.set(ruleResult.ruleName, ruleResult.rejection);
            else Object.assign(normalized, ruleResult.normalized);
        }
        return accountedFor({ normalized, rejected });
    }
}

/*
 * cohere's rules that ESLint runs under a twin's name, each pair named once.
 *
 * A twin is a core rule taught a ruling cohere makes. ESLint cannot replace a core rule in place, since a
 * plugin cannot register a bare name, so the twin lives in the nexus plugin and the core rule is turned off
 * beside it. Without the pair the check would read the core rule as off in ESLint and the twin as a rule
 * cohere lacks. With it, the twin's entry is compared as ESLint's entry for cohere's rule, so the rule still
 * differs if the twin is off or its options differ, and ESLint enabling the core rule as well is a
 * difference of its own: the ruling would then be undone on the ESLint side.
 *
 * One named pair per rule, never a pattern: a rename on either side has to be written here to agree.
 */
const eslintTwinOfCohereRule: Record<string, string> = {
    // nexus/require-await carries cohere's promise-contract exemption (RequireAwaitRule.ts, #cn8sthd)
    'require-await': 'nexus/require-await',
    // nexus/max-classes-per-file leaves a class declared inside a function out of the count (MaxClassesPerFileRule.ts)
    'max-classes-per-file': 'nexus/max-classes-per-file',
    // nexus/logical-assignment-operators is silent inside a compiled React function (LogicalAssignmentOperatorsRule.ts)
    'logical-assignment-operators': 'nexus/logical-assignment-operators',
    // nexus/no-use-before-define exempts an unorderable cycle that cannot run early (NoUseBeforeDefineRule.ts)
    'no-use-before-define': 'nexus/no-use-before-define',
    // nexus/no-implicit-coercion skips a value the checker proves already has the target type (NoImplicitCoercionRule.ts)
    'no-implicit-coercion': 'nexus/no-implicit-coercion',
};

// The rules a disable or enable directive names, by ESLint's grammar, or null for a comment that is not one.
// A bare `eslint-disable` or `eslint-enable` counts only in a block comment, as ESLint reads it, and a
// description after ` -- ` is not a rule.
function directiveRuleNames(comment: string, isBlock: boolean): string[] | null {
    const match = /^\s*eslint-(disable-next-line|disable-line|disable|enable)(?=\s|$)([\s\S]*)$/.exec(comment);
    if(!match) return null;
    if(!isBlock && (match[1] === 'disable' || match[1] === 'enable')) return null;
    const ruleText = (match[2] ?? '').split(/\s--\s/)[0] ?? '';
    return ruleText
        .split(',')
        .map(function(ruleName) {
            return ruleName.trim();
        })
        .filter(function(ruleName) {
            return ruleName !== '';
        });
}

// Every comment in a file, read by TypeScript's parser rather than by pattern, so a `//` inside a string
// or a template is not one. Each child is visited, tokens included, because a comment inside an empty
// block belongs to the closing brace's trivia and no node's.
function commentsOf(
    filePath: string,
    sourceText: string,
): { position: number; line: number; text: string; isBlock: boolean }[] {
    const extension = NodePath.extname(filePath).toLowerCase();
    const scriptKind =
        extension === '.tsx'
            ? TypeScript.ScriptKind.TSX
            : extension === '.jsx'
              ? TypeScript.ScriptKind.JSX
              : extension === '.ts' || extension === '.mts' || extension === '.cts'
                ? TypeScript.ScriptKind.TS
                : TypeScript.ScriptKind.JS;
    const sourceFile = TypeScript.createSourceFile(
        filePath,
        sourceText,
        TypeScript.ScriptTarget.Latest,
        true,
        scriptKind,
    );
    const comments = new Map<number, { position: number; line: number; text: string; isBlock: boolean }>();
    function collect(ranges: readonly TypeScript.CommentRange[] | undefined): void {
        for(const range of ranges ?? []) {
            comments.set(range.pos, {
                position: range.pos,
                line: sourceFile.getLineAndCharacterOfPosition(range.pos).line + 1,
                text: sourceText.slice(
                    range.pos + 2,
                    range.kind === TypeScript.SyntaxKind.MultiLineCommentTrivia ? range.end - 2 : range.end,
                ),
                isBlock: range.kind === TypeScript.SyntaxKind.MultiLineCommentTrivia,
            });
        }
    }
    const pending: TypeScript.Node[] = [sourceFile];
    for(let node = pending.pop(); node; node = pending.pop()) {
        collect(TypeScript.getLeadingCommentRanges(sourceText, node.pos));
        collect(TypeScript.getTrailingCommentRanges(sourceText, node.end));
        pending.push(...node.getChildren(sourceFile));
    }
    return [...comments.values()].sort(function(first, second) {
        return first.position - second.position;
    });
}

/*
 * The directives in a file that name a twinned rule's core id while ESLint's resolved rules for the file
 * run the twin. ESLint ignores each of them, so the twin fires where the author meant to silence it.
 */
export function findDirectivesNamingTheCoreRule(
    filePath: string,
    sourceText: string,
    eslintRules: ResolvedRulesType,
): LintEngineTwinDirectiveInterface[] {
    const found: LintEngineTwinDirectiveInterface[] = [];
    for(const comment of commentsOf(filePath, sourceText)) {
        const ruleNames = directiveRuleNames(comment.text, comment.isBlock);
        if(ruleNames === null) continue;
        for(const named of ruleNames) {
            const twin = eslintTwinOfCohereRule[named];
            if(twin === undefined || severityOf(eslintRules[twin]) === 0) continue;
            found.push({
                line: comment.line,
                named,
                twin,
            });
        }
    }
    return found;
}

/*
 * ESLint's resolved rules with each twin's entry read as the entry for the cohere rule it pairs with, and a
 * difference for each core rule ESLint still enables beside its twin.
 */
export function pairEslintTwins(eslintRules: ResolvedRulesType): {
    rules: ResolvedRulesType;
    differences: LintEngineRuleDifferenceInterface[];
} {
    const rules: ResolvedRulesType = { ...eslintRules };
    const differences: LintEngineRuleDifferenceInterface[] = [];
    for(const [cohereRuleName, twinRuleName] of Object.entries(eslintTwinOfCohereRule)) {
        const original = eslintRules[cohereRuleName];
        const twin = eslintRules[twinRuleName];
        delete rules[twinRuleName];
        if(severityOf(original) !== 0) {
            differences.push({
                ruleName: cohereRuleName,
                kind: 'EslintRunsTheOriginalBesideItsTwin',
                eslint: original,
                cohere: undefined,
                settings: undefined,
                rejection: undefined,
                reason: undefined,
            });
            continue;
        }
        if(twin === undefined) delete rules[cohereRuleName];
        else rules[cohereRuleName] = twin;
    }
    return { rules, differences };
}

/*
 * The differences between two resolved rule sets, before any stated reason is applied.
 *
 * Pure, so the run can prove it on planted input before trusting its verdict (see
 * `assertComparisonSeesPlantedDifferences`). A rule absent from a side is off on that side, which is
 * how both engines treat a rule nobody configured. `cohereRules` are cohere's entries with the options
 * that carry plugin settings lifted out into `cohereSettings` (see `liftCohereCarriedSettings`).
 */
function compareResolvedRules(
    eslintRules: ResolvedRulesType,
    cohereRules: ResolvedRulesType,
    normalizedCohereRules: ResolvedRulesType,
    rejectedCohereRules: Map<string, string>,
    eslintSettings: Record<string, RuleSettingsType>,
    cohereSettings: Record<string, RuleSettingsType>,
    plugins: Record<string, Record<string, unknown>>,
    cohereRegisteredRules: Set<string>,
): { agreeingRuleCount: number; differences: LintEngineRuleDifferenceInterface[] } {
    const ruleNames = [...new Set([...Object.keys(eslintRules), ...Object.keys(cohereRules)])].sort();
    const differences: LintEngineRuleDifferenceInterface[] = [];
    let agreeingRuleCount = 0;

    for(const ruleName of ruleNames) {
        const eslint = eslintRules[ruleName];
        const cohere = cohereRules[ruleName];
        const eslintSeverity = severityOf(eslint);
        const cohereSeverity = severityOf(cohere);
        const difference = function(kind: LintEngineDifferenceKindType): void {
            differences.push({
                ruleName,
                kind,
                eslint,
                cohere,
                settings: Object.hasOwn(cohereOptionsCarryingEslintSettings, ruleName)
                    ? { eslint: eslintSettings[ruleName] ?? {}, cohere: cohereSettings[ruleName] ?? {} }
                    : undefined,
                rejection: rejectedCohereRules.get(ruleName),
                reason: undefined,
            });
        };

        if(eslintSeverity === 0 && cohereSeverity === 0) {
            agreeingRuleCount++;
        }
        else if(!cohereRegisteredRules.has(ruleName)) {
            difference('CohereHasNoImplementation');
        }
        else if(!eslintImplements(ruleName, plugins)) {
            difference('EslintHasNoImplementation');
        }
        else if(rejectedCohereRules.has(ruleName)) {
            difference('CohereOptionsRejectedByEslint');
        }
        else if(eslint === undefined) {
            difference('EslintDoesNotEnable');
        }
        else if(eslintSeverity !== cohereSeverity) {
            difference('Severity');
        }
        else if(optionsOf(eslint) !== optionsOf(normalizedCohereRules[ruleName])) {
            difference('Options');
        }
        else if(settingsOf(eslintSettings[ruleName]) !== settingsOf(cohereSettings[ruleName])) {
            difference('Settings');
        }
        else {
            agreeingRuleCount++;
        }
    }

    return { agreeingRuleCount, differences };
}

/*
 * Proves the comparison can see each kind of difference on this file's real input, and invents none,
 * or throws.
 *
 * A comparison that reports agreement is only evidence if it could have reported otherwise. Every run
 * plants three differences into copies of the real resolved sets (a severity flipped, an option added,
 * a rule only cohere runs) and requires each to come back named with the right kind. A change that
 * blinded the comparison to one of them would otherwise read as perfect parity, on every project, for
 * as long as nobody looked. On a file where a rule that reads plugin settings agrees, a fourth is
 * planted, a settings key only cohere carries; a file with no such rule has no settings to blind.
 *
 * The other direction is checked too: ESLint's rules compared with themselves must agree completely.
 * Without it, a comparison that reported every rule would pass the plants and look thorough.
 */
function assertComparisonSeesPlantedDifferences(
    filePath: string,
    eslintRules: ResolvedRulesType,
    cohereRules: ResolvedRulesType,
    normalizedCohereRules: ResolvedRulesType,
    eslintSettings: Record<string, RuleSettingsType>,
    cohereSettings: Record<string, RuleSettingsType>,
    plugins: Record<string, Record<string, unknown>>,
    cohereRegisteredRules: Set<string>,
): void {
    const selfComparison = compareResolvedRules(
        eslintRules,
        eslintRules,
        eslintRules,
        new Map(),
        eslintSettings,
        eslintSettings,
        plugins,
        new Set(Object.keys(eslintRules)),
    );
    if(selfComparison.differences.length > 0) {
        throw new Error(
            `${filePath}: ESLint's rules compared with themselves report ${selfComparison.differences.length} ` +
                `differences (the first is ${selfComparison.differences[0]?.ruleName}), so the comparison ` +
                'invents differences and its verdict means nothing.',
        );
    }

    // Rules both engines run with the same severity and options, to plant into.
    const agreeingOnRules = Object.keys(eslintRules).filter(function(ruleName) {
        return (
            severityOf(eslintRules[ruleName]) !== 0 &&
            severityOf(eslintRules[ruleName]) === severityOf(cohereRules[ruleName]) &&
            optionsOf(eslintRules[ruleName]) === optionsOf(normalizedCohereRules[ruleName])
        );
    });
    // A rule that reads plugin settings and agrees on them too, chosen first so no other plant takes it.
    const settingsPlant = agreeingOnRules.find(function(ruleName) {
        return (
            Object.hasOwn(cohereOptionsCarryingEslintSettings, ruleName) &&
            settingsOf(eslintSettings[ruleName]) === settingsOf(cohereSettings[ruleName])
        );
    });
    const [severityPlant, optionsPlant] = agreeingOnRules.filter(function(ruleName) {
        return ruleName !== settingsPlant;
    });
    if(severityPlant === undefined || optionsPlant === undefined) {
        throw new Error(
            `${filePath}: fewer than two rules agree, so the comparison cannot be proved on this file. ` +
                'Either the engines resolved almost nothing, or they agree on almost nothing; both need reading.',
        );
    }

    const plantedSeverityEntry: unknown[] = [severityOf(cohereRules[severityPlant]) === 2 ? 1 : 2];
    const plantedEslintRules = {
        ...eslintRules,
        [optionsPlant]: [...(eslintRules[optionsPlant] ?? []), { planted: true }],
    };
    const plantedCohereRules = { ...cohereRules, [severityPlant]: plantedSeverityEntry, [plantedRuleName]: [2] };
    const plantedNormalizedRules = { ...normalizedCohereRules, [severityPlant]: plantedSeverityEntry };
    const plantedCohereSettings =
        settingsPlant === undefined
            ? cohereSettings
            : { ...cohereSettings, [settingsPlant]: { ...cohereSettings[settingsPlant], [plantedRuleName]: true } };

    const planted = compareResolvedRules(
        plantedEslintRules,
        plantedCohereRules,
        plantedNormalizedRules,
        new Map(),
        eslintSettings,
        plantedCohereSettings,
        plugins,
        new Set([...cohereRegisteredRules, plantedRuleName]),
    );
    const expected: [string, LintEngineDifferenceKindType][] = [
        [severityPlant, 'Severity'],
        [optionsPlant, 'Options'],
        [plantedRuleName, 'EslintHasNoImplementation'],
    ];
    if(settingsPlant !== undefined) expected.push([settingsPlant, 'Settings']);
    for(const [ruleName, kind] of expected) {
        const found = planted.differences.some(function(difference) {
            return difference.ruleName === ruleName && difference.kind === kind;
        });
        if(!found) {
            throw new Error(
                `${filePath}: a planted ${kind} difference on ${ruleName} was not reported, so the comparison ` +
                    'is blind to that kind and its verdict means nothing.',
            );
        }
    }
}

/*
 * Sets each difference's reason from the stated table, and returns the reasons this run shows are not
 * needed, sorted.
 *
 * An unscoped reason is needed when any file differs on its rule, as before scoping existed. A scoped
 * one applies only to files its globs match, and is not needed when a file in its scope agrees on the
 * rule: its claim is that every such file differs. A scoped reason with no file of its scope in the
 * run says nothing either way, so it is neither applied nor reported.
 */
export function applyStatedReasons(
    files: LintEngineFileParityInterface[],
    statedReasons: Record<string, LintEngineDifferenceReasonType>,
): string[] {
    const usedReasons = new Set<string>();
    const unusedReasons = new Set<string>();

    for(const [ruleName, stated] of Object.entries(statedReasons)) {
        const scope = typeof stated === 'string' ? undefined : stated.files;
        const reason = typeof stated === 'string' ? stated : stated.reason;
        for(const file of files) {
            const inScope =
                scope === undefined ||
                scope.some(function(glob) {
                    return NodePath.matchesGlob(file.filePath, glob);
                });
            if(!inScope) continue;
            const difference = file.differences.find(function(candidate) {
                return candidate.ruleName === ruleName;
            });
            if(difference !== undefined) {
                difference.reason = reason;
                usedReasons.add(ruleName);
            }
            else if(scope !== undefined) {
                unusedReasons.add(ruleName);
            }
        }
        if(scope === undefined && !usedReasons.has(ruleName)) {
            unusedReasons.add(ruleName);
        }
    }

    return [...unusedReasons].sort();
}

/*
 * Compares what cohere and ESLint resolve for each file.
 *
 * Throws when either engine cannot resolve a file, or when ESLint ignores it, rather than reporting the
 * file as agreeing: a side that resolved nothing agrees with nothing, and the silence would read as
 * parity.
 */
export async function compareLintEngines(
    options: LintEngineParityOptionsInterface,
): Promise<LintEngineParityInterface> {
    const eslint = new ESLint({ cwd: options.projectRoot, overrideConfigFile: options.eslintConfigurationPath });
    const cohereRegisteredRules = readCohereRegisteredRules(options);
    const files: LintEngineFileParityInterface[] = [];

    for(const filePath of options.filePaths) {
        const absoluteFilePath = NodePath.resolve(options.projectRoot, filePath);
        const resolvedConfiguration: unknown = await eslint.calculateConfigForFile(absoluteFilePath);
        if(!eslintResolvedConfigurationSchema.check(resolvedConfiguration)) {
            throw new Error(
                `ESLint resolves no configuration for ${filePath}: it ignores the file, so there is nothing to compare.`,
            );
        }
        const eslintSettings = eslintRuleSettingsOf(resolvedConfiguration.settings);
        const pairedEslintRules = pairEslintTwins(resolvedConfiguration.rules);
        const cohereResolved = liftCohereCarriedSettings(readCohereResolvedRules(options, absoluteFilePath));
        const cohereNormalization = await normalizeCohereRulesThroughEslint(
            options,
            absoluteFilePath,
            cohereResolved.rules,
            resolvedConfiguration.plugins,
        );

        assertComparisonSeesPlantedDifferences(
            filePath,
            pairedEslintRules.rules,
            cohereResolved.rules,
            cohereNormalization.normalized,
            eslintSettings,
            cohereResolved.settings,
            resolvedConfiguration.plugins,
            cohereRegisteredRules,
        );

        const comparison = compareResolvedRules(
            pairedEslintRules.rules,
            cohereResolved.rules,
            cohereNormalization.normalized,
            cohereNormalization.rejected,
            eslintSettings,
            cohereResolved.settings,
            resolvedConfiguration.plugins,
            cohereRegisteredRules,
        );
        files.push({
            filePath,
            agreeingRuleCount: comparison.agreeingRuleCount,
            differences: [...pairedEslintRules.differences, ...comparison.differences],
            directivesNamingTheCoreRule: findDirectivesNamingTheCoreRule(
                filePath,
                NodeFileSystem.readFileSync(absoluteFilePath, 'utf8'),
                resolvedConfiguration.rules,
            ),
        });
    }

    return { files, unusedReasons: applyStatedReasons(files, options.statedReasons) };
}

// How a difference reads in the report, one line per rule.
function describeEntry(entry: unknown[] | undefined): string {
    if(entry === undefined) return 'not configured';
    const severityName = ['off', 'warn', 'error'][severityOf(entry)] ?? String(entry[0]);
    const options = entry.slice(1);
    return options.length === 0 ? severityName : `${severityName} ${stringifyJsonWithSortedKeys(options)}`;
}

const differenceKindLabels: Record<LintEngineDifferenceKindType, string> = {
    Severity: 'severity',
    Options: 'options',
    EslintDoesNotEnable: 'eslint has it, does not enable it',
    EslintHasNoImplementation: 'eslint has no implementation',
    CohereHasNoImplementation: 'cohere has no implementation',
    CohereOptionsRejectedByEslint: "cohere's options fail eslint's schema",
    Settings: 'settings it decides with',
    EslintRunsTheOriginalBesideItsTwin: 'eslint runs the core rule beside the twin that replaces it',
};

// How one plugin setting reads in the report.
function describeSetting(value: unknown): string {
    return value === undefined ? 'not set' : stringifyJsonWithSortedKeys(value);
}

// One line per setting the engines hold differently, ESLint's from `settings`, cohere's from its options.
function describeSettingsDifferences(settings: { eslint: RuleSettingsType; cohere: RuleSettingsType }): string[] {
    const settingsKeys = [...new Set([...Object.keys(settings.eslint), ...Object.keys(settings.cohere)])].sort();
    return settingsKeys
        .filter(function(settingsKey) {
            return describeSetting(settings.eslint[settingsKey]) !== describeSetting(settings.cohere[settingsKey]);
        })
        .map(function(settingsKey) {
            return (
                `      ${settingsKey}: eslint settings ${describeSetting(settings.eslint[settingsKey])} | ` +
                `cohere options ${describeSetting(settings.cohere[settingsKey])}`
            );
        });
}

/*
 * The comparison as report lines, and whether it passes.
 *
 * It passes when every difference has a stated reason, every stated reason has a difference, and no
 * directive names a core id ESLint does not run. A difference with a reason is still printed, so what
 * the engines disagree on stays visible rather than becoming a list nobody reads.
 */
export function formatLintEngineParity(parity: LintEngineParityInterface): { lines: string[]; passes: boolean } {
    const lines: string[] = [];
    let unexplainedCount = 0;
    let misspelledDirectiveCount = 0;

    for(const file of parity.files) {
        const unexplained = file.differences.filter(function(difference) {
            return difference.reason === undefined;
        });
        const explained = file.differences.filter(function(difference) {
            return difference.reason !== undefined;
        });
        unexplainedCount += unexplained.length;

        lines.push(
            `⚖️ ${file.filePath}: ${file.agreeingRuleCount} rules agree, ` +
                `${unexplained.length} differ, ${explained.length} differ for a stated reason`,
        );
        for(const difference of unexplained) {
            // A settings difference is between two entries that agree, so the settings that differ are
            // the line, not the entries.
            if(difference.kind === 'Settings' && difference.settings !== undefined) {
                lines.push(`   ${difference.ruleName} (${differenceKindLabels[difference.kind]}):`);
                lines.push(...describeSettingsDifferences(difference.settings));
                continue;
            }
            lines.push(
                `   ${difference.ruleName} (${differenceKindLabels[difference.kind]}): ` +
                    `eslint ${describeEntry(difference.eslint)} | cohere ${describeEntry(difference.cohere)}`,
            );
            // ESLint's message says which option it refused, which neither entry above can show.
            if(difference.rejection !== undefined) {
                lines.push(`      eslint says: ${difference.rejection.replace(/\s+/g, ' ')}`);
            }
        }
        for(const difference of explained) {
            lines.push(
                `   stated  ${difference.ruleName} (${differenceKindLabels[difference.kind]}): ${difference.reason}`,
            );
        }
        for(const directive of file.directivesNamingTheCoreRule) {
            lines.push(
                `   line ${directive.line}: a directive names ${directive.named}, which ESLint runs here as ` +
                    `${directive.twin}, so ESLint ignores it: write ${directive.twin}`,
            );
        }
        misspelledDirectiveCount += file.directivesNamingTheCoreRule.length;
    }

    for(const ruleName of parity.unusedReasons) {
        lines.push(
            `   a reason is stated for ${ruleName}, and no file here differs on it: remove it, or name a file that does`,
        );
    }

    return {
        lines,
        passes: unexplainedCount === 0 && misspelledDirectiveCount === 0 && parity.unusedReasons.length === 0,
    };
}
