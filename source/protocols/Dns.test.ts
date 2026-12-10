// Holds Dns.lookup and Dns.resolve to what they answer, over lookups and resolvers each case hands in, so no case asks
// the machine's resolver or a DNS server; the one case that runs the system's own looks up an address given as the
// name, which no resolver is asked about.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    currentDns,
    Dns,
    type DnsAdapterInterface,
    dnsBindingsAdapter,
    type DnsSystemLookupType,
    type DnsSystemResolverInterface,
    runWithDns,
} from '@nexus/source/protocols/Dns';
import { DnsNativeAdapter } from '@nexus/source/protocols/dns/DnsNativeAdapter';
import { Test } from '@nexus/source/testing/Test';

// A system error with the code given, as Node's lookup and resolver reject with.
function systemError(code: string): Error {
    return Object.assign(new Error(`getaddrinfo ${code} printer.local`), { code });
}

// A Dns over the lookup given, whose resolve is never asked here.
function dnsOverLookup(lookup: DnsSystemLookupType): DnsAdapterInterface {
    return dnsBindingsAdapter({
        lookup,
        openResolver: function() {
            throw new Error('a lookup case opened a resolver');
        },
    });
}

// What a fake resolver answers a name: its addresses, a code to reject with, or Hang for a query that waits until
// cancelled, as one to a server that never answers.
type FakeAnswerType = readonly string[] | { readonly code: string } | 'Hang';

/*
 * A resolver answering from a table, as Node's c-ares one does: a name not in the table has no such host, and cancel
 * rejects every query still waiting with `ECANCELLED`. It keeps the names asked, by family, and how many times it was
 * opened and cancelled.
 */
function fakeResolverSystem(answers: Readonly<Record<string, { ipV4?: FakeAnswerType; ipV6?: FakeAnswerType }>>): {
    readonly dns: DnsAdapterInterface;
    readonly asked: string[];
    readonly opened: { count: number };
    readonly cancelled: { count: number; queries: number };
} {
    const asked: string[] = [];
    const opened = { count: 0 };
    const cancelled = { count: 0, queries: 0 };

    function openResolver(): DnsSystemResolverInterface {
        opened.count++;
        const waiting = new Set<(error: Error) => void>();
        function answer(
            hostName: string,
            family: 'A' | 'AAAA',
            fakeAnswer: FakeAnswerType | undefined,
        ): Promise<readonly string[]> {
            asked.push(`${family} ${hostName}`);
            if(fakeAnswer === 'Hang') {
                const query = Promise.withResolvers<readonly string[]>();
                waiting.add(query.reject);
                return query.promise;
            }
            if(fakeAnswer === undefined) {
                return Promise.reject(systemError('ENOTFOUND'));
            }
            if('code' in fakeAnswer) {
                return Promise.reject(systemError(fakeAnswer.code));
            }
            return Promise.resolve(fakeAnswer);
        }
        return {
            resolve4: function(hostName) {
                return answer(hostName, 'A', answers[hostName]?.ipV4);
            },
            resolve6: function(hostName) {
                return answer(hostName, 'AAAA', answers[hostName]?.ipV6);
            },
            cancel: function() {
                cancelled.count++;
                for(const reject of waiting) {
                    cancelled.queries++;
                    reject(systemError('ECANCELLED'));
                }
                waiting.clear();
            },
        };
    }

    return {
        dns: dnsBindingsAdapter({
            lookup: function() {
                throw new Error('a resolve case looked a name up');
            },
            openResolver,
        }),
        asked,
        opened,
        cancelled,
    };
}

Test.group('lookup', function() {
    Test.case('answers every address the lookup found, of the family asked for', async function(testContext) {
        const systemLookup = testContext.fake<Parameters<DnsSystemLookupType>, ReturnType<DnsSystemLookupType>>(
            async function() {
                return [
                    { address: '192.168.1.20', family: 4 },
                    { address: 'fe80::1', family: 6 },
                ];
            },
        );
        const result = await dnsOverLookup(systemLookup).lookup('printer.local', { family: 'IpV4' });
        Assert.succeeded(result);
        Assert.equal(result.addresses, [
            { address: '192.168.1.20', family: 'IpV4' },
            { address: 'fe80::1', family: 'IpV6' },
        ]);
        Assert.equal(systemLookup.calls, [['printer.local', { all: true, family: 4 }]]);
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
            const result = await dnsOverLookup(async function() {
                throw systemError(row.code);
            }).lookup('printer.local');
            Assert.failed(result, { message: `cannot look up printer.local: ${row.words}` });
            Assert.equal(result.failure, row.failure);
            Assert.equal(result.code, row.code);
        },
    );

    Test.case(
        'answers TimedOut when the lookup takes longer than the timeout, timed on the clock in effect',
        { manualClock: true },
        async function(testContext) {
            const looking = dnsOverLookup(function() {
                return Promise.withResolvers<Awaited<ReturnType<DnsSystemLookupType>>>().promise;
            }).lookup('printer.local', { timeoutInMilliseconds: 50 });
            await testContext.clock.advanceAsynchronously(50);
            const result = await looking;
            Assert.failed(result, { message: 'cannot look up printer.local in 50 ms' });
            Assert.equal(result.failure, 'TimedOut');
            Assert.equal(testContext.clock.pendingCount(), 0, 'the deadline lets its timer go');
        },
    );

    Test.case("answers Stopped when the caller's stop is aborted first", async function() {
        const stop = new AbortController();
        const looking = dnsOverLookup(function() {
            return Promise.withResolvers<Awaited<ReturnType<DnsSystemLookupType>>>().promise;
        }).lookup('printer.local', { stop: stop.signal });
        stop.abort();
        Assert.has(await looking, { outcome: 'Failure', failure: 'Stopped' });
    });

    Test.case('throws a bug the lookup throws', async function() {
        await Assert.rejects(
            dnsOverLookup(async function() {
                throw new TypeError('the lookup is wrong');
            }).lookup('printer.local'),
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
                return [{ address: '192.168.1.30', family: 4 }];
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
        const result = await system.dns.resolve('seed.example.org.');
        Assert.succeeded(result);
        Assert.equal(result.addresses, [
            { address: '198.51.100.1', family: 'IpV4' },
            { address: '198.51.100.2', family: 'IpV4' },
            { address: '2001:db8::1', family: 'IpV6' },
        ]);
        Assert.equal(system.asked, ['A seed.example.org.', 'AAAA seed.example.org.']);
        Assert.succeeded(await system.dns.resolve('seed.example.org.', { family: 'IpV6' }));
        Assert.equal(system.asked.slice(2), ['AAAA seed.example.org.']);
        Assert.equal(system.opened.count, 2);
    });

    Test.case('answers the family that found addresses when the other has none', async function() {
        const system = fakeResolverSystem({
            'seed.example.org.': { ipV4: ['198.51.100.5'], ipV6: { code: 'ENODATA' } },
        });
        Assert.has(await system.dns.resolve('seed.example.org.'), {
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
            const result = await fakeResolverSystem({ 'seed.example.org.': row.answer }).dns.resolve(
                'seed.example.org.',
            );
            Assert.failed(result, { message: `cannot resolve seed.example.org.: ${row.words}` });
            Assert.equal(result.failure, row.failure);
            Assert.equal(result.code, row.code);
        },
    );

    Test.case('says the one failure alone when one family was asked', async function() {
        const result = await fakeResolverSystem({}).dns.resolve('missing.example.org.', { family: 'IpV4' });
        Assert.failed(result, { message: 'cannot resolve missing.example.org.: no such host (ENOTFOUND)' });
        Assert.equal(result.failure, 'NotFound');
    });

    Test.case('answers TimedOut when the queries take longer than the timeout, and cancels them', async function() {
        const system = fakeResolverSystem({ 'seed.example.org.': { ipV4: 'Hang', ipV6: 'Hang' } });
        const result = await system.dns.resolve('seed.example.org.', { timeoutInMilliseconds: 50 });
        Assert.failed(result, { message: 'cannot resolve seed.example.org. in 50 ms' });
        Assert.equal(result.failure, 'TimedOut');
        Assert.equal(system.cancelled, { count: 1, queries: 2 });
    });

    Test.case("answers Stopped when the caller's stop is aborted first, and cancels the queries", async function() {
        const system = fakeResolverSystem({ 'seed.example.org.': { ipV4: 'Hang', ipV6: ['2001:db8::1'] } });
        const stop = new AbortController();
        const resolving = system.dns.resolve('seed.example.org.', { stop: stop.signal });
        stop.abort();
        const result = await resolving;
        Assert.failed(result, { message: 'resolving seed.example.org. was stopped' });
        Assert.equal(result.failure, 'Stopped');
        Assert.equal(system.cancelled, { count: 1, queries: 1 });
        Assert.has(await system.dns.resolve('seed.example.org.', { stop: stop.signal }), { failure: 'Stopped' });
        Assert.equal(system.opened.count, 1, 'a stop already aborted opens no resolver');
    });

    Test.case('throws for an empty name, a timeout no call can use, and a bug the resolver throws', async function() {
        const system = fakeResolverSystem({});
        await Assert.rejects(system.dns.resolve(''), { name: 'TypeError' });
        await Assert.rejects(system.dns.resolve('seed.example.org.', { timeoutInMilliseconds: -1 }), {
            name: 'RangeError',
        });
        await Assert.rejects(
            dnsBindingsAdapter({
                lookup: function() {
                    throw new Error('a resolve case looked a name up');
                },
                openResolver: function() {
                    return {
                        resolve4: async function() {
                            throw new TypeError('the resolver is wrong');
                        },
                        resolve6: async function() {
                            return [];
                        },
                        cancel: function() {
                            // Nothing waits to be cancelled.
                        },
                    };
                },
            }).resolve('seed.example.org.'),
            { name: 'TypeError' },
        );
    });
});
