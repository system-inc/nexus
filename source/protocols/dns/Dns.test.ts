// Holds Dns.lookup to what it answers, over lookups each case hands in, so no case asks the machine's resolver; the
// one case that runs the system's own looks up an address given as the name, which no resolver is asked about.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Dns, dnsOver, type DnsSystemLookupType } from '@nexus/source/protocols/dns/Dns';
import { Test } from '@nexus/source/testing/Test';

// A system error with the code given, as Node's lookup rejects with.
function systemError(code: string): Error {
    return Object.assign(new Error(`getaddrinfo ${code} printer.local`), { code });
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
        const result = await dnsOver(systemLookup).lookup('printer.local', { family: 'IpV4' });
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
                name: 'a resolver out of reach',
                code: 'EAI_AGAIN',
                failure: 'Unreachable',
                words: 'the name could not be looked up just now (EAI_AGAIN)',
            },
            { name: 'a code with no words', code: 'EBADNAME', failure: 'Other', words: 'failed (EBADNAME)' },
        ] as const,
        async function(_, row) {
            const result = await dnsOver(async function() {
                throw systemError(row.code);
            }).lookup('printer.local');
            Assert.failed(result, { message: `cannot look up printer.local: ${row.words}` });
            Assert.equal(result.failure, row.failure);
            Assert.equal(result.code, row.code);
        },
    );

    Test.case('answers TimedOut when the lookup takes longer than the timeout', async function() {
        const result = await dnsOver(function() {
            return Promise.withResolvers<Awaited<ReturnType<DnsSystemLookupType>>>().promise;
        }).lookup('printer.local', { timeoutInMilliseconds: 50 });
        Assert.failed(result, { message: 'cannot look up printer.local in 50 ms' });
        Assert.equal(result.failure, 'TimedOut');
    });

    Test.case("answers Stopped when the caller's stop is aborted first", async function() {
        const stop = new AbortController();
        const looking = dnsOver(function() {
            return Promise.withResolvers<Awaited<ReturnType<DnsSystemLookupType>>>().promise;
        }).lookup('printer.local', { stop: stop.signal });
        stop.abort();
        Assert.has(await looking, { outcome: 'Failure', failure: 'Stopped' });
    });

    Test.case('throws a bug the lookup throws', async function() {
        await Assert.rejects(
            dnsOver(async function() {
                throw new TypeError('the lookup is wrong');
            }).lookup('printer.local'),
            { name: 'TypeError' },
        );
    });

    Test.case("answers an address given as the name through the system's lookup", async function() {
        Assert.has(await Dns.lookup('127.0.0.1', { timeoutInMilliseconds: 2_000 }), {
            outcome: 'Success',
            addresses: [{ address: '127.0.0.1', family: 'IpV4' }],
        });
    });
});
