// The variables a runner hands a steward, read strictly by their grammar (contract/Commands.md, Inputs).

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { base64ToBytes, bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { parseStrictJsonBytes } from '@nexus/source/structured-text/json/StrictJson';
import { isLowercaseHex } from '@nexus/source/validation/StringForm';

// Why a steward runs, as a runner says it in STEWARD_EVENT. Land judges a candidate before it lands, Fill judges the
// base itself to warm what's kept, Push runs after a change landed, and Ask is a run asked for by hand, the event
// when none is given.
export type EventType = 'Land' | 'Fill' | 'Push' | 'Ask';

// Whether a step may replay a verdict that was kept, as a runner says it in STEWARD_REPLAY. Kept lets a step replay
// what a landed or base run kept, and is the replay when none is given. None reads nothing kept: no verdict is
// replayed, STEWARD_CACHE is not read, and every unit runs; writes still follow the event's rule, so a Push refreshes
// the kept cache from a cold run.
export type ReplayType = 'Kept' | 'None';

// Which commit the steward itself was built from, as a runner says it in STEWARD_BUILT_FROM: Candidate, the code it
// judges, the build when none is given, or Base, the commit STEWARD_BASE names. It is the runner's word about the
// build it made, never the candidate's.
export type BuiltFromType = 'Candidate' | 'Base';

export const VariableEvent = 'STEWARD_EVENT';

export const VariableCandidate = 'STEWARD_CANDIDATE';

export const VariableBase = 'STEWARD_BASE';

export const VariableHistory = 'STEWARD_HISTORY';

export const VariableTask = 'STEWARD_TASK';

export const VariableBaseline = 'STEWARD_BASELINE';

export const VariableCache = 'STEWARD_CACHE';

export const VariableReplay = 'STEWARD_REPLAY';

export const VariableBuiltFrom = 'STEWARD_BUILT_FROM';

// The runner's variables in the order Commands.md lists them, the order a declaration names them in. Run reads every
// one, so each is in every declaration's inputs.
export const StewardVariables: readonly string[] = [
    VariableEvent,
    VariableCandidate,
    VariableBase,
    VariableHistory,
    VariableTask,
    VariableBaseline,
    VariableCache,
    VariableReplay,
    VariableBuiltFrom,
];

const events: readonly EventType[] = ['Land', 'Fill', 'Push', 'Ask'];

const replays: readonly ReplayType[] = ['Kept', 'None'];

const builds: readonly BuiltFromType[] = ['Candidate', 'Base'];

// What the runner handed the steward, each read strictly by its grammar, once, as the run begins: nothing a step does
// later moves them. A variable that isn't set is absent here, never a default, except event, whose absence means Ask,
// replay, whose absence means Kept, and builtFrom, whose absence means Candidate.
export interface InputsInterface {
    readonly event: EventType;
    // The full commit to judge when it isn't the checkout's own `HEAD`, 40 lowercase hex digits.
    readonly candidate?: string;
    // The full commit the candidate is judged against, the base's tip the runner laid it onto, 40 lowercase hex
    // digits. Absent when the runner handed none, and a step that needs one refuses, naming STEWARD_BASE, rather than
    // guess one such as `HEAD^`.
    readonly base?: string;
    // A directory holding a git repository with the candidate's history, to read only.
    readonly history?: string;
    // The task the change finishes, for a landing's message.
    readonly task?: string;
    // The JSON text the last Baseline object held, from the run that last landed on the base. Absent when the runner
    // handed none, or handed it empty to say there is none: a step says so rather than comparing with nothing.
    readonly baseline?: string;
    // A directory the steward may keep across runs on this machine. On Land and Ask it may be a copy that dies with
    // the run, so nothing written there is expected to be there next time. Under replay None a step reads nothing
    // from it, and still writes it as the event's rule says.
    readonly cache?: string;
    readonly replay: ReplayType;
    // Which commit the steward was built from. Base comes only with a base, since a steward built from a commit no
    // input names would leave a reader unable to say which steward judged.
    readonly builtFrom: BuiltFromType;
}

// Standard base64, padded, its padding bits zero, or undefined for anything else. Line breaks are passed over, as
// base64 decoders take them, and nothing else is.
export function decodeBase64Strictly(text: string): Uint8Array | undefined {
    const joined = text.replace(/[\r\n]/gu, '');
    if(!/^[A-Za-z0-9+/]*={0,2}$/u.test(joined) || joined.length % 4 !== 0) {
        return undefined;
    }
    let decoded: Uint8Array;
    try {
        decoded = base64ToBytes(joined);
    }
    catch {
        return undefined;
    }
    // Padding bits are zero exactly when the bytes encode back to the same text.
    return bytesToBase64(decoded) === joined ? decoded : undefined;
}

// Refuses a variable that doesn't name a directory. A relative path is read from the project's root. The message
// names the variable and not its value, which is a path on the machine.
function checkDirectory(variable: string, value: string, workingDirectory: string): string | undefined {
    if(value === '') {
        return `${variable} is set but empty, and names no directory`;
    }
    const path = NodePath.isAbsolute(value) ? value : NodePath.join(workingDirectory, value);
    let information: NodeFileSystem.Stats;
    try {
        information = NodeFileSystem.statSync(path);
    }
    catch {
        return `${variable} names no directory that can be read`;
    }
    if(!information.isDirectory()) {
        return `${variable} names a file, and it must name a directory`;
    }
    return undefined;
}

// Every STEWARD_ variable read by its grammar. A variable set but unreadable is refused, naming it, and never read
// as unset: the inputs, or the reason they can't be read.
export function readInputs(
    variables: ReadonlyMap<string, string>,
    workingDirectory: string,
):
    | { readonly inputs: InputsInterface; readonly problem: undefined }
    | { readonly inputs: InputsInterface; readonly problem: string } {
    const none: InputsInterface = { event: 'Ask', replay: 'Kept', builtFrom: 'Candidate' };
    const eventText = variables.get(VariableEvent);
    let event: EventType = 'Ask';
    if(eventText !== undefined) {
        const known = events.find((candidate) => candidate === eventText);
        if(known === undefined) {
            return {
                inputs: none,
                problem: `${VariableEvent} is ${JSON.stringify(eventText)}, and an event is Land, Fill, Push or Ask`,
            };
        }
        event = known;
    }
    const candidate = variables.get(VariableCandidate);
    if(candidate !== undefined && !isLowercaseHex(candidate, 40)) {
        return {
            inputs: none,
            problem: `${VariableCandidate} is ${JSON.stringify(candidate)}, and a commit is 40 lowercase hex digits`,
        };
    }
    const base = variables.get(VariableBase);
    if(base !== undefined && !isLowercaseHex(base, 40)) {
        return {
            inputs: none,
            problem: `${VariableBase} is ${JSON.stringify(base)}, and a commit is 40 lowercase hex digits`,
        };
    }
    const history = variables.get(VariableHistory);
    if(history !== undefined) {
        const problem = checkDirectory(VariableHistory, history, workingDirectory);
        if(problem !== undefined) {
            return { inputs: none, problem };
        }
    }
    const task = variables.get(VariableTask);
    // A task has no grammar of its own, but an empty one names no task, and a set variable is never read as unset.
    if(task === '') {
        return { inputs: none, problem: `${VariableTask} is set but empty, and names no task` };
    }
    let baseline: string | undefined;
    const baselineText = variables.get(VariableBaseline);
    if(baselineText !== undefined && baselineText !== '') {
        const decoded = decodeBase64Strictly(baselineText);
        if(decoded === undefined) {
            return { inputs: none, problem: `${VariableBaseline} isn't base64` };
        }
        const parsed = parseStrictJsonBytes(decoded);
        if(parsed === undefined) {
            return { inputs: none, problem: `${VariableBaseline} is base64, but what it holds isn't JSON` };
        }
        baseline = parsed.text;
    }
    const cache = variables.get(VariableCache);
    if(cache !== undefined) {
        const problem = checkDirectory(VariableCache, cache, workingDirectory);
        if(problem !== undefined) {
            return { inputs: none, problem };
        }
    }
    const replayText = variables.get(VariableReplay);
    let replay: ReplayType = 'Kept';
    if(replayText !== undefined) {
        const known = replays.find((candidateReplay) => candidateReplay === replayText);
        if(known === undefined) {
            return {
                inputs: none,
                problem: `${VariableReplay} is ${JSON.stringify(replayText)}, and a replay is Kept or None`,
            };
        }
        replay = known;
    }
    const builtFromText = variables.get(VariableBuiltFrom);
    let builtFrom: BuiltFromType = 'Candidate';
    if(builtFromText !== undefined) {
        const known = builds.find((candidateBuild) => candidateBuild === builtFromText);
        if(known === undefined) {
            return {
                inputs: none,
                problem: `${VariableBuiltFrom} is ${JSON.stringify(builtFromText)}, and a build is Candidate or Base`,
            };
        }
        builtFrom = known;
    }
    if(builtFrom === 'Base' && base === undefined) {
        return {
            inputs: none,
            problem: `${VariableBuiltFrom} is Base and ${VariableBase} is unset, so no input names the commit the steward was built from`,
        };
    }
    return {
        inputs: {
            event,
            replay,
            builtFrom,
            ...(candidate !== undefined ? { candidate } : {}),
            ...(base !== undefined ? { base } : {}),
            ...(history !== undefined ? { history } : {}),
            ...(task !== undefined ? { task } : {}),
            ...(baseline !== undefined ? { baseline } : {}),
            ...(cache !== undefined ? { cache } : {}),
        },
        problem: undefined,
    };
}
