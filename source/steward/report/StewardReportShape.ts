// The shape of every object, as Report.md's tables give it. A reader checks each field in its table's order,
// missing, then wrong type, then outside its set, then past its bound, and stops at the first that fails, so every
// implementation names the same one.

// Dependencies - Nexus
import type { JsonNodeType, JsonObjectNodeInterface } from '@nexus/source/serialization/StrictJson';
import { StrictJson } from '@nexus/source/serialization/StrictJson';
import type { ObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import { StewardRunEvents } from '@nexus/source/steward/report/StewardReportObjects';
import type { ReasonType } from '@nexus/source/steward/report/StewardReportReasons';
import { codePointCount, compareCodePoints } from '@nexus/source/text/String';
import { isFileName, isLine, isLowercaseHex, isRelativePath } from '@nexus/source/validation/StringForm';

export const TextBound = 400;

export const MessageBound = 4000;

export const WhyBound = 200;

export const LinesBound = 30;

const eventFieldsBound = 16;

const declaredEventsBound = 32;

// How many steps a run of named steps may ask, as Begin's steps names them.
export const StepsAskedBound = 256;

export const InstallPathsBound = 512;

export const InstallModulesBound = 8192;

// An install path's grammar, the one a runner copies a path by: at most 128 bytes in at most 12 parts, each part 1 to 64
// bytes of letters, digits, `.`, `_` and `-`.
const installPathBytes = 128;

const installPathParts = 12;

const installPathPartPattern = /^[A-Za-z0-9._-]{1,64}$/u;

export const BaselineBound = 65536;

// The most bytes a report's frame lines and end line take on a log, each with its newline: 4 MiB, the most a runner
// holds of one report. A file has no such bound.
export const ReportFramesBound = 4194304;

// The largest count a report holds, 2^53 - 1, the largest whole number a 64-bit float holds exactly.
export const MaximumCount = 9007199254740991;

export const StewardReportFormat = 'StewardReport';

export const StewardReportVersion = 1;

// How many objects of a type a report may hold.
export const ObjectCountBounds: ReadonlyMap<ObjectType, number> = new Map<ObjectType, number>([
    ['Failure', 100],
    ['Finding', 1000],
    ['UnitEnded', 10000],
]);

// The first reason a reader or a writer met, and where. path is the field the reason is about, when it is about
// one; line is the log's line for a reason about frames, and objectNumber the object's for a reason about an
// object, zero naming none.
export interface ProblemInterface {
    readonly reason: ReasonType;
    readonly path?: string;
    line: number;
    objectNumber: number;
}

export function fieldProblem(reason: ReasonType, path: string): ProblemInterface {
    return { reason, path, line: 0, objectNumber: 0 };
}

export function plainProblem(reason: ReasonType): ProblemInterface {
    return { reason, line: 0, objectNumber: 0 };
}

// Required, optional, or dependent: a field whose presence another field's value decides, checked by that
// field's after.
type PresenceType = 'Required' | 'Optional' | 'Dependent';

const eventNamePattern = /^[A-Z][A-Za-z0-9]{0,63}$/u;

const eventFieldNamePattern = /^[a-z][A-Za-z0-9]{0,63}$/u;

// The object types, so a `type` read from text is known to be one only once it is found here.
const objectTypes: readonly ObjectType[] = [
    'Begin',
    'Machine',
    'StepStarted',
    'StepEnded',
    'UnitEnded',
    'Count',
    'Metric',
    'Finding',
    'Failure',
    'Artifact',
    'Baseline',
    'Event',
    'Declaration',
    'Landing',
    'End',
];

// A count written as digits alone, or undefined for a minus sign, a value under minimum, or one past the largest
// count a 64-bit float holds exactly. The digits are compared as text before they become a number, so a literal
// past what a float holds is never rounded into range.
export function countValue(literal: string, minimum: number): number | undefined {
    if(!/^[0-9]+$/u.test(literal)) {
        return undefined;
    }
    const digits = literal.replace(/^0+(?=[0-9])/u, '');
    const largest = String(MaximumCount);
    if(digits.length > largest.length || (digits.length === largest.length && digits > largest)) {
        return undefined;
    }
    const value = Number(digits);
    if(value < minimum) {
        return undefined;
    }
    return value;
}

// Names a field inside another, keys and array indices joined by dots.
export function joinPath(path: string, key: string): string {
    if(path === '') {
        return key;
    }
    return `${path}.${key}`;
}

// Holds a shard's index to at most its count, once both have passed alone.
function shardIndexWithinItsCount(object: JsonObjectNodeInterface, path: string): ProblemInterface | undefined {
    const index = StrictJson.memberOf(object, 'index');
    const of = StrictJson.memberOf(object, 'of');
    if(index?.kind !== 'Number' || of?.kind !== 'Number') {
        return undefined;
    }
    const indexValue = countValue(index.literal, 1);
    const ofValue = countValue(of.literal, 1);
    if(indexValue !== undefined && ofValue !== undefined && indexValue > ofValue) {
        return fieldProblem('ValueNotInSet', joinPath(path, 'index'));
    }
    return undefined;
}

// Holds a path to the grammar a runner copies a path by: at most 128 bytes in at most 12 parts split on `/`, each part
// 1 to 64 bytes of letters, digits, `.`, `_` and `-`, and never `.` or `..`. Every character it allows is one byte,
// so the text's length is its length in bytes once each part has passed.
export function isInstallPath(path: string): boolean {
    const parts = path.split('/');
    if(parts.length > installPathParts) {
        return false;
    }
    for(const part of parts) {
        if(!installPathPartPattern.test(part) || part === '.' || part === '..') {
            return false;
        }
    }
    return path.length <= installPathBytes;
}

// What a field may hold.
type KindType =
    | { readonly form: 'Text'; readonly bound: number; readonly valid?: (text: string) => boolean }
    | { readonly form: 'Seconds' }
    | { readonly form: 'FiniteNumber' }
    | { readonly form: 'Count'; readonly minimum: number }
    | { readonly form: 'Hex'; readonly length: number }
    | { readonly form: 'Enumeration'; readonly members: readonly string[] }
    | { readonly form: 'TrueOnly' }
    | { readonly form: 'Format' }
    | { readonly form: 'Version' }
    | { readonly form: 'AnyJson' }
    | { readonly form: 'EventFieldValue' }
    | ArrayKindInterface
    | { readonly form: 'Map'; readonly key: KindType; readonly item: KindType; readonly bound: number }
    | ShapeKindInterface;

interface FieldInterface {
    readonly name: string;
    readonly kind: KindType;
    readonly presence: PresenceType;
    // Checks what depends on this field, right after it passes.
    readonly after?: (object: JsonObjectNodeInterface, path: string) => ProblemInterface | undefined;
}

interface ArrayKindInterface {
    readonly form: 'Array';
    readonly item: KindType;
    // The most items it holds, zero for no bound.
    readonly bound: number;
    // The fewest items it holds. Fewer is outside its set.
    readonly least: number;
    // Whether the item at index may follow the items before it, checked right after that item passes alone, so an
    // array that must be sorted or hold nothing twice names the first item that breaks it.
    readonly follows?: (items: readonly JsonNodeType[], index: number) => boolean;
}

interface ShapeKindInterface {
    readonly form: 'Shape';
    // In the table's order.
    readonly fields: readonly FieldInterface[];
    // What lies between a shape's fields once each has passed alone.
    readonly relation?: (object: JsonObjectNodeInterface, path: string) => ProblemInterface | undefined;
}

function required(name: string, kind: KindType): FieldInterface {
    return { name, kind, presence: 'Required' };
}

function optional(name: string, kind: KindType): FieldInterface {
    return { name, kind, presence: 'Optional' };
}

function textKind(bound: number): KindType {
    return { form: 'Text', bound };
}

function grammarKind(valid: (text: string) => boolean): KindType {
    return { form: 'Text', bound: TextBound, valid };
}

function enumerationKind(...members: string[]): KindType {
    return { form: 'Enumeration', members };
}

function arrayKind(item: KindType, bound: number): KindType {
    return { form: 'Array', item, bound, least: 0 };
}

function mapKind(key: KindType, item: KindType, bound: number): KindType {
    return { form: 'Map', key, item, bound };
}

function shapeKind(...fields: FieldInterface[]): ShapeKindInterface {
    return { form: 'Shape', fields };
}

const plainText = textKind(TextBound);

const messageText = textKind(MessageBound);

const secondsKind: KindType = { form: 'Seconds' };

const countKind: KindType = { form: 'Count', minimum: 0 };

const countFromOneKind: KindType = { form: 'Count', minimum: 1 };

const commitKind: KindType = { form: 'Hex', length: 40 };

const sha256Kind: KindType = { form: 'Hex', length: 64 };

const relativePathKind = grammarKind(isRelativePath);

// An artifact's name: one file name that never starts with a dot, since a dot-name is hidden where it lands and a runner
// listing the directory would pass it over.
const artifactNameKind = grammarKind(function(text) {
    return isFileName(text) && !text.startsWith('.');
});

const eventNameKind = grammarKind(function(text) {
    return eventNamePattern.test(text);
});

const eventFieldKind = grammarKind(function(text) {
    return eventFieldNamePattern.test(text);
});

const phaseKind = enumerationKind(
    'Prepare',
    'Preflight',
    'Build',
    'Check',
    'Test',
    'Measure',
    'Package',
    'Publish',
    'Deploy',
);

const stepOutcomeKind = enumerationKind('Passed', 'Failed', 'Skipped', 'Replayed');

const betterKind = enumerationKind('Lower', 'Higher');

const textToText = mapKind(plainText, plainText, 0);

// Checks an object's listed fields in their table's order, then what lies between them, then every field it
// doesn't list in the order the object's text holds them.
function checkShape(
    shape: ShapeKindInterface,
    object: JsonObjectNodeInterface,
    path: string,
    topLevel: boolean,
): ProblemInterface | undefined {
    for(const listed of shape.fields) {
        if(listed.presence === 'Dependent') {
            continue;
        }
        const fieldPath = joinPath(path, listed.name);
        const value = StrictJson.memberOf(object, listed.name);
        if(value === undefined) {
            if(listed.presence === 'Required') {
                return fieldProblem('FieldMissing', fieldPath);
            }
        }
        else {
            const problem = checkValue(listed.kind, value, fieldPath);
            if(problem !== undefined) {
                return problem;
            }
        }
        if(listed.after !== undefined) {
            const problem = listed.after(object, path);
            if(problem !== undefined) {
                return problem;
            }
        }
    }
    if(shape.relation !== undefined) {
        const problem = shape.relation(object, path);
        if(problem !== undefined) {
            return problem;
        }
    }
    for(const member of object.members) {
        if(topLevel && member.key === 'type') {
            continue;
        }
        if(!shape.fields.some((listed) => listed.name === member.key)) {
            return fieldProblem('FieldUnknown', joinPath(path, member.key));
        }
    }
    return undefined;
}

// Checks an event field's value: text within its bound, a finite number, or a boolean.
function checkEventFieldValue(node: JsonNodeType, path: string): ProblemInterface | undefined {
    switch(node.kind) {
        case 'String':
            if(codePointCount(node.value) > TextBound) {
                return fieldProblem('FieldPastBound', path);
            }
            return undefined;
        case 'Number':
            if(!StrictJson.isFiniteNumber(node)) {
                return fieldProblem('ValueNotInSet', path);
            }
            return undefined;
        case 'Boolean':
            return undefined;
        case 'Null':
        case 'Array':
        case 'Object':
            return fieldProblem('FieldWrongType', path);
    }
}

// Checks one value against its kind. A container's own type and bound come before the values it holds, and those
// are checked the same way in the order it holds them.
function checkValue(expected: KindType, node: JsonNodeType, path: string): ProblemInterface | undefined {
    switch(expected.form) {
        case 'Text':
            if(node.kind !== 'String') {
                return fieldProblem('FieldWrongType', path);
            }
            if(expected.valid !== undefined && !expected.valid(node.value)) {
                return fieldProblem('ValueNotInSet', path);
            }
            if(codePointCount(node.value) > expected.bound) {
                return fieldProblem('FieldPastBound', path);
            }
            return undefined;
        case 'Seconds':
            if(node.kind !== 'Number') {
                return fieldProblem('FieldWrongType', path);
            }
            if(!StrictJson.isFiniteNumber(node) || StrictJson.numberValue(node) < 0) {
                return fieldProblem('ValueNotInSet', path);
            }
            return undefined;
        case 'FiniteNumber':
            if(node.kind !== 'Number') {
                return fieldProblem('FieldWrongType', path);
            }
            if(!StrictJson.isFiniteNumber(node)) {
                return fieldProblem('ValueNotInSet', path);
            }
            return undefined;
        case 'Count':
            if(node.kind !== 'Number' || !StrictJson.isIntegerLiteral(node)) {
                return fieldProblem('FieldWrongType', path);
            }
            if(countValue(node.literal, expected.minimum) === undefined) {
                return fieldProblem('ValueNotInSet', path);
            }
            return undefined;
        case 'Hex':
            if(node.kind !== 'String') {
                return fieldProblem('FieldWrongType', path);
            }
            if(!isLowercaseHex(node.value, expected.length)) {
                return fieldProblem('ValueNotInSet', path);
            }
            return undefined;
        case 'Enumeration':
            if(node.kind !== 'String') {
                return fieldProblem('FieldWrongType', path);
            }
            if(!expected.members.includes(node.value)) {
                return fieldProblem('ValueNotInSet', path);
            }
            return undefined;
        case 'TrueOnly':
            if(node.kind !== 'Boolean') {
                return fieldProblem('FieldWrongType', path);
            }
            if(!node.value) {
                return fieldProblem('ValueNotInSet', path);
            }
            return undefined;
        case 'Format':
            if(node.kind !== 'String') {
                return fieldProblem('FieldWrongType', path);
            }
            if(node.value !== StewardReportFormat) {
                return fieldProblem('VersionUnknown', path);
            }
            return undefined;
        case 'Version':
            if(node.kind !== 'Number' || !StrictJson.isIntegerLiteral(node)) {
                return fieldProblem('FieldWrongType', path);
            }
            if(node.literal !== String(StewardReportVersion)) {
                return fieldProblem('VersionUnknown', path);
            }
            return undefined;
        case 'AnyJson':
            return undefined;
        case 'EventFieldValue':
            return checkEventFieldValue(node, path);
        case 'Array': {
            if(node.kind !== 'Array') {
                return fieldProblem('FieldWrongType', path);
            }
            if(node.items.length < expected.least) {
                return fieldProblem('ValueNotInSet', path);
            }
            if(expected.bound > 0 && node.items.length > expected.bound) {
                return fieldProblem('FieldPastBound', path);
            }
            for(const [index, item] of node.items.entries()) {
                const itemPath = joinPath(path, String(index));
                const problem = checkValue(expected.item, item, itemPath);
                if(problem !== undefined) {
                    return problem;
                }
                if(expected.follows !== undefined && !expected.follows(node.items, index)) {
                    return fieldProblem('ValueNotInSet', itemPath);
                }
            }
            return undefined;
        }
        case 'Map': {
            if(node.kind !== 'Object') {
                return fieldProblem('FieldWrongType', path);
            }
            if(expected.bound > 0 && node.members.length > expected.bound) {
                return fieldProblem('FieldPastBound', path);
            }
            for(const member of node.members) {
                const memberPath = joinPath(path, member.key);
                // A key is text, checked as its key kind at its own path, before the value under it.
                const keyProblem = checkValue(
                    expected.key,
                    { kind: 'String', value: member.key, start: 0, end: 0 },
                    memberPath,
                );
                if(keyProblem !== undefined) {
                    return keyProblem;
                }
                const valueProblem = checkValue(expected.item, member.value, memberPath);
                if(valueProblem !== undefined) {
                    return valueProblem;
                }
            }
            return undefined;
        }
        case 'Shape':
            if(node.kind !== 'Object') {
                return fieldProblem('FieldWrongType', path);
            }
            return checkShape(expected, node, path, false);
    }
}

// Checks a metric's value right after `measured`, which decides whether it is there.
function metricValueAsMeasured(object: JsonObjectNodeInterface, path: string): ProblemInterface | undefined {
    const valuePath = joinPath(path, 'value');
    const value = StrictJson.memberOf(object, 'value');
    const measured = StrictJson.memberOf(object, 'measured');
    if(measured?.kind !== 'String' || measured.value !== 'Measured') {
        if(value !== undefined) {
            return fieldProblem('FieldUnknown', valuePath);
        }
        return undefined;
    }
    if(value === undefined) {
        return fieldProblem('FieldMissing', valuePath);
    }
    return checkValue({ form: 'FiniteNumber' }, value, valuePath);
}

// Checks a Finding's line and column right after `file`, which decides whether they may be there: a line only with
// a file, and a column only with a line.
function findingPlaceAsFile(object: JsonObjectNodeInterface, path: string): ProblemInterface | undefined {
    for(const [name, dependsOn] of [
        ['line', 'file'],
        ['column', 'line'],
    ] as const) {
        const fieldPath = joinPath(path, name);
        const value = StrictJson.memberOf(object, name);
        if(value === undefined) {
            continue;
        }
        if(StrictJson.memberOf(object, dependsOn) === undefined) {
            return fieldProblem('FieldUnknown', fieldPath);
        }
        const problem = checkValue(countFromOneKind, value, fieldPath);
        if(problem !== undefined) {
            return problem;
        }
    }
    return undefined;
}

// Checks an End's reason right after `outcome`, which decides whether it is there: a run that judged nothing
// (Refused, NotNow, TimedOut) says why, and one that judged has its Failures instead.
function endReasonAsOutcome(object: JsonObjectNodeInterface, path: string): ProblemInterface | undefined {
    const reasonPath = joinPath(path, 'reason');
    const reason = StrictJson.memberOf(object, 'reason');
    const outcome = StrictJson.memberOf(object, 'outcome');
    const judgedNothing =
        outcome?.kind === 'String' &&
        (outcome.value === 'Refused' || outcome.value === 'NotNow' || outcome.value === 'TimedOut');
    if(judgedNothing) {
        if(reason === undefined) {
            return fieldProblem('FieldMissing', reasonPath);
        }
        return checkValue(messageText, reason, reasonPath);
    }
    if(reason !== undefined) {
        return fieldProblem('FieldUnknown', reasonPath);
    }
    return undefined;
}

const installPathKind = grammarKind(isInstallPath);

// A Skipped step's reason: a line, for people, whose words a reader never parses.
const stepReasonKind = grammarKind(isLine);

// The text of the item at index, for an array whose items already passed as text.
function itemText(items: readonly JsonNodeType[], index: number): string {
    const item = items[index];
    return item?.kind === 'String' ? item.value : '';
}

// The text under key of an array's item, for items that already passed as objects holding text there.
function itemMemberText(items: readonly JsonNodeType[], index: number, key: string): string {
    const item = items[index];
    if(item?.kind !== 'Object') {
        return '';
    }
    const member = StrictJson.memberOf(item, key);
    return member?.kind === 'String' ? member.value : '';
}

// Begin's steps: the steps a run of named steps was asked, at least one and none twice.
const stepsAskedKind: KindType = {
    form: 'Array',
    item: plainText,
    bound: StepsAskedBound,
    least: 1,
    follows: function(items, index) {
        const name = itemText(items, index);
        for(let earlier = 0; earlier < index; earlier++) {
            if(itemText(items, earlier) === name) {
                return false;
            }
        }
        return true;
    },
};

// An install's paths, each greater by code points than the one before it, so they are sorted with none repeated.
const installPathsKind: KindType = {
    form: 'Array',
    item: installPathKind,
    bound: InstallPathsBound,
    least: 0,
    follows: function(items, index) {
        return index === 0 || compareCodePoints(itemText(items, index - 1), itemText(items, index)) < 0;
    },
};

// Checks an install module's name and version right after `system`, which decides their grammar: a Git module's name is
// its path in the tree and its version the commit it is pinned at, and any other module's are text.
function moduleNameAndVersionAsSystem(object: JsonObjectNodeInterface, path: string): ProblemInterface | undefined {
    const system = StrictJson.memberOf(object, 'system');
    const isGit = system?.kind === 'String' && system.value === 'Git';
    const fields: readonly (readonly [string, KindType])[] = [
        ['name', isGit ? installPathKind : plainText],
        ['version', isGit ? commitKind : plainText],
    ];
    for(const [name, kind] of fields) {
        const fieldPath = joinPath(path, name);
        const value = StrictJson.memberOf(object, name);
        if(value === undefined) {
            return fieldProblem('FieldMissing', fieldPath);
        }
        const problem = checkValue(kind, value, fieldPath);
        if(problem !== undefined) {
            return problem;
        }
    }
    return undefined;
}

// Orders two install modules by system, then name, then version, each by code points.
function compareModules(items: readonly JsonNodeType[], first: number, second: number): number {
    for(const key of ['system', 'name', 'version']) {
        const difference = compareCodePoints(itemMemberText(items, first, key), itemMemberText(items, second, key));
        if(difference !== 0) {
            return difference;
        }
    }
    return 0;
}

// An install's modules, each greater than the one before it, so they are sorted with none repeated.
const installModulesKind: KindType = {
    form: 'Array',
    item: shapeKind(
        {
            name: 'system',
            kind: enumerationKind('Go', 'Npm', 'Git'),
            presence: 'Required',
            after: moduleNameAndVersionAsSystem,
        },
        { name: 'name', kind: plainText, presence: 'Dependent' },
        { name: 'version', kind: plainText, presence: 'Dependent' },
    ),
    bound: InstallModulesBound,
    least: 0,
    follows: function(items, index) {
        return index === 0 || compareModules(items, index - 1, index) < 0;
    },
};

// Checks a step's reason right after `outcome`, which decides whether it may be there: only a Skipped step says why
// it didn't run, in a line.
function stepReasonAsOutcome(object: JsonObjectNodeInterface, path: string): ProblemInterface | undefined {
    const reasonPath = joinPath(path, 'reason');
    const reason = StrictJson.memberOf(object, 'reason');
    if(reason === undefined) {
        return undefined;
    }
    const outcome = StrictJson.memberOf(object, 'outcome');
    if(outcome?.kind !== 'String' || outcome.value !== 'Skipped') {
        return fieldProblem('FieldUnknown', reasonPath);
    }
    return checkValue(stepReasonKind, reason, reasonPath);
}

// Checks a step's scope right after its reason, both decided by `outcome` and by the event Begin names: a step says
// what part of the tree it judged only when it judged less than the whole, which only a Proof or an Ask may, and a
// Skipped step judged nothing. scopeAllowed says whether the report's Begin names Proof or Ask, or no event.
function stepReasonAndScopeAsOutcome(
    scopeAllowed: boolean,
): (object: JsonObjectNodeInterface, path: string) => ProblemInterface | undefined {
    return function(object, path) {
        const reasonProblem = stepReasonAsOutcome(object, path);
        if(reasonProblem !== undefined) {
            return reasonProblem;
        }
        const scopePath = joinPath(path, 'scope');
        const scope = StrictJson.memberOf(object, 'scope');
        if(scope === undefined) {
            return undefined;
        }
        const outcome = StrictJson.memberOf(object, 'outcome');
        if(!scopeAllowed || outcome?.kind !== 'String' || outcome.value === 'Skipped') {
            return fieldProblem('FieldUnknown', scopePath);
        }
        return checkValue(stepReasonKind, scope, scopePath);
    };
}

// StepEnded's fields, in its table's order, with its scope allowed or not by the event Begin names.
function stepEndedShape(scopeAllowed: boolean): ShapeKindInterface {
    return shapeKind(
        required('name', plainText),
        required('phase', phaseKind),
        {
            name: 'outcome',
            kind: stepOutcomeKind,
            presence: 'Required',
            after: stepReasonAndScopeAsOutcome(scopeAllowed),
        },
        required('seconds', secondsKind),
        optional(
            'parts',
            arrayKind(
                shapeKind(
                    required('name', plainText),
                    required('seconds', secondsKind),
                    optional('beside', { form: 'TrueOnly' }),
                ),
                0,
            ),
        ),
        { name: 'reason', kind: stepReasonKind, presence: 'Dependent' },
        { name: 'scope', kind: stepReasonKind, presence: 'Dependent' },
    );
}

// StepEnded's shape in a report whose Begin names Proof or Ask, or no event, where a step may say its scope.
const stepEndedScopedShape = stepEndedShape(true);

// Every type's fields, in its table's order.
const objectShapes: ReadonlyMap<string, ShapeKindInterface> = new Map<string, ShapeKindInterface>([
    [
        'Begin',
        shapeKind(
            required('format', { form: 'Format' }),
            required('version', { form: 'Version' }),
            required('command', enumerationKind('Verify', 'Measure', 'Release', 'Generate', 'Explain')),
            required('project', plainText),
            optional('commit', commitKind),
            optional('base', commitKind),
            optional('builtFrom', commitKind),
            optional('steps', stepsAskedKind),
            optional('event', enumerationKind(...StewardRunEvents)),
        ),
    ],
    [
        'Machine',
        shapeKind(
            optional('model', plainText),
            optional('chip', plainText),
            optional('cores', countKind),
            optional('memoryBytes', countKind),
            optional('os', plainText),
            optional('osVersion', plainText),
            optional('load', secondsKind),
            optional('toolchains', textToText),
        ),
    ],
    ['StepStarted', shapeKind(required('name', plainText), required('phase', phaseKind))],
    // In a report whose Begin names an event other than Proof or Ask, where no step says its scope. checkObjectShape takes
    // stepEndedScopedShape in its place in one that does.
    ['StepEnded', stepEndedShape(false)],
    [
        'UnitEnded',
        shapeKind(
            required('step', plainText),
            required('name', plainText),
            required('outcome', stepOutcomeKind),
            required('seconds', secondsKind),
            optional('why', textKind(WhyBound)),
            optional('shard', {
                form: 'Shape',
                fields: [required('index', countFromOneKind), required('of', countFromOneKind)],
                relation: shardIndexWithinItsCount,
            }),
            optional('slowest', shapeKind(required('name', plainText), required('seconds', secondsKind))),
        ),
    ],
    ['Count', shapeKind(required('name', plainText), required('value', countKind), optional('step', plainText))],
    [
        'Metric',
        shapeKind(
            required('name', plainText),
            { name: 'value', kind: { form: 'FiniteNumber' }, presence: 'Dependent' },
            required('unit', plainText),
            required('better', betterKind),
            {
                name: 'measured',
                kind: enumerationKind('Measured', 'Unchanged', 'NotQuiet'),
                presence: 'Required',
                after: metricValueAsMeasured,
            },
        ),
    ],
    [
        'Finding',
        shapeKind(
            required('step', plainText),
            { name: 'file', kind: relativePathKind, presence: 'Optional', after: findingPlaceAsFile },
            { name: 'line', kind: countFromOneKind, presence: 'Dependent' },
            { name: 'column', kind: countFromOneKind, presence: 'Dependent' },
            required('rule', plainText),
            required('message', messageText),
            optional('lines', arrayKind(plainText, LinesBound)),
        ),
    ],
    [
        'Failure',
        shapeKind(
            required('step', plainText),
            optional('where', plainText),
            optional('test', plainText),
            optional('file', relativePathKind),
            optional('line', countFromOneKind),
            required('message', messageText),
            optional('lines', arrayKind(plainText, LinesBound)),
            optional('rerun', plainText),
        ),
    ],
    [
        'Artifact',
        shapeKind(
            required('step', plainText),
            required('name', artifactNameKind),
            required('bytes', countKind),
            required('sha256', sha256Kind),
            optional('where', plainText),
        ),
    ],
    // Baseline's bound is on the whole object's text, so checkObjectShape holds it, right after `value`.
    ['Baseline', shapeKind(required('value', { form: 'AnyJson' }))],
    [
        'Event',
        shapeKind(
            required('name', eventNameKind),
            required('fields', mapKind(eventFieldKind, { form: 'EventFieldValue' }, eventFieldsBound)),
        ),
    ],
    [
        'Declaration',
        shapeKind(
            required(
                'commands',
                mapKind(
                    enumerationKind('Verify', 'Measure', 'Release', 'Generate'),
                    shapeKind(
                        required(
                            'steps',
                            arrayKind(
                                shapeKind(
                                    required('name', plainText),
                                    required('phase', phaseKind),
                                    optional('description', plainText),
                                ),
                                0,
                            ),
                        ),
                    ),
                    0,
                ),
            ),
            required('toolchains', textToText),
            required('inputs', arrayKind(plainText, 0)),
            required(
                'metrics',
                arrayKind(
                    shapeKind(required('name', plainText), required('unit', plainText), required('better', betterKind)),
                    0,
                ),
            ),
            required(
                'events',
                mapKind(
                    eventNameKind,
                    mapKind(eventFieldKind, enumerationKind('String', 'Number', 'Boolean'), eventFieldsBound),
                    declaredEventsBound,
                ),
            ),
            optional('builtFrom', enumerationKind('Base')),
            optional(
                'install',
                shapeKind(required('paths', installPathsKind), required('modules', installModulesKind)),
            ),
        ),
    ],
    [
        'Landing',
        shapeKind(
            required('tree', commitKind),
            required('message', messageText),
            optional('measureSkipped', {
                form: 'Array',
                item: shapeKind(required('step', plainText), required('reason', stepReasonKind)),
                bound: 0,
                least: 1,
            }),
        ),
    ],
    [
        'End',
        shapeKind(
            {
                name: 'outcome',
                kind: enumerationKind('Passed', 'Failed', 'Refused', 'NotNow', 'TimedOut'),
                presence: 'Required',
                after: endReasonAsOutcome,
            },
            required('seconds', secondsKind),
            { name: 'reason', kind: messageText, presence: 'Dependent' },
        ),
    ],
]);

// The events whose steps may say their scope: Proof, Ask, and none, which means Ask.
const scopedEvents: readonly string[] = ['Proof', 'Ask', ''];

// An object's type and the first reason its shape fails, if any. textLength is the object's text in bytes, since
// a Baseline's bound is on its whole text. event is the event the report's Begin names, empty when it names none, which
// means Ask, or no Begin has been read, since a StepEnded may say its scope only in a Proof or an Ask.
export function checkObjectShape(
    object: JsonObjectNodeInterface,
    textLength: number,
    event: string,
):
    | { readonly objectType: ObjectType; readonly problem: undefined }
    | { readonly objectType: undefined; readonly problem: ProblemInterface } {
    const typeNode = StrictJson.memberOf(object, 'type');
    const objectType = typeNode?.kind === 'String' ? objectTypes.find((known) => known === typeNode.value) : undefined;
    const shape =
        objectType === 'StepEnded' && scopedEvents.includes(event)
            ? stepEndedScopedShape
            : objectType === undefined
              ? undefined
              : objectShapes.get(objectType);
    if(objectType === undefined || shape === undefined) {
        return { objectType: undefined, problem: fieldProblem('TypeUnknown', 'type') };
    }
    if(objectType === 'Baseline' && StrictJson.memberOf(object, 'value') !== undefined && textLength > BaselineBound) {
        // Value is Baseline's only field and holds any JSON, so its bound is the first thing that can fail.
        return { objectType: undefined, problem: fieldProblem('FieldPastBound', 'value') };
    }
    const problem = checkShape(shape, object, '', true);
    if(problem !== undefined) {
        return { objectType: undefined, problem };
    }
    return { objectType, problem: undefined };
}
