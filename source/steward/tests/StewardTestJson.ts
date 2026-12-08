// JSON as the steward's tests compare it: read with the report's own strict parser, so a fixture is read the way the
// contract reads it, a duplicate key refused, and answered as plain values, which Assert.equal compares deeply with an
// object's keys in any order. A reader's answer is said in the same shape, as a golden report states it.

// Dependencies - Nexus
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import type { ReadResultType } from '@nexus/source/steward/report/StewardReportReader';
import type { JsonNodeType, StrictJsonValueType } from '@nexus/source/structured-text/json/StrictJson';
import { decodeStrictJson, numberValue } from '@nexus/source/structured-text/json/StrictJson';

// A parsed JSON value as a plain one: an object's members its own properties, defined rather than assigned so a key
// such as `__proto__` stays a member, and a number its 64-bit value.
export function jsonValueOf(node: JsonNodeType): StrictJsonValueType {
    switch(node.kind) {
        case 'Null':
            return null;
        case 'Boolean':
            return node.value;
        case 'Number':
            return numberValue(node);
        case 'String':
            return node.value;
        case 'Array':
            return node.items.map(jsonValueOf);
        case 'Object':
            return Object.fromEntries(
                node.members.map(function(member) {
                    return [member.key, jsonValueOf(member.value)];
                }),
            );
    }
}

// Parses JSON text into a plain value, failing the test that asked, saying what it was, when it isn't JSON.
export function decodeJsonValue(text: string, saying: string): StrictJsonValueType {
    const node = decodeStrictJson(text);
    if(node === undefined) {
        throw new Error(`${saying} isn't JSON`);
    }
    return jsonValueOf(node);
}

export function readJsonValue(path: string): StrictJsonValueType {
    return decodeJsonValue(requireSuccessOutcome(File.readText(path)).text, path);
}

// A reader's answer as a plain value, in the shape a golden report states its expected answer: each object as the
// JSON value its text holds, a refusal's line, object and field only when it names one.
export function answerAsJson(result: ReadResultType): StrictJsonValueType {
    if(result.answer === 'Refused') {
        return {
            answer: result.answer,
            reason: result.refusal.reason,
            ...(result.refusal.line > 0 ? { line: result.refusal.line } : {}),
            ...(result.refusal.object > 0 ? { object: result.refusal.object } : {}),
            ...(result.refusal.field !== undefined ? { field: result.refusal.field } : {}),
            early: result.refusal.early,
        };
    }
    return {
        answer: result.answer,
        outcome: result.outcome,
        notes: result.notes.map(function(note) {
            return { note: note.kind, ...(note.step !== undefined ? { step: note.step } : {}) };
        }),
        objects: result.objects.map(function(read) {
            return decodeJsonValue(read.text, `object ${String(read.number)}`);
        }),
    };
}
