/*
 * Looking up the addresses a host name stands for, as the system looks them up, the hosts file and a `.local` name
 * included, answering a value rather than throwing, within a deadline. Node's lookup has no deadline of its own and
 * can't be cancelled, since it runs on a thread of the system's, so a caller waiting on a resolver that never answers
 * waited with it. Here the deadline ends the wait, and the lookup's late answer is let go.
 *
 * Resolving asks the DNS servers themselves, through a resolver of the call's own rather than the system's lookup, so
 * the hosts file and `.local` names play no part: for a name only DNS answers, as a seed that names other machines.
 * Its queries can be cancelled, so a deadline or a stop ends them rather than only the wait. A deadline is timed on the
 * clock in effect (Clock.ts).
 *
 * Names are a capability. `Dns` is what code calls: each call asks currentDns(), the Dns runWithDns handed the work, or
 * the entered environment's (see environment/Environment.ts), DnsNativeAdapter (DnsNativeAdapter.ts) in Node's, the
 * system's own lookup and resolvers, outside every run, so a test can run its work against a resolver of its own
 * without one call site changing. A Dns adapter is only the world's lookup and resolver, answering the world's codes as
 * values; the deadline, the stop, both families and the failure's kind and words are built here once, for every world.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { failureKindFromSystemNameAmong } from '@nexus/source/system/SystemFailure';
import { Clock, type ClockTimerInterface } from '@nexus/source/time/Clock';

export type DnsAddressFamilyType = 'IpV4' | 'IpV6';

export interface DnsAddressInterface {
    readonly address: string;
    readonly family: DnsAddressFamilyType;
}

export interface DnsLookupOptionsInterface {
    // Only addresses of this family; absent is both, in the order the system prefers.
    readonly family?: DnsAddressFamilyType;
    // How long the lookup may take before it answers TimedOut. Absent is the system's own limit.
    readonly timeoutInMilliseconds?: number;
    // Ends the wait when aborted, answering Stopped.
    readonly stop?: AbortSignal;
}

export interface DnsResolveOptionsInterface {
    // Only addresses of this family; absent asks for both at once, IPv4's first in the answer.
    readonly family?: DnsAddressFamilyType;
    // How long the queries may take before they are cancelled and resolve answers TimedOut. Absent is the resolver's
    // own limit, a few seconds a server, tried more than once.
    readonly timeoutInMilliseconds?: number;
    // Cancels the queries when aborted, answering Stopped.
    readonly stop?: AbortSignal;
}

/*
 * Why a lookup or a resolve failed, as a closed set:
 * - NotFound: no host has the name (`ENOTFOUND`, `EAI_NONAME`).
 * - NoAddress: the name exists, but has no address of the family asked for, or none at all (`ENODATA`, `EAI_NODATA`,
 *   or an answer that holds no address).
 * - TryAgain: the name couldn't be looked up just now, for a reason the resolver didn't say, as with no network
 *   (`EAI_AGAIN`).
 * - Unreachable: the DNS server failed or refused the query (`ESERVFAIL`, `ECONNREFUSED`, `EREFUSED`).
 * - TimedOut: timeoutInMilliseconds passed first, or the DNS servers didn't answer within the resolver's own limit
 *   (`ETIMEOUT`).
 * - Stopped: the caller's stop was aborted first, or the queries were cancelled (`ECANCELLED`).
 * - Other: any other code, named in the message and in code.
 */
export type DnsFailureKindType =
    'NotFound' | 'NoAddress' | 'TryAgain' | 'Unreachable' | 'TimedOut' | 'Stopped' | 'Other';

export interface DnsFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: DnsFailureKindType;
    // Names the host: "cannot look up printer.local: no such host (ENOTFOUND)".
    readonly message: string;
    // The system's name for why, as the Dns in effect gave it; undefined for TimedOut and Stopped.
    readonly code: string | undefined;
}

export type DnsAddressesResultType =
    { readonly outcome: 'Success'; readonly addresses: readonly DnsAddressInterface[] } | DnsFailureInterface;

/*
 * What a world answers one query: the addresses found, or the world's own name for why there are none, `POSIX`'s or
 * the resolver's (`ENOTFOUND`, `EAI_AGAIN`, `ECANCELLED`), which Dns reads into a kind. An answer that holds no address
 * is a success the world may give; Dns reads it as NoAddress.
 */
export type DnsAdapterAnswerType =
    | { readonly outcome: 'Success'; readonly addresses: readonly DnsAddressInterface[] }
    | { readonly outcome: 'Failure'; readonly code: string | undefined };

// A resolver asking the DNS servers, for one resolve's queries alone, so cancelling them cancels no other call's.
export interface DnsAdapterResolverInterface {
    // The addresses a name's records of the family hold, its `A` records for IpV4 and its `AAAA` records for IpV6.
    readonly resolve: (hostName: string, family: DnsAddressFamilyType) => Promise<DnsAdapterAnswerType>;
    // Cancels every query still waiting, each then answering `ECANCELLED`.
    readonly cancel: () => void;
}

/*
 * What a world provides for names: the system's lookup, and a resolver of a call's own. Each answers what the world
 * said and nothing more; the deadline, the stop, the merge of both families and the words a failure is said in are
 * Dns's own, the same in every world. A bad argument is still a bug, and a primitive throws it.
 */
export interface DnsAdapterInterface {
    // Every address the system's lookup gives a name, the hosts file and `.local` names included, of the family, or
    // of both, in the order the system prefers, when family is undefined.
    readonly lookup: (hostName: string, family: DnsAddressFamilyType | undefined) => Promise<DnsAdapterAnswerType>;
    readonly openResolver: () => DnsAdapterResolverInterface;
}

// The kinds of the shared dictionary a lookup's code may say, as `ENOTFOUND` says NotFound; any other reads as Other.
const dnsKindsFromSystem = [
    'NotFound',
    'NoAddress',
    'TryAgain',
    'Unreachable',
    'TimedOut',
] as const satisfies readonly DnsFailureKindType[];

/*
 * The codes a lookup reads its own way, before the shared dictionary: the resolver spells its refusal `ECONNREFUSED`,
 * as a socket spells nothing listening, but here it means the resolver turned the query away, and `ECANCELLED` is this
 * call cancelling its own queries. A map rather than an object, so a code such as `constructor` reads nothing from a
 * prototype.
 */
const dnsKindOfCode: ReadonlyMap<string, DnsFailureKindType> = new Map<string, DnsFailureKindType>([
    ['ECONNREFUSED', 'Unreachable'],
    ['ECANCELLED', 'Stopped'],
]);

// The words each code a lookup knows is said in; any other code is named as it is.
const codeWords: ReadonlyMap<string, string> = new Map([
    ['ENOTFOUND', 'no such host'],
    ['EAI_NONAME', 'no such host'],
    ['ENODATA', 'no address of the family asked for'],
    ['EAI_AGAIN', 'the name could not be looked up just now'],
    ['ESERVFAIL', 'the resolver failed'],
    ['ECONNREFUSED', 'the resolver refused'],
    ['EREFUSED', 'the DNS server refused'],
    ['ETIMEOUT', 'the DNS servers did not answer'],
    ['ECANCELLED', 'the query was cancelled'],
]);

/*
 * How sure a failure is that the name has no address, least first, so the more telling of two is the less sure. No
 * such name and no address of a family are equally sure, so of the two the first family asked's is said.
 */
const failureTelling: Readonly<Record<DnsFailureKindType, number>> = {
    NotFound: 0,
    NoAddress: 0,
    Other: 1,
    TryAgain: 2,
    Unreachable: 3,
    Stopped: 4,
    TimedOut: 5,
};

// How a family is named in a message.
const familyWords: Readonly<Record<DnsAddressFamilyType, string>> = { IpV4: 'IPv4', IpV6: 'IPv6' };

function dnsFailure(failure: DnsFailureKindType, message: string, code: string | undefined): DnsFailureInterface {
    return { outcome: 'Failure', failure, message, code };
}

// What a code a world answered means, its words after "cannot <doing> <name>: ".
function reasonOfCode(code: string | undefined): {
    readonly failure: DnsFailureKindType;
    readonly words: string;
    readonly code: string | undefined;
} {
    if(code === undefined) {
        return { failure: 'Other', words: 'failed', code };
    }
    return {
        failure: dnsKindOfCode.get(code) ?? failureKindFromSystemNameAmong(code, dnsKindsFromSystem),
        words: `${codeWords.get(code) ?? 'failed'} (${code})`,
        code,
    };
}

// Refuses a name or a timeout no call can use, the caller's defect.
function refuseUnlessUsable(hostName: string, timeoutInMilliseconds: number | undefined, doing: string): void {
    if(hostName === '') {
        throw new TypeError(`a host name to ${doing} must not be empty`);
    }
    if(timeoutInMilliseconds !== undefined && (!Number.isFinite(timeoutInMilliseconds) || timeoutInMilliseconds < 0)) {
        throw new RangeError(
            `timeoutInMilliseconds must be a finite number no less than zero, not ${String(timeoutInMilliseconds)}`,
        );
    }
}

/*
 * Settles with the failure the first of the deadline, timed on the clock in effect, and the stop makes, and lets go of
 * both when release is called. doing and done name the call in its messages: "cannot look up x in 50 ms", "looking up
 * x was stopped".
 */
function limitOf(
    words: { readonly doing: string; readonly done: string },
    options: { readonly timeoutInMilliseconds?: number; readonly stop?: AbortSignal },
): { readonly reached: Promise<DnsFailureInterface>; readonly release: () => void } {
    const reached = Promise.withResolvers<DnsFailureInterface>();
    const stopped = function(): void {
        reached.resolve(dnsFailure('Stopped', `${words.done} was stopped`, undefined));
    };
    const timer: ClockTimerInterface | undefined =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : Clock.schedule(function() {
                  reached.resolve(
                      dnsFailure(
                          'TimedOut',
                          `cannot ${words.doing} in ${String(options.timeoutInMilliseconds)} ms`,
                          undefined,
                      ),
                  );
              }, options.timeoutInMilliseconds);
    options.stop?.addEventListener('abort', stopped, { once: true });
    return {
        reached: reached.promise,
        release: function() {
            timer?.cancel();
            options.stop?.removeEventListener('abort', stopped);
        },
    };
}

// One family's addresses from a resolver, or why there are none.
type FamilyResolvedType =
    | { readonly outcome: 'Success'; readonly addresses: readonly DnsAddressInterface[] }
    | {
          readonly outcome: 'Failure';
          readonly family: DnsAddressFamilyType;
          readonly failure: DnsFailureKindType;
          readonly words: string;
          readonly code: string | undefined;
      };

async function resolveFamily(
    resolver: DnsAdapterResolverInterface,
    hostName: string,
    family: DnsAddressFamilyType,
): Promise<FamilyResolvedType> {
    const answer = await resolver.resolve(hostName, family);
    if(answer.outcome === 'Failure') {
        return { outcome: 'Failure', family, ...reasonOfCode(answer.code) };
    }
    if(answer.addresses.length === 0) {
        return { outcome: 'Failure', family, failure: 'NoAddress', words: 'no address', code: undefined };
    }
    return { outcome: 'Success', addresses: answer.addresses };
}

// The addresses dns's lookup gives a name, or why there are none.
async function lookUpWith(
    dns: DnsAdapterInterface,
    hostName: string,
    options: DnsLookupOptionsInterface,
): Promise<DnsAddressesResultType> {
    const answer = await dns.lookup(hostName, options.family);
    if(answer.outcome === 'Failure') {
        const reason = reasonOfCode(answer.code);
        return dnsFailure(reason.failure, `cannot look up ${hostName}: ${reason.words}`, reason.code);
    }
    if(answer.addresses.length === 0) {
        return dnsFailure('NoAddress', `cannot look up ${hostName}: no address`, undefined);
    }
    return { outcome: 'Success', addresses: answer.addresses };
}

// Every family asked at once; the addresses any found, in the order asked, or the more telling failure.
async function resolveWith(
    resolver: DnsAdapterResolverInterface,
    hostName: string,
    options: DnsResolveOptionsInterface,
): Promise<DnsAddressesResultType> {
    const families: readonly DnsAddressFamilyType[] =
        options.family === undefined ? ['IpV4', 'IpV6'] : [options.family];
    const answers = await Promise.all(
        families.map(function(family) {
            return resolveFamily(resolver, hostName, family);
        }),
    );
    const addresses = answers.flatMap(function(answer) {
        return answer.outcome === 'Success' ? answer.addresses : [];
    });
    if(addresses.length > 0) {
        return { outcome: 'Success', addresses };
    }
    // Every family answered a failure here, since a success holds at least one address, so there is one at least.
    const failures = answers.flatMap(function(answer) {
        return answer.outcome === 'Failure' ? [answer] : [];
    });
    const telling = failures.reduce(function(most, failure) {
        return failureTelling[failure.failure] > failureTelling[most.failure] ? failure : most;
    });
    const words =
        failures.length === 1
            ? telling.words
            : failures
                  .map(function(failure) {
                      return `${familyWords[failure.family]} ${failure.words}`;
                  })
                  .join('; ');
    return dnsFailure(telling.failure, `cannot resolve ${hostName}: ${words}`, telling.code);
}

const dnses = defineCapability<DnsAdapterInterface>('Dns', function(environment) {
    return environment.dns;
});

// The Dns this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentDns(): DnsAdapterInterface {
    return dnses.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against dns, answering what work answers.
export function runWithDns<Result>(dns: DnsAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ dns }, work);
}

/**
 * The addresses a host name stands for, at least one, through the lookup of the Dns in effect. An address given as the
 * name answers itself.
 *
 * @example
 * const looked = await Dns.lookup(`${room}.local`, { family: 'IpV4', timeoutInMilliseconds: 2_000 });
 * if(looked.outcome === 'Failure') return looked;
 * const address = looked.addresses[0];
 */
async function dnsLookup(hostName: string, options: DnsLookupOptionsInterface = {}): Promise<DnsAddressesResultType> {
    refuseUnlessUsable(hostName, options.timeoutInMilliseconds, 'look up');
    if(options.stop?.aborted === true) {
        return dnsFailure('Stopped', `looking up ${hostName} was stopped`, undefined);
    }
    const limit = limitOf({ doing: `look up ${hostName}`, done: `looking up ${hostName}` }, options);
    try {
        // The lookup can't be cancelled, so a limit reached first leaves it to finish on its own, and the race lets its
        // late answer go.
        return await Promise.race([lookUpWith(currentDns(), hostName, options), limit.reached]);
    }
    finally {
        limit.release();
    }
}

/**
 * The addresses the DNS servers give a name, at least one, through a resolver of the call's own from the Dns in
 * effect, asked for its IPv4 (`A`) and IPv6 (`AAAA`) records at once unless a family is given. Both asked, either
 * answering any address is a success; with neither, the failure is the more telling of the two, a name both say has no
 * address being NoAddress, and the message says each.
 *
 * @example
 * const resolved = await Dns.resolve('seed.example.org.', { timeoutInMilliseconds: 5_000 });
 * if(resolved.outcome === 'Failure') return resolved;
 */
async function dnsResolve(hostName: string, options: DnsResolveOptionsInterface = {}): Promise<DnsAddressesResultType> {
    refuseUnlessUsable(hostName, options.timeoutInMilliseconds, 'resolve');
    if(options.stop?.aborted === true) {
        return dnsFailure('Stopped', `resolving ${hostName} was stopped`, undefined);
    }
    const resolver = currentDns().openResolver();
    const limit = limitOf({ doing: `resolve ${hostName}`, done: `resolving ${hostName}` }, options);
    try {
        return await Promise.race([resolveWith(resolver, hostName, options), limit.reached]);
    }
    finally {
        limit.release();
        // A limit reached first leaves queries waiting, which this ends, so nothing is still asking once resolve has
        // answered; after every query has settled it does nothing.
        resolver.cancel();
    }
}

// Dns as callers reach it: a lookup and a resolve, each within a deadline and a stop, built over the Dns in effect.
export interface DnsInterface {
    readonly lookup: typeof dnsLookup;
    readonly resolve: typeof dnsResolve;
}

// Dns as callers reach it: each call goes to the Dns in effect.
export const Dns: DnsInterface = {
    lookup: dnsLookup,
    resolve: dnsResolve,
};
