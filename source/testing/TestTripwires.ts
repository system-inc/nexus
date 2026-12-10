/*
 * Tripwires for a test run: Date.now, Math.random, setTimeout and setInterval replaced with versions that say who
 * called them when a test case reaches one, so a test's manual clock or seeded random that never reached the code
 * under test is caught. They only catch the leak, never stand in for anything: a call that doesn't trip goes on to the
 * platform's own, and the code is moved onto the Clock or Random capability (#5py0sev).
 *
 * They are off unless NEXUS_TEST_TRIPWIRES asks for them, and then patch the globals for the whole process:
 * - Throw: a call trips by throwing a BugError naming the caller and the capability call to use.
 * - Record: a call trips by writing one line to standard error, once for each caller in each case, and goes on to the
 *   platform's own, so a whole suite runs and every leak is listed.
 *
 * Only a call from inside a running test case, made by the house's own code, trips. A call from Node itself or from a
 * package in node_modules, or from one of nexus's adapters, Native files or native bindings (an adapter of a capability
 * and the native helpers and bindings it builds on, which reach the platform by design, as
 * time/clock/ClockNativeAdapter.ts and system/machine/MachineNativeBindings.ts) goes through, as does any call outside
 * a test case, the runner's own.
 */

// Dependencies - Nexus
import { BugError } from '@nexus/source/errors/Bug';

// How the tripwires act, or Off.
export type TestTripwiresModeType = 'Off' | 'Throw' | 'Record';

// The variable that turns the tripwires on.
export const TestTripwiresVariable = 'NEXUS_TEST_TRIPWIRES';

// The mode a value of NEXUS_TEST_TRIPWIRES asks for; anything but Throw or Record is Off.
export function testTripwiresMode(value: string | undefined): TestTripwiresModeType {
    return value === 'Throw' || value === 'Record' ? value : 'Off';
}

// A platform call a tripwire watches, and the capability call to use instead, as a trip says them.
interface PlatformCallInterface {
    readonly name: string;
    readonly use: string;
}

const platformCalls = {
    dateNow: { name: 'Date.now', use: 'Clock.nowInMilliseconds()' },
    mathRandom: { name: 'Math.random', use: 'Random.fraction()' },
    setTimeout: { name: 'setTimeout', use: 'Clock.schedule(work, delayInMilliseconds)' },
    setInterval: { name: 'setInterval', use: 'Clock.scheduleRepeating(work, intervalInMilliseconds)' },
} satisfies Record<string, PlatformCallInterface>;

// The frames that may make a platform call: Node's own, packages, nexus's adapters, Native files and native bindings,
// and these tripwires.
const passingCallerPatterns: readonly RegExp[] = [
    /^node:/u,
    /\/node_modules\//u,
    /\/nexus\/source\/.*\/[^/]*Adapter\.ts$/u,
    /\/nexus\/source\/.*\/Native[^/]*\.ts$/u,
    /\/nexus\/source\/.*\/[^/]*NativeBindings\.ts$/u,
    /\/nexus\/source\/testing\/TestTripwires\.ts$/u,
];

// The file, line and column of the code that called wrapper, or undefined when the stack names none.
function callerOf(wrapper: (...values: never[]) => unknown): string | undefined {
    const holder: { stack?: string } = {};
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 1;
    Error.captureStackTrace(holder, wrapper);
    Error.stackTraceLimit = limit;
    const frame = (holder.stack ?? '').split('\n')[1] ?? '';
    return /\(?((?:file:\/\/|node:)?[^()\s]+:\d+:\d+)\)?\s*$/u.exec(frame)?.[1]?.replace(/^file:\/\//u, '');
}

// Whether a caller is the house's own code, which a tripwire is for.
function isHouseCode(caller: string | undefined): caller is string {
    if(caller === undefined) {
        return false;
    }
    const file = caller.replace(/:\d+:\d+$/u, '');
    return (
        file.startsWith('/') &&
        !passingCallerPatterns.some(function(pattern) {
            return pattern.test(file);
        })
    );
}

export interface TestTripwiresOptionsInterface {
    readonly mode: TestTripwiresModeType;
    // The name of the test case running now, or undefined outside every case, where nothing trips.
    readonly runningCase: () => string | undefined;
    // Where Record writes a trip, standard error unless a test hands its own.
    readonly write?: (line: string) => void;
}

// Writes a line to standard error.
function writeToStandardError(line: string): void {
    process.stderr.write(`${line}\n`);
}

/*
 * Lays the tripwires over the globals, as mode says; Off lays none. Answers a function that puts the globals back, for
 * a test of the tripwires themselves.
 */
export function installTestTripwires(options: TestTripwiresOptionsInterface): () => void {
    if(options.mode === 'Off') {
        return function() {
            // Nothing was laid, so nothing is put back.
        };
    }
    const write = options.write ?? writeToStandardError;
    const recorded = new Set<string>();
    // Trips when the caller is the house's own code inside a test case, by mode.
    const trip = function(platformCall: PlatformCallInterface, wrapper: (...values: never[]) => unknown): void {
        const caseName = options.runningCase();
        if(caseName === undefined) {
            return;
        }
        const caller = callerOf(wrapper);
        if(!isHouseCode(caller)) {
            return;
        }
        if(options.mode === 'Throw') {
            throw new BugError(
                `${platformCall.name} was called from ${caller} in a test case; use ${platformCall.use}`,
            );
        }
        const key = `${platformCall.name} ${caller} ${caseName}`;
        if(!recorded.has(key)) {
            recorded.add(key);
            write(
                `nexus tripwire: ${platformCall.name} from ${caller} in '${caseName}' of ${process.argv[1] ?? 'no file'}`,
            );
        }
    };

    const originalDateNow = Date.now;
    const originalMathRandom = Math.random;
    const originalSetTimeout = globalThis.setTimeout;
    const originalSetInterval = globalThis.setInterval;

    const dateNow = function(): number {
        trip(platformCalls.dateNow, dateNow);
        return originalDateNow.call(Date);
    };
    const mathRandom = function(): number {
        trip(platformCalls.mathRandom, mathRandom);
        return originalMathRandom.call(Math);
    };
    const setTimeoutTripped = function(...values: Parameters<typeof setTimeout>): ReturnType<typeof setTimeout> {
        trip(platformCalls.setTimeout, setTimeoutTripped);
        return originalSetTimeout(...values);
    };
    const setIntervalTripped = function(...values: Parameters<typeof setInterval>): ReturnType<typeof setInterval> {
        trip(platformCalls.setInterval, setIntervalTripped);
        return originalSetInterval(...values);
    };
    // The originals' own properties, as the promisified form util.promisify finds on setTimeout, stay on the wrappers.
    Object.defineProperties(setTimeoutTripped, Object.getOwnPropertyDescriptors(originalSetTimeout));
    Object.defineProperties(setIntervalTripped, Object.getOwnPropertyDescriptors(originalSetInterval));

    Date.now = dateNow;
    Math.random = mathRandom;
    Reflect.set(globalThis, 'setTimeout', setTimeoutTripped);
    Reflect.set(globalThis, 'setInterval', setIntervalTripped);
    return function() {
        Date.now = originalDateNow;
        Math.random = originalMathRandom;
        Reflect.set(globalThis, 'setTimeout', originalSetTimeout);
        Reflect.set(globalThis, 'setInterval', originalSetInterval);
    };
}
