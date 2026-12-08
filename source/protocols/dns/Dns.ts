/*
 * Looking up the addresses a host name stands for, as the system looks them up, the hosts file and a `.local` name
 * included, answering a value rather than throwing, within a deadline. Node's lookup has no deadline of its own and
 * can't be cancelled, since it runs on a thread of the system's, so a caller waiting on a resolver that never answers
 * waited with it. Here the deadline ends the wait, and the lookup's late answer is let go.
 *
 * `Dns` is a const typed by DnsInterface, so code that looks names up can later be handed one rather than import it;
 * dnsOver makes one over another lookup, as a test's own.
 */

// Dependencies - Node
import * as NodeDnsPromises from 'node:dns/promises';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';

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

/*
 * Why a lookup failed, as a closed set:
 * - NotFound: no address has the name (`ENOTFOUND`, `EAI_NONAME`, `ENODATA`).
 * - Unreachable: the name couldn't be looked up just now, as with no network or a resolver that didn't answer
 *   (`EAI_AGAIN`, `ESERVFAIL`, `ECONNREFUSED`).
 * - TimedOut: timeoutInMilliseconds passed first.
 * - Stopped: the caller's stop was aborted first.
 * - Other: any other code, named in the message and in code.
 */
export type DnsFailureKindType = 'NotFound' | 'Unreachable' | 'TimedOut' | 'Stopped' | 'Other';

export interface DnsFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: DnsFailureKindType;
    // Names the host: "cannot look up printer.local: no such host (ENOTFOUND)".
    readonly message: string;
    // The system's name for why, as Node gave it; undefined for TimedOut and Stopped.
    readonly code: string | undefined;
}

export type DnsLookupResultType =
    { readonly outcome: 'Success'; readonly addresses: readonly DnsAddressInterface[] } | DnsFailureInterface;

export interface DnsInterface {
    /**
     * The addresses a host name stands for, at least one. An address given as the name answers itself.
     *
     * @example
     * const looked = await Dns.lookup(`${room}.local`, { family: 'IpV4', timeoutInMilliseconds: 2_000 });
     * if(looked.outcome === 'Failure') return looked;
     * const address = looked.addresses[0];
     */
    readonly lookup: (hostName: string, options?: DnsLookupOptionsInterface) => Promise<DnsLookupResultType>;
}

// A lookup of every address a name has, as Node's own: what dnsOver looks up through.
export type DnsSystemLookupType = (
    hostName: string,
    options: { readonly all: true; readonly family: 0 | 4 | 6 },
) => Promise<readonly { readonly address: string; readonly family: number }[]>;

// The codes each kind other than Other is said in, with their words.
const kindOfCode: Readonly<Partial<Record<string, { readonly failure: DnsFailureKindType; readonly words: string }>>> =
    {
        ENOTFOUND: { failure: 'NotFound', words: 'no such host' },
        EAI_NONAME: { failure: 'NotFound', words: 'no such host' },
        ENODATA: { failure: 'NotFound', words: 'no address of the family asked for' },
        EAI_AGAIN: { failure: 'Unreachable', words: 'the name could not be looked up just now' },
        ESERVFAIL: { failure: 'Unreachable', words: 'the resolver failed' },
        ECONNREFUSED: { failure: 'Unreachable', words: 'the resolver refused' },
    };

const familyNumbers: Readonly<Record<DnsAddressFamilyType, 4 | 6>> = { IpV4: 4, IpV6: 6 };

function dnsFailure(failure: DnsFailureKindType, message: string, code: string | undefined): DnsFailureInterface {
    return { outcome: 'Failure', failure, message, code };
}

// Settles with the failure the first of the deadline and the stop makes, and lets go of both when release is called.
function limitOf(
    hostName: string,
    options: DnsLookupOptionsInterface,
): { readonly reached: Promise<DnsFailureInterface>; readonly release: () => void } {
    const reached = Promise.withResolvers<DnsFailureInterface>();
    const stopped = function(): void {
        reached.resolve(dnsFailure('Stopped', `looking up ${hostName} was stopped`, undefined));
    };
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : setTimeout(function() {
                  reached.resolve(
                      dnsFailure(
                          'TimedOut',
                          `cannot look up ${hostName} in ${String(options.timeoutInMilliseconds)} ms`,
                          undefined,
                      ),
                  );
              }, options.timeoutInMilliseconds);
    options.stop?.addEventListener('abort', stopped, { once: true });
    return {
        reached: reached.promise,
        release: function() {
            clearTimeout(timer);
            options.stop?.removeEventListener('abort', stopped);
        },
    };
}

// A Dns that looks names up through the lookup given.
export function dnsOver(systemLookup: DnsSystemLookupType): DnsInterface {
    async function lookUp(hostName: string, options: DnsLookupOptionsInterface): Promise<DnsLookupResultType> {
        try {
            const found = await systemLookup(hostName, {
                all: true,
                family: options.family === undefined ? 0 : familyNumbers[options.family],
            });
            const addresses = found.map(function(entry): DnsAddressInterface {
                return { address: entry.address, family: entry.family === 6 ? 'IpV6' : 'IpV4' };
            });
            if(addresses.length === 0) {
                return dnsFailure('NotFound', `cannot look up ${hostName}: no address`, undefined);
            }
            return { outcome: 'Success', addresses };
        }
        catch(error) {
            // A bad argument is Node's TypeError, a bug; anything else the lookup throws is the system saying no.
            rethrowIfBug(error);
            const code = isErrorNumberException(error) ? error.code : undefined;
            const known = code === undefined ? undefined : kindOfCode[code];
            if(known !== undefined) {
                return dnsFailure(known.failure, `cannot look up ${hostName}: ${known.words} (${String(code)})`, code);
            }
            return dnsFailure(
                'Other',
                `cannot look up ${hostName}: failed${code === undefined ? '' : ` (${code})`}`,
                code,
            );
        }
    }

    return {
        lookup: async function(hostName, options = {}) {
            if(hostName === '') {
                throw new TypeError('a host name to look up must not be empty');
            }
            if(
                options.timeoutInMilliseconds !== undefined &&
                (!Number.isFinite(options.timeoutInMilliseconds) || options.timeoutInMilliseconds < 0)
            ) {
                throw new RangeError(
                    `timeoutInMilliseconds must be a finite number no less than zero, not ${String(options.timeoutInMilliseconds)}`,
                );
            }
            if(options.stop?.aborted === true) {
                return dnsFailure('Stopped', `looking up ${hostName} was stopped`, undefined);
            }
            const limit = limitOf(hostName, options);
            try {
                // The lookup can't be cancelled, so a limit reached first leaves it to finish on its own; the race
                // has heard its answer by then, so even a failure it ends in is let go quietly.
                return await Promise.race([lookUp(hostName, options), limit.reached]);
            }
            finally {
                limit.release();
            }
        },
    };
}

// The system's own, through Node.
const systemDns = dnsOver(function(hostName, options) {
    return NodeDnsPromises.lookup(hostName, { all: true, family: options.family });
});

export const Dns: DnsInterface = {
    lookup: systemDns.lookup,
};
