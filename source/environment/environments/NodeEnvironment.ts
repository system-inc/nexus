/*
 * Node's environment: every capability's native adapter, the machine's own disk, clock, processes and network, as a
 * program run by Node enters it, `enterEnvironment(NodeEnvironment)`, or by importing EnterNodeEnvironment.ts. It is
 * the one module that imports them all, so a capability loads without them and only a program that runs in Node loads
 * them.
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { NativeFileSystem } from '@nexus/source/file-system/native/NativeFileSystem';
import { NativeDns } from '@nexus/source/protocols/dns/NativeDns';
import { NativeFetchable } from '@nexus/source/protocols/http/fetchable/NativeFetchable';
import { NativeHttpServer } from '@nexus/source/protocols/http/http-server/NativeHttpServer';
import { NativeHttp2Client } from '@nexus/source/protocols/http/http2-client/NativeHttp2Client';
import { NativeDatagram } from '@nexus/source/protocols/socket/NativeDatagram';
import { NativeSocket } from '@nexus/source/protocols/socket/NativeSocket';
import { NativeRandom } from '@nexus/source/security/random/NativeRandom';
import { NativeMachine } from '@nexus/source/system/machine/NativeMachine';
import { NativeModules } from '@nexus/source/system/modules/NativeModules';
import { NativePosix } from '@nexus/source/system/posix/NativePosix';
import { NativeProcess } from '@nexus/source/system/process/NativeProcess';
import { NativeProcesses } from '@nexus/source/system/processes/NativeProcesses';
import { NativeProgram } from '@nexus/source/system/program/NativeProgram';
import { NativeStandardError } from '@nexus/source/system/standard-streams/NativeStandardError';
import { NativeStandardOutput } from '@nexus/source/system/standard-streams/NativeStandardOutput';
import { NativeClock } from '@nexus/source/time/clock/NativeClock';

// Whether Node runs on a POSIX system, macOS or Linux, rather than Windows, which numbers no POSIX signals of its own.
const hostIsPosix = process.platform !== 'win32';

/*
 * Every capability but POSIX's required, so a capability added to the environment and missed here fails to compile
 * rather than refuse in Node. POSIX's is there on macOS and Linux and absent on Windows.
 *
 * Each adapter is read when asked rather than as this loads: a bundle that names Node's environment through
 * BuildNodeEnvironment.ts loads this inside the cycle Environment.ts and the capabilities make, so a capability's
 * module may still be loading when this one does.
 */
export const NodeEnvironment: EnvironmentInterface & Required<Omit<EnvironmentInterface, 'posix'>> = {
    name: 'Node',
    get clock() {
        return NativeClock;
    },
    get random() {
        return NativeRandom;
    },
    get fileSystem() {
        return NativeFileSystem;
    },
    get machine() {
        return NativeMachine;
    },
    get process() {
        return NativeProcess;
    },
    get processes() {
        return NativeProcesses;
    },
    get program() {
        return NativeProgram;
    },
    get modules() {
        return NativeModules;
    },
    get dns() {
        return NativeDns;
    },
    get socket() {
        return NativeSocket;
    },
    get datagram() {
        return NativeDatagram;
    },
    get fetchable() {
        return NativeFetchable;
    },
    get http2Client() {
        return NativeHttp2Client;
    },
    get httpServer() {
        return NativeHttpServer;
    },
    get posix() {
        return hostIsPosix ? NativePosix : undefined;
    },
    get standardOutput() {
        return NativeStandardOutput;
    },
    get standardError() {
        return NativeStandardError;
    },
};
