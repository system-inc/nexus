/*
 * Node's environment: every capability's native adapter, the machine's own disk, clock, processes and network, as a
 * program run by Node enters it, `enterEnvironment(NodeEnvironment)`, or by importing EnterNodeEnvironment.ts. It is
 * the one module that imports them all, so a capability loads without them and only a program that runs in Node loads
 * them.
 *
 * It carries no cookie jar, which is a browser's: a server reads each request's cookies from its `Cookie` header, and
 * Cookies asked here refuses, saying so.
 */

// Dependencies - Nexus
import { DatabaseSqliteBetterSqlite3Adapter } from '@nexus/source/databases/DatabaseSqliteBetterSqlite3Adapter';
import { HashNativeAdapter } from '@nexus/source/encoding/hashing/hash/HashNativeAdapter';
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { EnvironmentVariablesNativeAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesNativeAdapter';
import { FileSystemNativeAdapter } from '@nexus/source/file-system/FileSystemNativeAdapter';
import { LogNodeAdapter } from '@nexus/source/log/LogNodeAdapter';
import { DatagramNativeAdapter } from '@nexus/source/protocols/datagram/DatagramNativeAdapter';
import { DnsNativeAdapter } from '@nexus/source/protocols/dns/DnsNativeAdapter';
import { HttpNativeAdapter } from '@nexus/source/protocols/http/HttpNativeAdapter';
import { HttpServerNativeAdapter } from '@nexus/source/protocols/http/http-server/HttpServerNativeAdapter';
import { Http2ClientNativeAdapter } from '@nexus/source/protocols/http/http2-client/Http2ClientNativeAdapter';
import { SocketNativeAdapter } from '@nexus/source/protocols/socket/SocketNativeAdapter';
import { HmacNativeAdapter } from '@nexus/source/security/cryptography/authentication/hmac/HmacNativeAdapter';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';
import { MachineNativeAdapter } from '@nexus/source/system/machine/MachineNativeAdapter';
import { ModulesNativeAdapter } from '@nexus/source/system/modules/ModulesNativeAdapter';
import { PosixNativeAdapter } from '@nexus/source/system/posix/PosixNativeAdapter';
import { ProcessNativeAdapter } from '@nexus/source/system/process/ProcessNativeAdapter';
import { ProcessesNativeAdapter } from '@nexus/source/system/processes/ProcessesNativeAdapter';
import { ProgramNativeAdapter } from '@nexus/source/system/program/ProgramNativeAdapter';
import { StandardErrorNativeAdapter } from '@nexus/source/system/standard-error/StandardErrorNativeAdapter';
import { StandardOutputNativeAdapter } from '@nexus/source/system/standard-output/StandardOutputNativeAdapter';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';
import { TimeZoneNativeAdapter } from '@nexus/source/time/time-zone/TimeZoneNativeAdapter';

// Whether Node runs on a POSIX system, macOS or Linux, rather than Windows, which numbers no POSIX signals of its own.
const hostIsPosix = process.platform !== 'win32';

/*
 * Every capability but POSIX's and the cookie jar required, so a capability added to the environment and missed here
 * fails to compile rather than refuse in Node. POSIX's is there on macOS and Linux and absent on Windows.
 *
 * Each adapter is read when asked rather than as this loads: a bundle that names Node's environment through
 * BuildNodeEnvironment.ts loads this inside the cycle Environment.ts and the capabilities make, so a capability's
 * module may still be loading when this one does.
 */
export const NodeEnvironment: EnvironmentInterface &
    Required<Omit<EnvironmentInterface, 'posix' | 'cookies' | 'capabilitiesAskedFor'>> = {
    name: 'Node',
    get clock() {
        return ClockNativeAdapter;
    },
    get random() {
        return RandomNativeAdapter;
    },
    get timeZone() {
        return TimeZoneNativeAdapter;
    },
    get hash() {
        return HashNativeAdapter;
    },
    get hmac() {
        return HmacNativeAdapter;
    },
    get fileSystem() {
        return FileSystemNativeAdapter;
    },
    // better-sqlite3's files while the house's stores move onto the capability with their engine unchanged
    get databaseSqlite() {
        return DatabaseSqliteBetterSqlite3Adapter;
    },
    get machine() {
        return MachineNativeAdapter;
    },
    get process() {
        return ProcessNativeAdapter;
    },
    get processes() {
        return ProcessesNativeAdapter;
    },
    get program() {
        return ProgramNativeAdapter;
    },
    get modules() {
        return ModulesNativeAdapter;
    },
    get dns() {
        return DnsNativeAdapter;
    },
    get socket() {
        return SocketNativeAdapter;
    },
    get datagram() {
        return DatagramNativeAdapter;
    },
    get http() {
        return HttpNativeAdapter;
    },
    get http2Client() {
        return Http2ClientNativeAdapter;
    },
    get httpServer() {
        return HttpServerNativeAdapter;
    },
    get posix() {
        return hostIsPosix ? PosixNativeAdapter : undefined;
    },
    get standardOutput() {
        return StandardOutputNativeAdapter;
    },
    get standardError() {
        return StandardErrorNativeAdapter;
    },
    get log() {
        return LogNodeAdapter;
    },
    get environmentVariables() {
        return EnvironmentVariablesNativeAdapter;
    },
    capabilitiesAskedFor: {
        Cookies:
            "a server has no cookie jar; read the request's cookies, CookieHeaders.parse of its Cookie header, or run " +
            "a page's work under runWithCookies",
    },
};
