// Holds readMachine to what the report's Machine may say: every fact read from the machine's own commands or files,
// never told, each held to its pattern and bounded in time, and a fact that can't be read left out rather than
// guessed. Every read here is a fake; none runs sysctl or reads /proc.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { VariableEvent } from '@nexus/source/steward/commands/StewardCommandInputs';
import type {
    MachineReaderInterface,
    VersionCommandInterface,
} from '@nexus/source/steward/commands/StewardCommandMachine';
import { readMachine, versionIn } from '@nexus/source/steward/commands/StewardCommandMachine';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import type { MachineInterface } from '@nexus/source/steward/report/StewardReportObjects';
import {
    readRunLog,
    reportOf,
    runCommand,
    stepOf,
    untilAborted,
    verifyProject,
    within,
} from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import type { ClockAdapterInterface } from '@nexus/source/time/Clock';
import { Clock } from '@nexus/source/time/Clock';

const scratch = new Scratch('steward-machine-');

Test.afterAll(function() {
    scratch.remove();
});

// What a fake machine is given: each command, its name and arguments joined by spaces, to what it prints, and each
// file to its text. A command or file it isn't given fails, as one the machine doesn't have would.
interface MachineGivenInterface {
    readonly system: string;
    readonly commands?: Readonly<Record<string, string>>;
    readonly files?: Readonly<Record<string, string>>;
    readonly cores?: number;
    readonly boundMilliseconds?: number;
    // Commands that wait for their signal to be aborted before they fail.
    readonly hang?: readonly string[];
    // Commands that never listen to their signal, and answer only once the test lets them go.
    readonly ignoring?: readonly string[];
}

// Answers a run's reads of the machine from what it is given, never from the machine the test runs on, keeping each
// command it ran with the variables it was handed, and each file it read.
class FakeMachine {
    readonly given: MachineGivenInterface;
    readonly asked = new Map<string, string[]>();
    readonly filesRead: string[] = [];
    readonly released: Promise<void>;
    readonly release: () => void;

    constructor(given: MachineGivenInterface) {
        this.given = given;
        const releasing = Promise.withResolvers<void>();
        this.released = releasing.promise;
        this.release = releasing.resolve;
    }

    reader(): MachineReaderInterface {
        const cores = this.given.cores;
        return {
            system: this.given.system,
            command: async (
                signal: AbortSignal,
                name: string,
                variables: ReadonlyMap<string, string>,
                argumentsGiven: readonly string[],
            ): Promise<string> => {
                const command = [name, ...argumentsGiven].join(' ');
                this.asked.set(
                    command,
                    [...variables].map(function([variable, value]) {
                        return `${variable}=${value}`;
                    }),
                );
                if(this.given.ignoring?.includes(command) === true) {
                    await this.released;
                    throw new Error('not on this machine');
                }
                if(this.given.hang?.includes(command) === true) {
                    await untilAborted(signal);
                    throw new Error('stopped');
                }
                const output = this.given.commands?.[command];
                if(output === undefined) {
                    throw new Error('not on this machine');
                }
                return output;
            },
            readFile: async (path: string): Promise<string> => {
                this.filesRead.push(path);
                const text = this.given.files?.[path];
                if(text === undefined) {
                    throw new Error('not on this machine');
                }
                return text;
            },
            ...(cores !== undefined
                ? {
                      cores: function(): number {
                          return cores;
                      },
                  }
                : {}),
            ...(this.given.boundMilliseconds !== undefined ? { boundMilliseconds: this.given.boundMilliseconds } : {}),
        };
    }
}

// What a Mac's reads print.
const macCommands: Readonly<Record<string, string>> = {
    '/usr/sbin/sysctl -n hw.model': 'Mac16,9\n',
    '/usr/sbin/sysctl -n machdep.cpu.brand_string': 'Apple M4 Max\n',
    '/usr/sbin/sysctl -n hw.ncpu': '16\n',
    '/usr/sbin/sysctl -n hw.memsize': '68719476736\n',
    '/usr/sbin/sysctl -n vm.loadavg': '{ 2.438 2.90 2.71 }\n',
    '/usr/bin/sw_vers -productVersion': '27.2\n',
    'node --version': 'v24.14.1\n',
    'swift --version':
        'Apple Swift version 6.1 (swiftlang-6.1.0.110.21 clang-1700.0.13.3)\nTarget: arm64-apple-macosx27.0\n',
};

// A project that declares toolchains and names ways to ask their versions, and holds verify with one passing step.
function machineProject(
    toolchains: Readonly<Record<string, string>>,
    versions: Readonly<Record<string, VersionCommandInterface>> = {},
): ProjectInterface {
    return {
        name: 'example',
        toolchains: new Map(Object.entries(toolchains)),
        toolchainVersions: new Map(Object.entries(versions)),
        verify: { steps: [stepOf('Tests', 'Test')] },
    };
}

// Reads the machine once through fake, each read bounded on clock.
function readOnce(
    fake: FakeMachine,
    project: ProjectInterface,
    clock: ClockAdapterInterface,
): Promise<MachineInterface | undefined> {
    return readMachine(new AbortController().signal, fake.reader(), project, clock);
}

Test.group('reading the machine', function() {
    // A Mac's fields come from sysctl and sw_vers by their whole paths; node, declared and named no way, is asked by
    // `node --version`; swift is asked the way the project names; go, declared and named no way, isn't asked.
    Test.case('on a Mac', async function(testContext) {
        const fake = new FakeMachine({ system: 'darwin', commands: macCommands });
        const project = machineProject(
            { go: '1.27.4', swift: '6.1', node: '24.14.1' },
            { swift: { name: 'swift', arguments: ['--version'] } },
        );
        const machine = await readOnce(fake, project, testContext.clock);
        Assert.equal(machine, {
            type: 'Machine',
            model: 'Mac16,9',
            chip: 'Apple M4 Max',
            cores: 16,
            memoryBytes: 68719476736,
            operatingSystem: 'macOS',
            operatingSystemVersion: '27.2',
            load: 2.44,
            toolchains: new Map([
                ['node', '24.14.1'],
                ['swift', '6.1'],
            ]),
        });
        Assert.equal([...(machine?.toolchains?.keys() ?? [])], ['node', 'swift']);
        Assert.equal(
            [...fake.asked.keys()].filter(function(command) {
                return command.startsWith('go');
            }),
            [],
        );
        Assert.equal(fake.filesRead, []);
    });

    // A Linux machine's fields come from /proc and /etc/os-release, and no command runs but the toolchains'.
    Test.case('on Linux', async function(testContext) {
        const fake = new FakeMachine({
            system: 'linux',
            commands: { 'node --version': 'v22.3.0\n' },
            files: {
                '/proc/cpuinfo':
                    'processor\t: 0\nvendor_id\t: AuthenticAMD\nmodel\t\t: 1\nmodel name\t: AMD EPYC 7763 64-Core Processor\n\n' +
                    'processor\t: 1\nmodel name\t: AMD EPYC 7763 64-Core Processor\n\nprocessor\t: 2\n\nprocessor\t: 3\n',
                '/proc/meminfo': 'MemTotal:       16303428 kB\nMemFree:         1234 kB\n',
                '/proc/loadavg': '0.52 0.58 0.59 1/389 12345\n',
                '/etc/os-release':
                    'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nNAME="Debian GNU/Linux"\nVERSION_ID="12"\nID=debian\n',
            },
        });
        const machine = await readOnce(fake, machineProject({ node: '22.3.0' }), testContext.clock);
        Assert.equal(machine, {
            type: 'Machine',
            chip: 'AMD EPYC 7763 64-Core Processor',
            cores: 4,
            memoryBytes: 16303428 * 1024,
            operatingSystem: 'Debian GNU/Linux',
            operatingSystemVersion: '12',
            load: 0.52,
            toolchains: new Map([['node', '22.3.0']]),
        });
        Assert.equal([...fake.asked.keys()], ['node --version']);
    });

    // A board names itself in cpuinfo's Model; memory in another unit than kB, and an os-release value holding an
    // escape, are left out rather than misread.
    Test.case('on a Linux board', async function(testContext) {
        const fake = new FakeMachine({
            system: 'linux',
            files: {
                '/proc/cpuinfo':
                    'processor\t: 0\nprocessor\t: 1\nHardware\t: BCM2835\nModel\t\t: Raspberry Pi 4 Model B Rev 1.4\n',
                '/proc/meminfo': 'MemTotal:       3884 MB\n',
                '/etc/os-release': 'NAME=\'Fedora Linux\'\nVERSION_ID="4\\"0"\n',
            },
        });
        Assert.equal(await readOnce(fake, machineProject({}), testContext.clock), {
            type: 'Machine',
            model: 'Raspberry Pi 4 Model B Rev 1.4',
            cores: 2,
            operatingSystem: 'Fedora Linux',
        });
    });

    // A system with no read of its own says only the processors Node knows of, and runs no command.
    Test.case('elsewhere', async function(testContext) {
        const fake = new FakeMachine({ system: 'win32', commands: macCommands, cores: 8 });
        Assert.equal(await readOnce(fake, machineProject({}), testContext.clock), { type: 'Machine', cores: 8 });
        Assert.equal([...fake.asked.keys()], []);
    });

    // A reader that reads nothing answers no Machine at all, since an object with no fields would say only that
    // nothing was read.
    Test.case('nothing read answers undefined', async function(testContext) {
        Assert.missing(
            await readOnce(
                new FakeMachine({ system: 'linux' }),
                machineProject({ node: '24.14.1' }),
                testContext.clock,
            ),
        );
        Assert.missing(await readOnce(new FakeMachine({ system: 'win32' }), machineProject({}), testContext.clock));
        Assert.equal(
            await readMachine(
                new AbortController().signal,
                { system: 'darwin' },
                machineProject({}),
                testContext.clock,
            ),
            {
                type: 'Machine',
                operatingSystem: 'macOS',
            },
        );
    });

    // Each value that doesn't fit its pattern, a path, an address and a line break among them, is left out rather
    // than written or guessed.
    Test.case('values outside their patterns are left out', async function(testContext) {
        const fake = new FakeMachine({
            system: 'darwin',
            commands: {
                '/usr/sbin/sysctl -n hw.model': '/Users/someone/model\n',
                '/usr/sbin/sysctl -n machdep.cpu.brand_string': 'someone@example.com\n',
                '/usr/sbin/sysctl -n hw.ncpu': '-3\n',
                '/usr/sbin/sysctl -n hw.memsize': '99999999999999999\n',
                '/usr/sbin/sysctl -n vm.loadavg': '{ lots }\n',
                '/usr/bin/sw_vers -productVersion': '27.2 beta\nsecond line\n',
                'node --version': 'devel +4f2a1c9 /home/someone/node\n',
                'zig version': '/opt/zig/0.13.0\n',
            },
        });
        const project = machineProject(
            { node: '24.14.1', zig: '0.13.0' },
            { zig: { name: 'zig', arguments: ['version'] } },
        );
        // The system is the platform's own word, read from no command, so it is the one field left.
        Assert.equal(await readOnce(fake, project, testContext.clock), { type: 'Machine', operatingSystem: 'macOS' });
    });

    // A read that runs out its bound is left out, whether it listens to its signal or not, and the reads beside it
    // are kept; the whole read ends once the clock passes the bound, without waiting on the reads that hang.
    Test.case('a read past its bound is left out', async function(testContext) {
        const fake = new FakeMachine({
            system: 'darwin',
            commands: macCommands,
            boundMilliseconds: 30,
            hang: ['/usr/sbin/sysctl -n hw.model'],
            ignoring: ['node --version'],
        });
        const reading = readOnce(fake, machineProject({ node: '24.14.1' }), testContext.clock);
        await testContext.clock.advanceAsynchronously(30);
        const machine = await within(reading, 'the read ended once its bound passed');
        fake.release();
        Assert.missing(machine?.model);
        Assert.missing(machine?.toolchains);
        Assert.equal(machine?.chip, 'Apple M4 Max');
    });

    // Aborting the signal stops every read still running, long before their bound.
    Test.case('an aborted signal stops every read', async function(testContext) {
        const fake = new FakeMachine({ system: 'darwin', hang: Object.keys(macCommands) });
        const stop = new AbortController();
        const began = Clock.elapsedInMilliseconds();
        const reading = readMachine(stop.signal, fake.reader(), machineProject({ node: '24.14.1' }), testContext.clock);
        Clock.schedule(function() {
            stop.abort();
        }, 10);
        Assert.equal(await reading, { type: 'Machine', operatingSystem: 'macOS' });
        const took = Clock.elapsedInMilliseconds() - began;
        Assert.true(took < 1000, `the read took ${String(took)}ms`);
    });

    // A toolchain is asked the way the project names, with the variables it names; node by its default when the
    // project names none; and one with no way to ask is left out.
    Test.case('toolchain versions', async function(testContext) {
        const fake = new FakeMachine({
            system: 'linux',
            commands: {
                '/opt/toolchains/go/bin/go env GOVERSION': 'go1.26.2\n',
                'node --version': 'v22.3.0\n',
                'make --version': 'GNU Make 4.4.1\n',
            },
        });
        const project = machineProject(
            { go: '1.26.2', node: '22.3.0', make: '4.4.1' },
            {
                go: {
                    name: '/opt/toolchains/go/bin/go',
                    arguments: ['env', 'GOVERSION'],
                    variables: new Map([['GOTOOLCHAIN', 'local']]),
                },
            },
        );
        const machine = await readOnce(fake, project, testContext.clock);
        Assert.equal(
            machine?.toolchains,
            new Map([
                ['go', '1.26.2'],
                ['node', '22.3.0'],
            ]),
        );
        Assert.equal(fake.asked.get('/opt/toolchains/go/bin/go env GOVERSION'), ['GOTOOLCHAIN=local']);
        Assert.equal(fake.asked.get('node --version'), []);
        Assert.equal(fake.asked.has('make --version'), false);
    });
});

Test.group('versionIn', function() {
    // The version is the first field of the first line that reads as one once a leading word is taken off.
    Test.table(
        'reads the version a tool prints',
        [
            { name: "node's version", output: 'v24.14.1\n', version: '24.14.1' },
            {
                name: "swift's version",
                output: 'Apple Swift version 6.1 (swiftlang-6.1.0.110.21)\nTarget: arm64\n',
                version: '6.1',
            },
            { name: "go's release candidate", output: 'go1.28rc1', version: '1.28rc1' },
            { name: 'a nightly version', output: 'v22.3.0-nightly', version: '22.3.0-nightly' },
            { name: "make's version", output: 'GNU Make 4.4.1', version: '4.4.1' },
            { name: 'text with no version', output: 'no version here', version: '' },
            { name: 'a version past the first line', output: 'nothing on the first line\nv1.2.3', version: '' },
            { name: 'a lone number', output: '24', version: '' },
            { name: 'an empty output', output: '', version: '' },
        ],
        function(_, row) {
            Assert.equal(versionIn(row.output), row.version);
        },
    );
});

// One way to ask a toolchain's version a run refuses: the ways the project names, and the words its refusal says.
interface RefusedVersionWayRowInterface {
    readonly name: string;
    readonly versions: Readonly<Record<string, VersionCommandInterface>>;
    readonly says: string;
}

Test.group('the Machine in a run', function() {
    // The Machine is written before the first step object, even a step that ends Skipped with no StepStarted, as the
    // first step of a fill that measures nothing does. That fill's every step was skipped, so it judged nothing and is
    // refused.
    Test.case('comes before a skipped first step', async function() {
        const fake = new FakeMachine({ system: 'darwin', commands: macCommands });
        const project = verifyProject(stepOf('Speed', 'Measure'));
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([[VariableEvent, 'Fill']]),
            machine: fake.reader(),
        });
        Assert.equal(ran.exit, 2);
        Assert.equal(reportOf(ran), ['Begin Verify', 'Machine', 'Ended Speed Skipped', 'End Refused']);
    });

    // A run refused before any step writes no Machine, and explain, which runs no step, reads none.
    Test.case('is not written when nothing runs', async function() {
        const refused = await runCommand(machineProject({}), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([[VariableEvent, 'Sometime']]),
            machine: new FakeMachine({ system: 'darwin', commands: macCommands }).reader(),
        });
        Assert.equal(refused.exit, 2);
        Assert.equal(reportOf(refused), ['Begin Verify', 'End Refused']);

        const fake = new FakeMachine({ system: 'darwin', commands: macCommands });
        const explained = await runCommand(machineProject({}), {
            arguments: ['explain', '--report', 'Log'],
            directory: scratch.directory(),
            machine: fake.reader(),
        });
        Assert.equal(explained.exit, 0);
        Assert.equal(reportOf(explained), ['Begin Explain', 'Declaration', 'End Passed']);
        Assert.equal([...fake.asked.keys()], []);
        Assert.equal(fake.filesRead, []);
    });

    // An Environment handed no MachineReader writes no Machine, even for a project that declares node.
    Test.case('is not written without a reader', async function() {
        const ran = await runCommand(machineProject({ node: '24.14.1' }), {
            arguments: ['verify'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportOf(ran), ['Begin Verify', 'Started Tests', 'Ended Tests Passed', 'End Passed']);
    });

    // The Machine a run writes is the one its reader read.
    Test.case('holds what was read', async function() {
        const fake = new FakeMachine({ system: 'win32', cores: 8 });
        const ran = await runCommand(machineProject({}), {
            arguments: ['verify'],
            directory: scratch.directory(),
            machine: fake.reader(),
        });
        const machine = readRunLog(ran).objects.find(function(read) {
            return read.object.type === 'Machine';
        });
        Assert.equal(machine?.text, '{"type":"Machine","cores":8}');
    });

    // A way to ask a toolchain the project doesn't declare, or one that names no program, refuses the run, since the
    // declaration and the report would say different things.
    Test.table<RefusedVersionWayRowInterface>(
        'refuses a way to ask a version',
        [
            {
                name: 'for a toolchain not declared',
                versions: { rust: { name: 'rustc', arguments: ['--version'] } },
                says: '"rust"',
            },
            {
                name: 'that names no program',
                versions: { node: { name: '', arguments: ['--version'] } },
                says: 'names no program',
            },
        ],
        async function(_, row) {
            const ran = await runCommand(machineProject({ node: '24.14.1' }, row.versions), {
                arguments: ['verify'],
                directory: scratch.directory(),
            });
            Assert.equal(ran.exit, 2);
            Assert.contains(ran.standardError, row.says, `expected ${row.says} in:\n${ran.standardError}`);
        },
    );
});
