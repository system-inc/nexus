// The variables a runner hands a steward, read strictly by their grammar (contract/Commands.md, Inputs), and how the
// steward itself was loaded, read for a cache a step can write (contract/Commands.md, The entry).

// Dependencies - Nexus
import { base64ToBytes, bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import type { StewardRunEventType } from '@nexus/source/steward/report/StewardReportObjects';
import { StewardRunEvents } from '@nexus/source/steward/report/StewardReportObjects';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { decodeStrictJsonBytes } from '@nexus/source/structured-text/json/StrictJson';
import { isLowercaseHex } from '@nexus/source/validation/StringForm';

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

export const VariableArtifacts = 'STEWARD_ARTIFACTS';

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
    VariableArtifacts,
    VariableReplay,
    VariableBuiltFrom,
];

const replays: readonly ReplayType[] = ['Kept', 'None'];

const builds: readonly BuiltFromType[] = ['Candidate', 'Base'];

// Node's compile cache, and the variable that turns tsx's cache off, as node and tsx spell them.
const nodeCompileCacheVariable = 'NODE_COMPILE_CACHE';
const nodeOptionsVariable = 'NODE_OPTIONS';
const tsxDisableCacheVariable = 'TSX_DISABLE_CACHE';

// Node's flags that load a module before the entry, each given as `--flag module` or `--flag=module`.
const moduleLoadingFlags: readonly string[] = ['--import', '--require', '-r', '--loader', '--experimental-loader'];

// What the runner handed the steward, each read strictly by its grammar, once, as the run begins: nothing a step does
// later moves them. A variable that isn't set is absent here, never a default, except event, whose absence means Ask,
// replay, whose absence means Kept, and builtFrom, whose absence means Candidate.
export interface InputsInterface {
    readonly event: StewardRunEventType;
    // The full commit to judge when it isn't the checkout's own `HEAD`, 40 lowercase hex digits.
    readonly candidate?: string;
    // The full commit the candidate is judged against, the base's tip the runner merged it onto, 40 lowercase hex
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
    // A directory the steward may keep across runs on this machine, every cache in it keyed by every input it read, so
    // what a run writes is kept, red or green. On Ask it is a copy the run drops, and for an author outside the
    // project's a layer kept only when the candidate lands, so nothing written there is expected next time. Under
    // replay None a step reads nothing from it, and still writes it as the event's rule says.
    readonly cache?: string;
    // A directory the runner hands for what a release makes, each Artifact's file written there by its name and
    // nothing else, never read back as input. Absent writes nothing, and the Artifacts are said in the report alone.
    readonly artifacts?: string;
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
    catch(error) {
        // atob refuses text that isn't base64 with an InvalidCharacterError, which the pattern above leaves it none of.
        if(error instanceof DOMException && error.name === 'InvalidCharacterError') {
            return undefined;
        }
        throw error;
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
    const path = Path.isAbsolute(value) ? value : Path.join(workingDirectory, value);
    const status = File.status(path);
    if(status.outcome === 'Failure') {
        return `${variable} names no directory that can be read`;
    }
    if(status.type !== 'Directory') {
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
    let event: StewardRunEventType = 'Ask';
    if(eventText !== undefined) {
        const known = StewardRunEvents.find((candidate) => candidate === eventText);
        if(known === undefined) {
            return {
                inputs: none,
                problem: `${VariableEvent} is ${encodeJson(eventText)}, and an event is Land, Proof, Fill, Cut, Push or Ask`,
            };
        }
        event = known;
    }
    const candidate = variables.get(VariableCandidate);
    if(candidate !== undefined && !isLowercaseHex(candidate, 40)) {
        return {
            inputs: none,
            problem: `${VariableCandidate} is ${encodeJson(candidate)}, and a commit is 40 lowercase hex digits`,
        };
    }
    // A Cut judges one commit a release will be cut from, the base itself, so a candidate beside it would name a second
    // commit to judge.
    if(event === 'Cut' && candidate !== undefined) {
        return {
            inputs: none,
            problem: `${VariableEvent} is Cut and ${VariableCandidate} is set, and a cut judges only the commit ${VariableBase} names, never a candidate`,
        };
    }
    const base = variables.get(VariableBase);
    if(base !== undefined && !isLowercaseHex(base, 40)) {
        return {
            inputs: none,
            problem: `${VariableBase} is ${encodeJson(base)}, and a commit is 40 lowercase hex digits`,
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
        const parsed = decodeStrictJsonBytes(decoded);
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
    const artifacts = variables.get(VariableArtifacts);
    if(artifacts !== undefined) {
        const problem = checkDirectory(VariableArtifacts, artifacts, workingDirectory);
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
                problem: `${VariableReplay} is ${encodeJson(replayText)}, and a replay is Kept or None`,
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
                problem: `${VariableBuiltFrom} is ${encodeJson(builtFromText)}, and a build is Candidate or Base`,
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
            ...(artifacts !== undefined ? { artifacts } : {}),
        },
        problem: undefined,
    };
}

// NODE_OPTIONS split into arguments as node splits it: at spaces, except inside double quotes, where a backslash
// takes the next character as it is.
function nodeOptionsArguments(text: string): string[] {
    const split: string[] = [];
    let current = '';
    let started = false;
    let quoted = false;
    let escaped = false;
    for(const character of text) {
        if(escaped) {
            current += character;
            escaped = false;
        }
        else if(quoted && character === '\\') {
            escaped = true;
        }
        else if(character === '"') {
            quoted = !quoted;
            started = true;
        }
        else if(!quoted && character === ' ') {
            if(started) {
                split.push(current);
            }
            current = '';
            started = false;
        }
        else {
            current += character;
            started = true;
        }
    }
    if(started) {
        split.push(current);
    }
    return split;
}

// Whether the specifier of a module node was told to load names tsx: the package by name, `tsx` or a path within it
// such as `tsx/esm`, or a file in its installed directory, as tsx's own binary hands node
// `.../node_modules/tsx/dist/loader.mjs`.
function namesTsx(specifier: string): boolean {
    if(specifier === 'tsx' || specifier.startsWith('tsx/')) {
        return true;
    }
    const segments = specifier.split(/[\\/]/u);
    return segments.some((segment, index) => segment === 'node_modules' && segments[index + 1] === 'tsx');
}

// Whether node's arguments load tsx before the entry, through any of its flags that load a module.
function loadsTsx(nodeArguments: readonly string[]): boolean {
    return nodeArguments.some(function(argument, index) {
        for(const flag of moduleLoadingFlags) {
            if(argument === flag) {
                const specifier = nodeArguments[index + 1];
                return specifier !== undefined && namesTsx(specifier);
            }
            if(argument.startsWith(`${flag}=`)) {
                return namesTsx(argument.slice(flag.length + 1));
            }
        }
        return false;
    });
}

/*
 * Refuses a steward built from the base whose own process may have been built from a cache a step's code can write
 * (contract/Commands.md, The entry): node's compile cache, NODE_COMPILE_CACHE set, or tsx loaded with its cache on,
 * named in node's execution arguments or in NODE_OPTIONS while TSX_DISABLE_CACHE isn't 1. Both caches live where a
 * candidate's code runs, so a judge read from one may be the candidate's. A steward built from the candidate is the
 * candidate's code already, and is never refused for this. The reason names the variable, or undefined when there is
 * none.
 */
export function judgeCacheProblem(
    builtFrom: BuiltFromType,
    variables: ReadonlyMap<string, string>,
    executionArguments: readonly string[],
): string | undefined {
    if(builtFrom !== 'Base') {
        return undefined;
    }
    if(variables.has(nodeCompileCacheVariable)) {
        return `this steward is built from the base and ${nodeCompileCacheVariable} is set, so node may have read it from a cache a step's code can write; the entry leaves ${nodeCompileCacheVariable} unset`;
    }
    if(variables.get(tsxDisableCacheVariable) === '1') {
        return undefined;
    }
    const tsxCacheOn = `tsx with its cache on, since ${tsxDisableCacheVariable} isn't 1, so it may have read the steward from a cache a step's code can write; the entry sets ${tsxDisableCacheVariable}=1`;
    if(loadsTsx(executionArguments)) {
        return `this steward is built from the base, and node's execution arguments load ${tsxCacheOn}`;
    }
    const nodeOptions = variables.get(nodeOptionsVariable);
    if(nodeOptions !== undefined && loadsTsx(nodeOptionsArguments(nodeOptions))) {
        return `this steward is built from the base, and ${nodeOptionsVariable} loads ${tsxCacheOn}`;
    }
    return undefined;
}
