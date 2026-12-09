/*
 * Node's environment: every door's native implementation, the machine's own disk, clock, processes and network, as a
 * program run by Node enters it, `enterEnvironment(NodeEnvironment)`, or by importing EnterNodeEnvironment.ts. It is
 * the one module that imports them all, so a door loads without them and only a program that runs in Node loads them.
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { NativeFileSystem } from '@nexus/source/file-system/NativeFileSystem';
import { SystemDns } from '@nexus/source/protocols/dns/Dns';
import { NativeFetchable } from '@nexus/source/protocols/http/NativeFetchable';
import { NativeHttp2Client } from '@nexus/source/protocols/http/NativeHttp2Client';
import { NativeHttpServer } from '@nexus/source/protocols/http/NativeHttpServer';
import { NativeDatagram } from '@nexus/source/protocols/socket/NativeDatagram';
import { NativeSocket } from '@nexus/source/protocols/socket/NativeSocket';
import { NativeRandom } from '@nexus/source/security/random/NativeRandom';
import { SystemMachine } from '@nexus/source/system/Machine';
import { NativeModules } from '@nexus/source/system/NativeModules';
import { NativeProcess } from '@nexus/source/system/NativeProcess';
import { NativeProgram } from '@nexus/source/system/NativeProgram';
import { SystemProcesses } from '@nexus/source/system/Processes';
import { NativePosix } from '@nexus/source/system/posix/NativePosix';
import { SystemClock } from '@nexus/source/time/Clock';

// Whether Node runs on a POSIX system, macOS or Linux, rather than Windows, which numbers no POSIX signals of its own.
const hostIsPosix = process.platform !== 'win32';

/*
 * Every door but POSIX's required, so a door added to the environment and missed here fails to compile rather than
 * refuse in Node. POSIX's is there on macOS and Linux and absent on Windows.
 */
export const NodeEnvironment: EnvironmentInterface & Required<Omit<EnvironmentInterface, 'posix'>> = {
    name: 'Node',
    clock: SystemClock,
    random: NativeRandom,
    fileSystem: NativeFileSystem,
    machine: SystemMachine,
    process: NativeProcess,
    processes: SystemProcesses,
    program: NativeProgram,
    modules: NativeModules,
    dns: SystemDns,
    socket: NativeSocket,
    datagram: NativeDatagram,
    fetchable: NativeFetchable,
    http2Client: NativeHttp2Client,
    httpServer: NativeHttpServer,
    ...(hostIsPosix ? { posix: NativePosix } : {}),
};
