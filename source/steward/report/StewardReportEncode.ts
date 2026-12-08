// The writer encodes each object itself rather than through encodeJson, so the fields come out in their
// table's order and every text is held to its bound on the way, shortened and saying so.

// Dependencies - Nexus
import { StewardReportEncoder } from '@nexus/source/steward/report/StewardReportEncoder';
import type { StewardReportObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import { relativeToRoots } from '@nexus/source/steward/report/StewardReportRoots';
import type { ProblemInterface } from '@nexus/source/steward/report/StewardReportShape';
import {
    fieldProblem,
    joinPath,
    MaximumCount,
    MessageBound,
    plainProblem,
    StewardReportFormat,
    StewardReportVersion,
    TextBound,
    WhyBound,
} from '@nexus/source/steward/report/StewardReportShape';
import { failureLines } from '@nexus/source/steward/report/StewardReportText';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { compactJson, encodeStrictJsonString } from '@nexus/source/structured-text/json/StrictJson';
import { compareCodePoints } from '@nexus/source/text/String';

// Builds one object's JSON text a field at a time, at its path in the object, handing the encoder every free text.
class ObjectBuilder {
    readonly encoder: StewardReportEncoder;
    readonly path: string;
    text = '{';
    members = 0;

    constructor(encoder: StewardReportEncoder, path: string) {
        this.encoder = encoder;
        this.path = path;
    }

    close(): string {
        return `${this.text}}`;
    }

    key(name: string): void {
        if(this.members > 0) {
            this.text += ',';
        }
        this.members++;
        this.text += `${encodeStrictJsonString(name)}:`;
    }

    // Free text, with the roots taken out and shortened to its bound.
    freeText(name: string, value: string, bound: number): void {
        this.key(name);
        this.text += encodeStrictJsonString(this.encoder.free(value, bound));
    }

    optionalFreeText(name: string, value: string | undefined, bound: number): void {
        if(value !== undefined) {
            this.freeText(name, value, bound);
        }
    }

    // A line, with the roots taken out, made one line and shortened to its bound.
    optionalLine(name: string, value: string | undefined, bound: number): void {
        if(value !== undefined) {
            this.key(name);
            this.text += encodeStrictJsonString(this.encoder.line(value, bound));
        }
    }

    // Text held to a grammar or a closed set, such as a path or a phase, as it was given. Cutting it would make it
    // name something else, so the reader's check refuses it instead when it doesn't fit.
    exact(name: string, value: string): void {
        this.key(name);
        this.text += encodeStrictJsonString(value);
    }

    optionalExact(name: string, value: string | undefined): void {
        if(value !== undefined) {
            this.exact(name, value);
        }
    }

    count(name: string, value: number): void {
        this.key(name);
        const path = joinPath(this.path, name);
        if(!Number.isInteger(value)) {
            this.encoder.fail(fieldProblem('FieldWrongType', path));
            this.text += '0';
            return;
        }
        if(value < 0 || value > MaximumCount) {
            this.encoder.fail(fieldProblem('ValueNotInSet', path));
            this.text += '0';
            return;
        }
        this.text += String(value);
    }

    optionalCount(name: string, value: number | undefined): void {
        if(value !== undefined) {
            this.count(name, value);
        }
    }

    number(name: string, value: number): void {
        this.key(name);
        this.text += this.numberText(value, joinPath(this.path, name));
    }

    optionalNumber(name: string, value: number | undefined): void {
        if(value !== undefined) {
            this.number(name, value);
        }
    }

    // A finite number as JSON writes it, and a number JSON can't hold recorded as outside its field's set, the
    // reason a reader gives for one past what a 64-bit float holds.
    numberText(value: number, path: string): string {
        if(!Number.isFinite(value)) {
            this.encoder.fail(fieldProblem('ValueNotInSet', path));
            return '0';
        }
        return encodeJson(value);
    }

    child(name: string): ObjectBuilder {
        return new ObjectBuilder(this.encoder, joinPath(this.path, name));
    }

    nested(name: string, child: ObjectBuilder): void {
        this.key(name);
        this.text += child.close();
    }

    // An array of objects, each built by item at its own path.
    objects<Item>(name: string, items: readonly Item[], item: (value: Item, child: ObjectBuilder) => void): void {
        this.key(name);
        this.text += '[';
        for(const [index, value] of items.entries()) {
            if(index > 0) {
                this.text += ',';
            }
            const child = new ObjectBuilder(this.encoder, joinPath(joinPath(this.path, name), String(index)));
            item(value, child);
            this.text += child.close();
        }
        this.text += ']';
    }

    texts(name: string, values: readonly string[], bound: number): void {
        this.key(name);
        this.text += `[${values.map((value) => encodeStrictJsonString(this.encoder.free(value, bound))).join(',')}]`;
    }

    // An array of text held to a grammar, each as it was given, as exact writes one.
    exactTexts(name: string, values: readonly string[]): void {
        this.key(name);
        this.text += `[${values.map((value) => encodeStrictJsonString(value)).join(',')}]`;
    }

    // An object of text to text, keys in code point order so the same map is always the same text.
    textMap(name: string, values: ReadonlyMap<string, string>): void {
        const child = this.child(name);
        for(const key of [...values.keys()].sort(compareCodePoints)) {
            child.freeText(this.encoder.free(key, TextBound), values.get(key) ?? '', TextBound);
        }
        this.nested(name, child);
    }

    // JSON text written as it is, already compact.
    raw(name: string, json: string): void {
        this.key(name);
        this.text += json;
    }
}

// One object's JSON text, its type first and then its fields in its table's order, with each of roots taken out of
// every free text, or the first problem that kept it from being written.
export function encodeObject(
    object: StewardReportObjectType,
    roots: readonly string[],
):
    | { readonly text: string; readonly problem: undefined }
    | { readonly text: undefined; readonly problem: ProblemInterface } {
    const encoder = new StewardReportEncoder(roots);
    const builder = new ObjectBuilder(encoder, '');
    builder.exact('type', object.type);
    switch(object.type) {
        case 'Begin':
            builder.exact('format', StewardReportFormat);
            builder.count('version', StewardReportVersion);
            builder.exact('command', object.command);
            builder.freeText('project', object.project, TextBound);
            builder.optionalExact('commit', object.commit);
            builder.optionalExact('base', object.base);
            builder.optionalExact('builtFrom', object.builtFrom);
            if(object.steps !== undefined) {
                // Each name is written as a StepStarted writes it, so a step asked reads the same as the step that ran.
                builder.texts('steps', object.steps, TextBound);
            }
            builder.optionalExact('event', object.event);
            break;
        case 'Machine':
            builder.optionalFreeText('model', object.model, TextBound);
            builder.optionalFreeText('chip', object.chip, TextBound);
            builder.optionalCount('cores', object.cores);
            builder.optionalCount('memoryBytes', object.memoryBytes);
            builder.optionalFreeText('os', object.operatingSystem, TextBound);
            builder.optionalFreeText('osVersion', object.operatingSystemVersion, TextBound);
            builder.optionalNumber('load', object.load);
            if(object.toolchains !== undefined) {
                builder.textMap('toolchains', object.toolchains);
            }
            break;
        case 'StepStarted':
            builder.freeText('name', object.name, TextBound);
            builder.exact('phase', object.phase);
            break;
        case 'StepEnded':
            builder.freeText('name', object.name, TextBound);
            builder.exact('phase', object.phase);
            builder.exact('outcome', object.outcome);
            builder.number('seconds', object.seconds);
            if(object.parts !== undefined) {
                builder.objects('parts', object.parts, function(part, child) {
                    child.freeText('name', part.name, TextBound);
                    child.number('seconds', part.seconds);
                    if(part.beside === true) {
                        child.raw('beside', 'true');
                    }
                });
            }
            builder.optionalLine('reason', object.reason, TextBound);
            builder.optionalLine('scope', object.scope, TextBound);
            break;
        case 'UnitEnded':
            builder.freeText('step', object.step, TextBound);
            builder.freeText('name', object.name, TextBound);
            builder.exact('outcome', object.outcome);
            builder.number('seconds', object.seconds);
            builder.optionalFreeText('why', object.why, WhyBound);
            if(object.shard !== undefined) {
                const shard = builder.child('shard');
                shard.count('index', object.shard.index);
                shard.count('of', object.shard.of);
                builder.nested('shard', shard);
            }
            if(object.slowest !== undefined) {
                const slowest = builder.child('slowest');
                slowest.freeText('name', object.slowest.name, TextBound);
                slowest.number('seconds', object.slowest.seconds);
                builder.nested('slowest', slowest);
            }
            break;
        case 'Count':
            builder.freeText('name', object.name, TextBound);
            builder.count('value', object.value);
            builder.optionalFreeText('step', object.step, TextBound);
            break;
        case 'Metric':
            builder.freeText('name', object.name, TextBound);
            builder.optionalNumber('value', object.value);
            builder.freeText('unit', object.unit, TextBound);
            builder.exact('better', object.better);
            builder.exact('measured', object.measured);
            break;
        case 'Finding':
            builder.freeText('step', object.step, TextBound);
            builder.optionalExact('file', object.file);
            builder.optionalCount('line', object.line);
            builder.optionalCount('column', object.column);
            builder.freeText('rule', object.rule, TextBound);
            builder.freeText('message', object.message, MessageBound);
            if(object.lines !== undefined) {
                // Held to a Failure's bounds, the roots out of each line before the lines are cut.
                builder.texts(
                    'lines',
                    failureLines(object.lines.map((line) => relativeToRoots(line, encoder.roots))),
                    TextBound,
                );
            }
            break;
        case 'Failure':
            builder.freeText('step', object.step, TextBound);
            builder.optionalFreeText('where', object.where, TextBound);
            builder.optionalFreeText('test', object.test, TextBound);
            builder.optionalExact('file', object.file);
            builder.optionalCount('line', object.line);
            builder.freeText('message', object.message, MessageBound);
            if(object.lines !== undefined) {
                // The roots come out of each line before the lines are cut, so a cut never leaves half a root.
                builder.texts(
                    'lines',
                    failureLines(object.lines.map((line) => relativeToRoots(line, encoder.roots))),
                    TextBound,
                );
            }
            builder.optionalFreeText('rerun', object.rerun, TextBound);
            break;
        case 'Artifact':
            builder.freeText('step', object.step, TextBound);
            builder.exact('name', object.name);
            builder.count('bytes', object.bytes);
            builder.exact('sha256', object.sha256);
            builder.optionalFreeText('where', object.where, TextBound);
            break;
        case 'Baseline': {
            if(object.value === '') {
                return { text: undefined, problem: fieldProblem('FieldMissing', 'value') };
            }
            // Compacting keeps the value on one line, as a file's one object a line needs, and refuses text that isn't
            // exactly one JSON value, so nothing can ride in beside it.
            const compact = compactJson(object.value);
            if(compact === undefined) {
                return { text: undefined, problem: plainProblem('NotJson') };
            }
            builder.raw('value', compact);
            break;
        }
        case 'Event': {
            builder.exact('name', object.name);
            const fields = builder.child('fields');
            for(const field of object.fields) {
                fields.key(field.name);
                if(typeof field.value === 'string') {
                    fields.text += encodeStrictJsonString(encoder.free(field.value, TextBound));
                }
                else if(typeof field.value === 'number') {
                    fields.text += fields.numberText(field.value, joinPath(fields.path, field.name));
                }
                else {
                    fields.text += field.value ? 'true' : 'false';
                }
            }
            builder.nested('fields', fields);
            break;
        }
        case 'Declaration': {
            const commands = builder.child('commands');
            for(const declared of object.commands) {
                const command = commands.child(declared.command);
                command.objects('steps', declared.steps, function(step, child) {
                    child.freeText('name', step.name, TextBound);
                    child.exact('phase', step.phase);
                    child.optionalFreeText('description', step.description, TextBound);
                });
                commands.nested(declared.command, command);
            }
            builder.nested('commands', commands);
            builder.textMap('toolchains', object.toolchains);
            builder.texts('inputs', object.inputs, TextBound);
            builder.objects('metrics', object.metrics, function(metric, child) {
                child.freeText('name', metric.name, TextBound);
                child.freeText('unit', metric.unit, TextBound);
                child.exact('better', metric.better);
            });
            const events = builder.child('events');
            for(const declared of object.events) {
                const fields = events.child(declared.name);
                for(const field of declared.fields) {
                    fields.exact(field.name, field.type);
                }
                events.nested(declared.name, fields);
            }
            builder.nested('events', events);
            builder.optionalExact('builtFrom', object.builtFrom);
            if(object.install !== undefined) {
                // An install names files and modules a runner installs exactly, so its text is written as given, never cut:
                // a module cut short would name another, and the reader's check refuses one past its bound instead.
                const install = builder.child('install');
                install.exactTexts('paths', object.install.paths);
                install.objects('modules', object.install.modules, function(module, child) {
                    child.exact('system', module.system);
                    child.exact('name', module.name);
                    child.exact('version', module.version);
                });
                builder.nested('install', install);
            }
            break;
        }
        case 'Landing':
            builder.exact('tree', object.tree);
            builder.freeText('message', object.message, MessageBound);
            if(object.measureSkipped !== undefined) {
                builder.objects('measureSkipped', object.measureSkipped, function(skipped, child) {
                    child.freeText('step', skipped.step, TextBound);
                    child.optionalLine('reason', skipped.reason, TextBound);
                });
            }
            break;
        case 'End':
            builder.exact('outcome', object.outcome);
            builder.number('seconds', object.seconds);
            builder.optionalFreeText('reason', object.reason, MessageBound);
            break;
    }
    if(encoder.problem !== undefined) {
        return { text: undefined, problem: encoder.problem };
    }
    return { text: builder.close(), problem: undefined };
}
