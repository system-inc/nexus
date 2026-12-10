// Holds Dns.lookup and Dns.resolve to what they answer, over lookups and resolvers each case hands in, so no case asks
// the machine's resolver or a DNS server; the one case that runs the system's own looks up an address given as the
// name, which no resolver is asked about.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    currentDns,
    Dns,
    type DnsAdapterAnswerType,
    type DnsAdapterInterface,
    type DnsAdapterResolverInterface,
    type DnsLookupOptionsInterface,
    type DnsResolveOptionsInterface,
    runWithDns,
} from '@nexus/source/protocols/Dns';
import { DnsNativeAdapter } from '@nexus/source/protocols/dns/DnsNativeAdapter';
import { Test } from '@nexus/source/testing/Test';

// A Dns whose lookup is the one given, and whose resolver is never opened here.
function dnsOverLookup(lookup: DnsAdapterInterface['lookup']): DnsAdapterInterface {
    return {
        lookup,
        openResolver: function() {
            throw new Error('a lookup case opened a resolver');
        },
    };
}

// What Dns.lookup answers with dns in effect.
function lookUpThrough(
    dns: DnsAdapterInterface,
    hostName: string,
    options?: DnsLookupOptionsInterface,
): ReturnType<typeof Dns.lookup> {
    return runWithDns(dns, function() {
        return Dns.lookup(hostName, options);
    });
}

// A lookup that never answers, as one whose resolver never does.
function hangingLookup(): Promise<DnsAdapterAnswerType> {
    return Promise.withResolvers<DnsAdapterAnswerType>().promise;
}

// What a fake resolver answers a name: its addresses, a code to fail with, or Hang for a query that waits until
// cancelled, as one to a server that never answers.
type FakeAnswerType = readonly string[] | { readonly code: string } | 'Hang';

/*
 * A resolver answering from a table, as Node's c-ares one does: a name not in the table has no such host, and cancel
 * answers every query still waiting `ECANCELLED`. It keeps the names asked, by family, and how many times it was opened
 * and cancelled, and resolve asks Dns.resolve with it in effect.
 */
function fakeResolverSystem(answers: Readonly<Record<string, { ipV4?: FakeAnswerType; ipV6?: FakeAnswerType }>>): {
    readonly dns: DnsAdapterInterface;
    readonly resolve: (hostName: string, options?: DnsResolveOptionsInterface) => ReturnType<typeof Dns.resolve>;
    readonly asked: string[];
    readonly opened: { count: number };
    readonly cancelled: { count: number; queries: number };
} {
    const asked: string[] = [];
    const opened = { count: 0 };
    const cancelled = { count: 0, queries: 0 };

    function openResolver(): DnsAdapterResolverInterface {
        opened.count++;
        const waiting = new Set<(answer: DnsAdapterAnswerType) => void>();
        return {
            resolve: function(hostName, family) {
                asked.push(`${family === 'IpV4' ? 'A' : 'AAAA'} ${hostName}`);
                const fakeAnswer = family === 'IpV4' ? answers[hostName]?.ipV4 : answers[hostName]?.ipV6;
                if(fakeAnswer === 'Hang') {
                    const query = Promise.withResolvers<DnsAdapterAnswerType>();
                    waiting.add(query.resolve);
                    return query.promise;
                }
                if(fakeAnswer === undefined) {
                    return Promise.resolve({ outcome: 'Failure', code: 'ENOTFOUND' });
                }
                if('code' in fakeAnswer) {
                    return Promise.resolve({ outcome: 'Failure', code: fakeAnswer.code });
                }
                return Promise.resolve({
                    outcome: 'Success',
                    addresses: fakeAnswer.map(function(address) {
                        return { address, family };
                    }),
                });
            },
            cancel: function() {
                cancelled.count++;
                for(const answer of waiting) {
                    cancelled.queries++;
                    answer({ outcome: 'Failure', code: 'ECANCELLED' });
                }
                waiting.clear();
            },
        };
    }

    const dns: DnsAdapterInterface = {
        lookup: function() {
            throw new Error('a resolve case looked a name up');
        },
        openResolver,
    };
    return {
        dns,
        resolve: function(hostName, options) {
            return runWithDns(dns, function() {
                return Dns.resolve(hostName, options);
            });
        },
        asked,
        opened,
        cancelled,
    };
}

Test.group('lookup', function() {
    Test.case('answers every address the lookup found, of the family asked for', async function(testContext) {
        const systemLookup = testContext.fake<
            Parameters<DnsAdapterInterface['lookup']>,
            ReturnType<DnsAdapterInterface['lookup']>
        >(async function() {
            return {
                outcome: 'Success',
                addresses: [
                    { address: '192.168.1.20', family: 'IpV4' },
                    { address: 'fe80::1', family: 'IpV6' },
                ],
            };
        });
        const result = await lookUpThrough(dnsOverLookup(systemLookup), 'printer.local', { family: 'IpV4' });
        Assert.succeeded(result);
        Assert.equal(result.addresses, [
            { address: '192.168.1.20', family: 'IpV4' },
            { address: 'fe80::1', family: 'IpV6' },
        ]);
        Assert.equal(systemLookup.calls, [['printer.local', 'IpV4']]);
    });

    Test.case('answers NoAddress when the lookup found none', async function() {
        const result = await lookUpThrough(
            dnsOverLookup(async function() {
                return { outcome: 'Success', addresses: [] };
            }),
            'printer.local',
        );
        Assert.failed(result, { message: 'cannot look up printer.local: no address' });
        Assert.equal(result.failure, 'NoAddress');
        Assert.equal(result.code, undefined);
    });

    Test.table(
        'answers the failure a code means, naming the host',
        [
            { name: 'no such host', code: 'ENOTFOUND', failure: 'NotFound', words: 'no such host (ENOTFOUND)' },
            {
                name: 'a name with no address of the family',
                code: 'ENODATA',
                failure: 'NoAddress',
                words: 'no address of the family asked for (ENODATA)',
            },
            {
                name: 'a name not looked up just now',
                code: 'EAI_AGAIN',
                failure: 'TryAgain',
                words: 'the name could not be looked up just now (EAI_AGAIN)',
            },
            {
                name: 'a resolver that failed',
                code: 'ESERVFAIL',
                failure: 'Unreachable',
                words: 'the resolver failed (ESERVFAIL)',
            },
            { name: 'a code with no words', code: 'EBADNAME', failure: 'Other', words: 'failed (EBADNAME)' },
        ] as const,
        async function(_, row) {
            const result = await lookUpThrough(
                dnsOverLookup(async function() {
                    return { outcome: 'Failure', code: row.code };
                }),
                'printer.local',
            );
            Assert.failed(result, { message: `cannot look up printer.local: ${row.words}` });
            Assert.equal(result.failure, row.failure);
            Assert.equal(result.code, row.code);
        },
    );

    Test.case(
        'answers TimedOut when the lookup takes longer than the timeout, timed on the clock in effect',
        { manualClock: true },
        async function(testContext) {
            const looking = lookUpThrough(dnsOverLookup(hangingLookup), 'printer.local', {
                timeoutInMilliseconds: 50,
            });
            await testContext.clock.advanceAsynchronously(50);
            const result = await looking;
            Assert.failed(result, { message: 'cannot look up printer.local in 50 ms' });
            Assert.equal(result.failure, 'TimedOut');
            Assert.equal(testContext.clock.pendingCount(), 0, 'the deadline lets its timer go');
        },
    );

    Test.case("answers Stopped when the caller's stop is aborted first", async function() {
        const stop = new AbortController();
        const looking = lookUpThrough(dnsOverLookup(hangingLookup), 'printer.local', { stop: stop.signal });
        stop.abort();
        Assert.has(await looking, { outcome: 'Failure', failure: 'Stopped' });
    });

    Test.case('throws a bug the lookup throws', async function() {
        await Assert.rejects(
            lookUpThrough(
                dnsOverLookup(async function() {
                    throw new TypeError('the lookup is wrong');
                }),
                'printer.local',
            ),
            { name: 'TypeError' },
        );
    });

    Test.case("answers an address given as the name through the system's lookup", async function() {
        Assert.same(currentDns(), DnsNativeAdapter, "outside every run the Dns in effect is the system's own");
        Assert.has(await Dns.lookup('127.0.0.1', { timeoutInMilliseconds: 2_000 }), {
            outcome: 'Success',
            addresses: [{ address: '127.0.0.1', family: 'IpV4' }],
        });
    });
});

Test.group('the Dns in effect', function() {
    Test.case('is the one runWithDns handed the work, which every Dns call asks', async function() {
        const resolver = fakeResolverSystem({ 'seed.example.org.': { ipV4: ['198.51.100.9'] } });
        const looked = await runWithDns(
            dnsOverLookup(async function() {
                return { outcome: 'Success', addresses: [{ address: '192.168.1.30', family: 'IpV4' }] };
            }),
            function() {
                return Dns.lookup('printer.local');
            },
        );
        Assert.has(looked, { outcome: 'Success', addresses: [{ address: '192.168.1.30', family: 'IpV4' }] });
        const resolved = await runWithDns(resolver.dns, async function() {
            await Promise.resolve();
            Assert.same(currentDns(), resolver.dns, 'held through what the work awaits');
            return Dns.resolve('seed.example.org.', { family: 'IpV4' });
        });
        Assert.has(resolved, { outcome: 'Success', addresses: [{ address: '198.51.100.9', family: 'IpV4' }] });
        Assert.equal(resolver.asked, ['A seed.example.org.']);
        Assert.same(currentDns(), DnsNativeAdapter);
    });
});

Test.group('resolve', function() {
    Test.case("asks for both families at once, IPv4's first, on a resolver of each call's own", async function() {
        const system = fakeResolverSystem({
            'seed.example.org.': { ipV4: ['198.51.100.1', '198.51.100.2'], ipV6: ['2001:db8::1'] },
        });
        const result = await system.resolve('seed.example.org.');
        Assert.succeeded(result);
        Assert.equal(result.addresses, [
            { address: '198.51.100.1', family: 'IpV4' },
            { address: '198.51.100.2', family: 'IpV4' },
            { address: '2001:db8::1', family: 'IpV6' },
        ]);
        Assert.equal(system.asked, ['A seed.example.org.', 'AAAA seed.example.org.']);
        Assert.succeeded(await system.resolve('seed.example.org.', { family: 'IpV6' }));
        Assert.equal(system.asked.slice(2), ['AAAA seed.example.org.']);
        Assert.equal(system.opened.count, 2);
    });

    Test.case('answers the family that found addresses when the other has none', async function() {
        const system = fakeResolverSystem({
            'seed.example.org.': { ipV4: ['198.51.100.5'], ipV6: { code: 'ENODATA' } },
        });
        Assert.has(await system.resolve('seed.example.org.'), {
            outcome: 'Success',
            addresses: [{ address: '198.51.100.5', family: 'IpV4' }],
        });
    });

    Test.table(
        'answers the more telling failure when neither family has an address, saying each',
        [
            {
                name: 'neither has the name',
                answer: { ipV4: { code: 'ENOTFOUND' }, ipV6: { code: 'ENODATA' } },
                failure: 'NotFound',
                code: 'ENOTFOUND',
                words: 'IPv4 no such host (ENOTFOUND); IPv6 no address of the family asked for (ENODATA)',
            },
            {
                name: 'the name with no address of either family',
                answer: { ipV4: { code: 'ENODATA' }, ipV6: [] },
                failure: 'NoAddress',
                code: 'ENODATA',
                words: 'IPv4 no address of the family asked for (ENODATA); IPv6 no address',
            },
            {
                name: 'a server that did not answer',
                answer: { ipV4: [], ipV6: { code: 'ETIMEOUT' } },
                failure: 'TimedOut',
                code: 'ETIMEOUT',
                words: 'IPv4 no address; IPv6 the DNS servers did not answer (ETIMEOUT)',
            },
            {
                name: 'a code with no words',
                answer: { ipV4: { code: 'EBADRESP' }, ipV6: { code: 'ENODATA' } },
                failure: 'Other',
                code: 'EBADRESP',
                words: 'IPv4 failed (EBADRESP); IPv6 no address of the family asked for (ENODATA)',
            },
        ] as const,
        async function(_, row) {
            const result = await fakeResolverSystem({ 'seed.example.org.': row.answer }).resolve('seed.example.org.');
            Assert.failed(result, { message: `cannot resolve seed.example.org.: ${row.words}` });
            Assert.equal(result.failure, row.failure);
            Assert.equal(result.code, row.code);
        },
    );

    Test.case('says the one failure alone when one family was asked', async function() {
        const result = await fakeResolverSystem({}).resolve('missing.example.org.', { family: 'IpV4' });
        Assert.failed(result, { message: 'cannot resolve missing.example.org.: no such host (ENOTFOUND)' });
        Assert.equal(result.failure, 'NotFound');
    });

    Test.case('answers TimedOut when the queries take longer than the timeout, and cancels them', async function() {
        const system = fakeResolverSystem({ 'seed.example.org.': { ipV4: 'Hang', ipV6: 'Hang' } });
        const result = await system.resolve('seed.example.org.', { timeoutInMilliseconds: 50 });
        Assert.failed(result, { message: 'cannot resolve seed.example.org. in 50 ms' });
        Assert.equal(result.failure, 'TimedOut');
        Assert.equal(system.cancelled, { count: 1, queries: 2 });
    });

    Test.case("answers Stopped when the caller's stop is aborted first, and cancels the queries", async function() {
        const system = fakeResolverSystem({ 'seed.example.org.': { ipV4: 'Hang', ipV6: ['2001:db8::1'] } });
        const stop = new AbortController();
        const resolving = system.resolve('seed.example.org.', { stop: stop.signal });
        stop.abort();
        const result = await resolving;
        Assert.failed(result, { message: 'resolving seed.example.org. was stopped' });
        Assert.equal(result.failure, 'Stopped');
        Assert.equal(system.cancelled, { count: 1, queries: 1 });
        Assert.has(await system.resolve('seed.example.org.', { stop: stop.signal }), { failure: 'Stopped' });
        Assert.equal(system.opened.count, 1, 'a stop already aborted opens no resolver');
    });

    Test.case('throws for an empty name, a timeout no call can use, and a bug the resolver throws', async function() {
        const system = fakeResolverSystem({});
        await Assert.rejects(system.resolve(''), { name: 'TypeError' });
        await Assert.rejects(system.resolve('seed.example.org.', { timeoutInMilliseconds: -1 }), {
            name: 'RangeError',
        });
        await Assert.rejects(
            runWithDns(
                {
                    lookup: function() {
                        throw new Error('a resolve case looked a name up');
                    },
                    openResolver: function() {
                        return {
                            resolve: async function(hostName, family) {
                                if(family === 'IpV4') {
                                    throw new TypeError('the resolver is wrong');
                                }
                                return { outcome: 'Success', addresses: [] };
                            },
                            cancel: function() {
                                // Nothing waits to be cancelled.
                            },
                        };
                    },
                },
                function() {
                    return Dns.resolve('seed.example.org.');
                },
            ),
            { name: 'TypeError' },
        );
    });
});
