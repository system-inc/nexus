// Builds the typed value of an object that already passed its shape, so every field it reads is there and of its
// type. The reads below still narrow each field rather than assume it, since the compiler can't see the shape
// check, and a field the shape would have refused reads as its type's emptiest value, never as anything else.

// Dependencies - Nexus
import type { JsonNodeType, JsonObjectNodeInterface } from '@nexus/source/serialization/StrictJson';
import { StrictJson } from '@nexus/source/serialization/StrictJson';
import type {
    BetterType,
    CommandType,
    DeclaredCommandInterface,
    DeclaredMetricInterface,
    DeclaredStepInterface,
    EventFieldInterface,
    FieldType,
    InstallInterface,
    InstallModuleInterface,
    MeasurementType,
    ModuleSystemType,
    ObjectType,
    PartInterface,
    PhaseType,
    StewardDeclaredEventInterface,
    StewardReportObjectType,
} from '@nexus/source/steward/report/StewardReportObjects';
import { PhaseOrder, StewardRunEvents } from '@nexus/source/steward/report/StewardReportObjects';
import { countValue } from '@nexus/source/steward/report/StewardReportShape';
import { outcomeOf, stepOutcomeOf, textOf } from '@nexus/source/steward/report/StewardReportState';
import { enumMemberOrDefault } from '@nexus/source/validation/ParseOrDefault';

const commands: readonly CommandType[] = ['Verify', 'Measure', 'Release', 'Generate', 'Explain'];

const declaredCommandWords: readonly Exclude<CommandType, 'Explain'>[] = ['Verify', 'Measure', 'Release', 'Generate'];

const betters: readonly BetterType[] = ['Lower', 'Higher'];

const measurements: readonly MeasurementType[] = ['Measured', 'Unchanged', 'NotQuiet'];

const fieldTypes: readonly FieldType[] = ['String', 'Number', 'Boolean'];

const moduleSystems: readonly ModuleSystemType[] = ['Go', 'Npm', 'Git'];

// Each closed set below is read with enumMemberOrDefault: the member text names, or the fallback for text outside it, which
// the shape refuses before this.
export function phaseOf(text: string): PhaseType {
    return enumMemberOrDefault(PhaseOrder, text, 'Prepare');
}

function eventValue(node: JsonNodeType): string | number | boolean {
    switch(node.kind) {
        case 'String':
            return node.value;
        case 'Number':
            return StrictJson.numberValue(node);
        case 'Boolean':
            return node.value;
        case 'Null':
        case 'Array':
        case 'Object':
            return false;
    }
}

function numberOf(object: JsonObjectNodeInterface, key: string): number {
    const node = StrictJson.memberOf(object, key);
    return node?.kind === 'Number' ? StrictJson.numberValue(node) : 0;
}

function decodePart(part: JsonObjectNodeInterface): PartInterface {
    const beside = StrictJson.memberOf(part, 'beside');
    return {
        name: textOf(part, 'name'),
        seconds: numberOf(part, 'seconds'),
        ...(beside?.kind === 'Boolean' && beside.value ? { beside: true } : {}),
    };
}

function countOf(object: JsonObjectNodeInterface, key: string): number {
    const node = StrictJson.memberOf(object, key);
    return node?.kind === 'Number' ? (countValue(node.literal, 0) ?? 0) : 0;
}

// An optional field's value, or undefined when the object doesn't hold it.
function optionalText(object: JsonObjectNodeInterface, key: string): string | undefined {
    const node = StrictJson.memberOf(object, key);
    return node?.kind === 'String' ? node.value : undefined;
}

function optionalCount(object: JsonObjectNodeInterface, key: string): number | undefined {
    const node = StrictJson.memberOf(object, key);
    return node?.kind === 'Number' ? (countValue(node.literal, 0) ?? 0) : undefined;
}

function optionalNumber(object: JsonObjectNodeInterface, key: string): number | undefined {
    const node = StrictJson.memberOf(object, key);
    return node?.kind === 'Number' ? StrictJson.numberValue(node) : undefined;
}

function textMap(object: JsonObjectNodeInterface): ReadonlyMap<string, string> {
    const texts = new Map<string, string>();
    for(const member of object.members) {
        texts.set(member.key, member.value.kind === 'String' ? member.value.value : '');
    }
    return texts;
}

function textsOf(array: JsonNodeType & { readonly kind: 'Array' }): readonly string[] {
    return array.items.map((item) => (item.kind === 'String' ? item.value : ''));
}

function objectsOf(array: JsonNodeType & { readonly kind: 'Array' }): readonly JsonObjectNodeInterface[] {
    const objects: JsonObjectNodeInterface[] = [];
    for(const item of array.items) {
        if(item.kind === 'Object') {
            objects.push(item);
        }
    }
    return objects;
}

function decodeInstall(install: JsonObjectNodeInterface): InstallInterface {
    const paths = StrictJson.memberOf(install, 'paths');
    const modules = StrictJson.memberOf(install, 'modules');
    const installModules: InstallModuleInterface[] = [];
    if(modules?.kind === 'Array') {
        for(const moduleNode of objectsOf(modules)) {
            installModules.push({
                system: enumMemberOrDefault(moduleSystems, textOf(moduleNode, 'system'), 'Go'),
                name: textOf(moduleNode, 'name'),
                version: textOf(moduleNode, 'version'),
            });
        }
    }
    return { paths: paths?.kind === 'Array' ? textsOf(paths) : [], modules: installModules };
}

function decodeDeclaration(object: JsonObjectNodeInterface): StewardReportObjectType {
    const declaredCommands: DeclaredCommandInterface[] = [];
    const commandsNode = StrictJson.memberOf(object, 'commands');
    if(commandsNode?.kind === 'Object') {
        for(const member of commandsNode.members) {
            const steps: DeclaredStepInterface[] = [];
            const stepsNode = member.value.kind === 'Object' ? StrictJson.memberOf(member.value, 'steps') : undefined;
            if(stepsNode?.kind === 'Array') {
                for(const step of objectsOf(stepsNode)) {
                    const description = optionalText(step, 'description');
                    steps.push({
                        name: textOf(step, 'name'),
                        phase: phaseOf(textOf(step, 'phase')),
                        ...(description === undefined ? {} : { description }),
                    });
                }
            }
            declaredCommands.push({ command: enumMemberOrDefault(declaredCommandWords, member.key, 'Verify'), steps });
        }
    }
    const metrics: DeclaredMetricInterface[] = [];
    const metricsNode = StrictJson.memberOf(object, 'metrics');
    if(metricsNode?.kind === 'Array') {
        for(const metric of objectsOf(metricsNode)) {
            metrics.push({
                name: textOf(metric, 'name'),
                unit: textOf(metric, 'unit'),
                better: enumMemberOrDefault(betters, textOf(metric, 'better'), 'Lower'),
            });
        }
    }
    const events: StewardDeclaredEventInterface[] = [];
    const eventsNode = StrictJson.memberOf(object, 'events');
    if(eventsNode?.kind === 'Object') {
        for(const member of eventsNode.members) {
            const fields = member.value.kind === 'Object' ? member.value.members : [];
            events.push({
                name: member.key,
                fields: fields.map((field) => ({
                    name: field.key,
                    type: enumMemberOrDefault(
                        fieldTypes,
                        field.value.kind === 'String' ? field.value.value : '',
                        'String',
                    ),
                })),
            });
        }
    }
    const toolchains = StrictJson.memberOf(object, 'toolchains');
    const inputs = StrictJson.memberOf(object, 'inputs');
    const builtFrom = optionalText(object, 'builtFrom');
    const install = StrictJson.memberOf(object, 'install');
    return {
        type: 'Declaration',
        commands: declaredCommands,
        toolchains: toolchains?.kind === 'Object' ? textMap(toolchains) : new Map(),
        inputs: inputs?.kind === 'Array' ? textsOf(inputs) : [],
        metrics,
        events,
        ...(builtFrom === 'Base' ? { builtFrom } : {}),
        ...(install?.kind === 'Object' ? { install: decodeInstall(install) } : {}),
    };
}

export function decodeObject(
    objectType: ObjectType,
    object: JsonObjectNodeInterface,
    text: string,
): StewardReportObjectType {
    switch(objectType) {
        case 'Begin': {
            const commit = optionalText(object, 'commit');
            const base = optionalText(object, 'base');
            const builtFrom = optionalText(object, 'builtFrom');
            const steps = StrictJson.memberOf(object, 'steps');
            const event = optionalText(object, 'event');
            return {
                type: 'Begin',
                command: enumMemberOrDefault(commands, textOf(object, 'command'), 'Verify'),
                project: textOf(object, 'project'),
                ...(commit === undefined ? {} : { commit }),
                ...(base === undefined ? {} : { base }),
                ...(builtFrom === undefined ? {} : { builtFrom }),
                ...(steps?.kind === 'Array' ? { steps: textsOf(steps) } : {}),
                ...(event === undefined ? {} : { event: enumMemberOrDefault(StewardRunEvents, event, 'Ask') }),
            };
        }
        case 'Machine': {
            const model = optionalText(object, 'model');
            const chip = optionalText(object, 'chip');
            const cores = optionalCount(object, 'cores');
            const memoryBytes = optionalCount(object, 'memoryBytes');
            const operatingSystem = optionalText(object, 'os');
            const operatingSystemVersion = optionalText(object, 'osVersion');
            const load = optionalNumber(object, 'load');
            const toolchains = StrictJson.memberOf(object, 'toolchains');
            return {
                type: 'Machine',
                ...(model === undefined ? {} : { model }),
                ...(chip === undefined ? {} : { chip }),
                ...(cores === undefined ? {} : { cores }),
                ...(memoryBytes === undefined ? {} : { memoryBytes }),
                ...(operatingSystem === undefined ? {} : { operatingSystem }),
                ...(operatingSystemVersion === undefined ? {} : { operatingSystemVersion }),
                ...(load === undefined ? {} : { load }),
                ...(toolchains?.kind === 'Object' ? { toolchains: textMap(toolchains) } : {}),
            };
        }
        case 'StepStarted':
            return { type: 'StepStarted', name: textOf(object, 'name'), phase: phaseOf(textOf(object, 'phase')) };
        case 'StepEnded': {
            const parts = StrictJson.memberOf(object, 'parts');
            const reason = optionalText(object, 'reason');
            const scope = optionalText(object, 'scope');
            return {
                type: 'StepEnded',
                name: textOf(object, 'name'),
                phase: phaseOf(textOf(object, 'phase')),
                outcome: stepOutcomeOf(textOf(object, 'outcome')),
                seconds: numberOf(object, 'seconds'),
                ...(parts?.kind === 'Array' ? { parts: objectsOf(parts).map(decodePart) } : {}),
                ...(reason === undefined ? {} : { reason }),
                ...(scope === undefined ? {} : { scope }),
            };
        }
        case 'UnitEnded': {
            const why = optionalText(object, 'why');
            const shard = StrictJson.memberOf(object, 'shard');
            const slowest = StrictJson.memberOf(object, 'slowest');
            return {
                type: 'UnitEnded',
                step: textOf(object, 'step'),
                name: textOf(object, 'name'),
                outcome: stepOutcomeOf(textOf(object, 'outcome')),
                seconds: numberOf(object, 'seconds'),
                ...(why === undefined ? {} : { why }),
                ...(shard?.kind === 'Object'
                    ? { shard: { index: countOf(shard, 'index'), of: countOf(shard, 'of') } }
                    : {}),
                ...(slowest?.kind === 'Object'
                    ? { slowest: { name: textOf(slowest, 'name'), seconds: numberOf(slowest, 'seconds') } }
                    : {}),
            };
        }
        case 'Count': {
            const step = optionalText(object, 'step');
            return {
                type: 'Count',
                name: textOf(object, 'name'),
                value: countOf(object, 'value'),
                ...(step === undefined ? {} : { step }),
            };
        }
        case 'Metric': {
            const value = optionalNumber(object, 'value');
            return {
                type: 'Metric',
                name: textOf(object, 'name'),
                ...(value === undefined ? {} : { value }),
                unit: textOf(object, 'unit'),
                better: enumMemberOrDefault(betters, textOf(object, 'better'), 'Lower'),
                measured: enumMemberOrDefault(measurements, textOf(object, 'measured'), 'NotQuiet'),
            };
        }
        case 'Finding': {
            const file = optionalText(object, 'file');
            const line = optionalCount(object, 'line');
            const column = optionalCount(object, 'column');
            const lines = StrictJson.memberOf(object, 'lines');
            return {
                type: 'Finding',
                step: textOf(object, 'step'),
                ...(file === undefined ? {} : { file }),
                ...(line === undefined ? {} : { line }),
                ...(column === undefined ? {} : { column }),
                rule: textOf(object, 'rule'),
                message: textOf(object, 'message'),
                ...(lines?.kind === 'Array' ? { lines: textsOf(lines) } : {}),
            };
        }
        case 'Failure': {
            const where = optionalText(object, 'where');
            const test = optionalText(object, 'test');
            const file = optionalText(object, 'file');
            const line = optionalCount(object, 'line');
            const lines = StrictJson.memberOf(object, 'lines');
            const rerun = optionalText(object, 'rerun');
            return {
                type: 'Failure',
                step: textOf(object, 'step'),
                ...(where === undefined ? {} : { where }),
                ...(test === undefined ? {} : { test }),
                ...(file === undefined ? {} : { file }),
                ...(line === undefined ? {} : { line }),
                message: textOf(object, 'message'),
                ...(lines?.kind === 'Array' ? { lines: textsOf(lines) } : {}),
                ...(rerun === undefined ? {} : { rerun }),
            };
        }
        case 'Artifact': {
            const where = optionalText(object, 'where');
            return {
                type: 'Artifact',
                step: textOf(object, 'step'),
                name: textOf(object, 'name'),
                bytes: countOf(object, 'bytes'),
                sha256: textOf(object, 'sha256'),
                ...(where === undefined ? {} : { where }),
            };
        }
        case 'Baseline': {
            const value = StrictJson.memberOf(object, 'value');
            return { type: 'Baseline', value: value === undefined ? 'null' : text.slice(value.start, value.end) };
        }
        case 'Event': {
            const fields = StrictJson.memberOf(object, 'fields');
            const eventFields: EventFieldInterface[] = [];
            if(fields?.kind === 'Object') {
                for(const member of fields.members) {
                    eventFields.push({ name: member.key, value: eventValue(member.value) });
                }
            }
            return { type: 'Event', name: textOf(object, 'name'), fields: eventFields };
        }
        case 'Declaration':
            return decodeDeclaration(object);
        case 'Landing': {
            const measureSkipped = StrictJson.memberOf(object, 'measureSkipped');
            return {
                type: 'Landing',
                tree: textOf(object, 'tree'),
                message: textOf(object, 'message'),
                ...(measureSkipped?.kind === 'Array'
                    ? {
                          measureSkipped: objectsOf(measureSkipped).map((skipped) => ({
                              step: textOf(skipped, 'step'),
                              reason: textOf(skipped, 'reason'),
                          })),
                      }
                    : {}),
            };
        }
        case 'End': {
            const reason = optionalText(object, 'reason');
            return {
                type: 'End',
                outcome: outcomeOf(textOf(object, 'outcome')),
                seconds: numberOf(object, 'seconds'),
                ...(reason === undefined ? {} : { reason }),
            };
        }
    }
}
