/*
 * Holds the simulated network to carrying a server's and its client's traffic inside one simulation, through the
 * house's own Http, HttpServer, Socket and Dns, every arrival on the simulated clock and every fault the seed's, and to
 * what it is for. The demonstration deposits money with a client that retries a request whose answer it never heard:
 * without an idempotency key, some seed's lost answer or duplicated request deposits it twice; with one, no seed does.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Dns } from '@nexus/source/protocols/Dns';
import { Http } from '@nexus/source/protocols/Http';
import { Socket } from '@nexus/source/protocols/Socket';
import { HttpServer } from '@nexus/source/protocols/http/HttpServer';
import { Random } from '@nexus/source/security/Random';
import { Simulation } from '@nexus/source/testing/Simulation';
import type { SimulationFaultRatesType } from '@nexus/source/testing/SimulationFaults';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

const hosts = ['bank.example', 'store.example'];

// A server on bank.example answering every request with its method and target, for the work to ask, then closed.
async function withEchoServer<Result>(work: () => Promise<Result>): Promise<Result> {
    const served = await HttpServer.serveOnPort({ host: 'bank.example', port: 80 }, function(request) {
        return { status: 200, headers: { 'x-served-by': 'bank' }, body: `${request.method} ${request.target}` };
    });
    Assert.succeeded(served);
    try {
        return await work();
    }
    finally {
        await served.server.close();
    }
}

// What one deposit came to: how many times the bank applied it, and whether the client heard it had.
interface DepositInterface {
    readonly applied: number;
    readonly heard: boolean;
}

/*
 * Deposits once from a client that waits a second for each answer and asks again, up to five times, until it hears
 * one: with an idempotency key, a request the bank has applied is answered again without applying it twice.
 */
async function depositRetrying(withKey: boolean): Promise<DepositInterface> {
    let applied = 0;
    const answeredByKey = new Map<string, string>();
    const served = await HttpServer.serveOnPort({ host: 'bank.example', port: 80 }, function(request) {
        const key = request.headers.get('idempotency-key');
        const earlier = key === null ? undefined : answeredByKey.get(key);
        if(earlier !== undefined) {
            return { status: 200, body: earlier };
        }
        applied++;
        const answer = `deposited ${request.text}`;
        if(key !== null) {
            answeredByKey.set(key, answer);
        }
        return { status: 200, body: answer };
    });
    Assert.succeeded(served);
    const key = Random.uuid();
    let heard = false;
    for(let attempt = 0; attempt < 5 && !heard; attempt++) {
        const answer = await Http.requestText('http://bank.example/deposits', {
            method: 'POST',
            body: '100',
            headers: withKey ? { 'idempotency-key': key } : {},
            timeoutInMilliseconds: 1_000,
        });
        heard = answer.outcome === 'Success' && answer.ok;
    }
    await served.server.close();
    return { applied, heard };
}

// A network that loses, duplicates and holds up messages, as the demonstration's runs under.
const unreliableNetwork: SimulationFaultRatesType = {
    NetworkDrops: 0.2,
    NetworkDuplicates: 0.1,
    NetworkReorders: 0.2,
};

Test.group('a simulated network', function() {
    Test.case(
        'carries a request to a server on another host and its answer back, the clock moving by the trip',
        async function() {
            const run = await Simulation.run(
                3,
                function() {
                    return withEchoServer(async function() {
                        const answer = await Http.requestText('http://bank.example/balance?account=7');
                        return { answer, elapsedInMilliseconds: Clock.elapsedInMilliseconds() };
                    });
                },
                { hosts },
            );
            Assert.equal(run.ending, 'Settled');
            if(run.ending !== 'Settled') {
                return;
            }
            Assert.has(run.result.answer, { outcome: 'Success', status: 200, text: 'GET /balance?account=7' });
            Assert.succeeded(run.result.answer);
            Assert.equal(run.result.answer.headers.get('x-served-by'), 'bank');
            Assert.between(
                run.result.elapsedInMilliseconds,
                2,
                100,
                'a trip there and back, 1 to 50 milliseconds each way',
            );
            Assert.true(
                run.trace.some(function(line) {
                    return line.startsWith('choice NetworkLatency GET bank.example/balance?account=7');
                }),
            );
        },
    );

    Test.case('answers a host it does not know Unreachable, and a port nothing serves refused', async function() {
        const run = await Simulation.run(
            1,
            async function() {
                return {
                    unknown: await Http.requestText('http://elsewhere.example/'),
                    unserved: await Http.requestText('http://store.example:8080/'),
                };
            },
            { hosts },
        );
        Assert.has(run, {
            ending: 'Settled',
            result: {
                unknown: { outcome: 'Failure', failure: 'Unreachable', code: 'ENOTFOUND' },
                unserved: { outcome: 'Failure', failure: 'Unreachable', code: 'ECONNREFUSED' },
            },
        });
    });

    Test.case('times a request whose message is lost out on the simulated clock', async function() {
        const run = await Simulation.run(
            1,
            function() {
                return withEchoServer(async function() {
                    const answer = await Http.requestText('http://bank.example/', { timeoutInMilliseconds: 5_000 });
                    return { answer, elapsedInMilliseconds: Clock.elapsedInMilliseconds() };
                });
            },
            { hosts, faultRates: { NetworkDrops: 1 } },
        );
        Assert.has(run, {
            ending: 'Settled',
            result: { answer: { outcome: 'Failure', failure: 'TimedOut' }, elapsedInMilliseconds: 5_000 },
        });
    });

    Test.case('delivers a duplicated request to the server twice', async function() {
        const run = await Simulation.run(
            1,
            async function() {
                let handled = 0;
                const served = await HttpServer.serveOnPort({ host: 'bank.example', port: 80 }, function() {
                    handled++;
                    return { status: 204 };
                });
                Assert.succeeded(served);
                const answer = await Http.requestText('http://bank.example/', { method: 'POST', body: 'x' });
                // The duplicate arrives after the first, within a trip.
                await new Promise<void>(function(resolve) {
                    Clock.schedule(resolve, 200);
                });
                await served.server.close();
                return { answer, handled };
            },
            { hosts, faultRates: { NetworkDuplicates: 1 } },
        );
        Assert.has(run, { ending: 'Settled', result: { answer: { outcome: 'Success', status: 204 }, handled: 2 } });
    });

    Test.case('cuts a host off while its link is down', async function() {
        const run = await Simulation.run(
            1,
            function() {
                return withEchoServer(function() {
                    return Http.requestText('http://bank.example/', { timeoutInMilliseconds: 2_000 });
                });
            },
            { hosts, faultRates: { NetworkPartitions: 1 } },
        );
        Assert.has(run, { ending: 'Settled', result: { outcome: 'Failure', failure: 'TimedOut' } });
        Assert.true(
            run.trace.some(function(line) {
                return line.startsWith('choice NetworkPartitionLength 10.0.0.1 10.0.0.2');
            }),
        );
    });

    Test.case('carries a stream byte for byte and in order, however its segments are delayed', async function() {
        const lines = Array.from({ length: 20 }, function(unused, index) {
            return `line ${String(index)}`;
        });
        const run = await Simulation.run(
            5,
            async function() {
                const served = await Socket.serveOnPort(
                    { host: 'store.example', port: 7000 },
                    async function(connection) {
                        for(;;) {
                            const read = await connection.readLine();
                            if(read.outcome === 'Failure' || read.ended) {
                                break;
                            }
                            Assert.succeeded(await connection.write(`echo ${read.line}\n`));
                        }
                        Assert.succeeded(await connection.endWriting());
                    },
                );
                Assert.succeeded(served);
                const heard = await Socket.converse(
                    { host: 'store.example', port: 7000 },
                    async function(connection) {
                        for(const line of lines) {
                            Assert.succeeded(await connection.write(`${line}\n`));
                        }
                        Assert.succeeded(await connection.endWriting());
                        const echoed: string[] = [];
                        for(;;) {
                            const read = await connection.readLine();
                            if(read.outcome === 'Failure' || read.ended) {
                                return echoed;
                            }
                            echoed.push(read.line);
                        }
                    },
                    { timeoutInMilliseconds: 60_000 },
                );
                await served.server.close();
                return heard;
            },
            { hosts, faultRates: { NetworkDrops: 0.3, NetworkReorders: 0.5 } },
        );
        Assert.has(run, {
            ending: 'Settled',
            result: lines.map(function(line) {
                return `echo ${line}`;
            }),
        });
    });

    Test.case("resets the other end's reading when a stream is closed before it ended its writing", async function() {
        const run = await Simulation.run(
            1,
            async function() {
                const served = await Socket.serveOnPort({ host: 'store.example', port: 7000 }, function(connection) {
                    connection.close();
                });
                Assert.succeeded(served);
                const read = await Socket.converse(
                    { host: 'store.example', port: 7000 },
                    function(connection) {
                        return connection.readLine();
                    },
                    { timeoutInMilliseconds: 5_000 },
                );
                await served.server.close();
                return read;
            },
            { hosts },
        );
        Assert.has(run, { ending: 'Settled', result: { outcome: 'Failure', failure: 'Reset', code: 'ECONNRESET' } });
    });

    Test.case('refuses a stream to a port nothing listens on, and resolves the hosts it knows', async function() {
        const run = await Simulation.run(
            1,
            async function() {
                return {
                    refused: await Socket.connect(
                        { host: 'store.example', port: 7001 },
                        { timeoutInMilliseconds: 1_000 },
                    ),
                    found: await Dns.lookup('store.example'),
                    missing: await Dns.lookup('nowhere.example'),
                };
            },
            { hosts },
        );
        Assert.has(run, {
            ending: 'Settled',
            result: {
                refused: { outcome: 'Failure', failure: 'Refused' },
                found: { outcome: 'Success', addresses: [{ address: '10.0.0.3', family: 'IpV4' }] },
                missing: { outcome: 'Failure', failure: 'NotFound' },
            },
        });
    });

    Test.case("closes a crashed life's server, so the next life finds nothing serving", async function() {
        const run = await Simulation.run(
            1,
            async function() {
                const served = await HttpServer.serveOnPort({ host: 'bank.example', port: 80 }, function() {
                    return { status: 200 };
                });
                Assert.succeeded(served);
                // The machine crashes as this write starts, ending the life that serves.
                Assert.succeeded(File.write('/note.txt', 'serving'));
                return 'first life';
            },
            {
                hosts,
                faultRates: { FileSystemCrash: 1 },
                afterCrash: async function() {
                    const answer = await Http.requestText('http://bank.example/');
                    return answer.outcome === 'Failure' ? (answer.code ?? 'no code') : 'answered';
                },
            },
        );
        Assert.has(run, { ending: 'Settled', lives: 2, result: 'ECONNREFUSED' });
    });

    Test.case(
        'finds a seed whose retried deposit without an idempotency key is applied twice',
        async function(testContext) {
            const doubledSeeds: number[] = [];
            for(let seed = 0; seed < 200; seed++) {
                const run = await Simulation.run(
                    seed,
                    function() {
                        return depositRetrying(false);
                    },
                    { hosts, faultRates: unreliableNetwork },
                );
                Assert.equal(run.ending, 'Settled', `seed ${String(seed)}`);
                if(run.ending === 'Settled' && run.result.applied > 1) {
                    doubledSeeds.push(seed);
                }
            }
            testContext.log(
                `without a key, the deposit was applied more than once under seeds ${doubledSeeds.join(', ')}`,
            );
            Assert.notEmpty(doubledSeeds);
        },
    );

    Test.case('replays a networked run exactly: the same seed twice, the same trace', async function() {
        const first = await Simulation.run(
            17,
            function() {
                return depositRetrying(false);
            },
            { hosts, faultRates: unreliableNetwork },
        );
        const second = await Simulation.run(
            17,
            function() {
                return depositRetrying(false);
            },
            { hosts, faultRates: unreliableNetwork },
        );
        Assert.equal(second.traceHash, first.traceHash);
        Assert.equal(second.trace, first.trace);
    });
});

Test.simulate(
    'applies a retried deposit with an idempotency key at most once, and once whenever the client heard it',
    { seeds: 200, hosts, faultRates: unreliableNetwork },
    async function() {
        const deposit = await depositRetrying(true);
        Assert.atMost(deposit.applied, 1);
        if(deposit.heard) {
            Assert.equal(deposit.applied, 1);
        }
    },
);
