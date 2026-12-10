// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeNet from 'node:net';

// Dependencies - Nexus
import { bytesToUtf8, utf8ByteLength } from '@nexus/source/encoding/ByteEncoding';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Clock } from '@nexus/source/time/Clock';

// The verb understood by the release-pinned peer credential executable.
const peerUidHelperWords: readonly string[] = ['peer-uid'];
// How long the helper has to answer, and the most of its answer read: ten digits and a newline, and room.
export const PeerUidHelperMilliseconds = 2000;
const maximumPeerAnswerBytes = 32;
// The last of what the helper said on its standard error, kept for a refusal's why.
const saidCharacters = 512;

/*
 * Why the helper's answer isn't expectedUid's admission, or null: exactly one line of decimal digits, then exit 0. A
 * helper killed or past its time has no exit here, which is a refusal too.
 */
export type UnixPeerIdentityResultType =
    | { readonly outcome: 'Success'; readonly userIdentifier: number }
    | { readonly outcome: 'Failure'; readonly message: string };

export function unixPeerIdentityOf(output: string, exit: number | null): UnixPeerIdentityResultType {
    if(exit !== 0) {
        return { outcome: 'Failure', message: `the peer's uid helper exited ${exit ?? 'without an exit'}` };
    }
    if(!/^\d{1,10}\n$/.test(output) || Number(output.trim()) > 0xfffffffe) {
        return {
            outcome: 'Failure',
            message: `the peer's uid helper didn't answer one line of decimal digits: ${encodeJson(output.slice(0, maximumPeerAnswerBytes))}`,
        };
    }
    return { outcome: 'Success', userIdentifier: Number(output.trim()) };
}

/*
 * The helper's whole environment: nothing. Next's types make NODE_ENV required on every ProcessEnv (SshJobDriver.ts
 * childEnvironment says the same), so the one name it requires is made and then taken off, and the helper is handed
 * none.
 */
function emptyEnvironment(): NodeJS.ProcessEnv {
    const environment: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV };
    Reflect.deleteProperty(environment, 'NODE_ENV');
    return environment;
}

// Queries the kernel through the executable supplied by the release, using the already accepted connection.
export function readUnixPeerIdentity(helper: string, connection: NodeNet.Socket): Promise<UnixPeerIdentityResultType> {
    if(!helper || !Path.isAbsolute(helper))
        throw new Error('Unix peer identity requires the absolute path to its release helper');
    return new Promise(function(resolve) {
        let output = '';
        let said = '';
        let late = false;
        let started: NodeChildProcess.ChildProcess;
        try {
            started = NodeChildProcess.spawn(helper, peerUidHelperWords, {
                env: emptyEnvironment(),
                shell: false,
                stdio: ['ignore', 'pipe', 'pipe', connection],
            });
        }
        catch(error) {
            rethrowIfBug(error);
            resolve({ outcome: 'Failure', message: `the peer's uid helper doesn't start: ${errorMessage(error)}` });
            return;
        }
        const helperProcess = started;
        const kill = function(): void {
            if(helperProcess.exitCode === null && helperProcess.signalCode === null) {
                helperProcess.kill('SIGKILL');
            }
        };
        const deadline = Clock.schedule(function() {
            late = true;
            kill();
            helperProcess.stdout?.destroy();
            helperProcess.stderr?.destroy();
        }, PeerUidHelperMilliseconds);
        helperProcess.stdout?.on('data', function(chunk: Uint8Array) {
            output = (output + bytesToUtf8(chunk.subarray(0, maximumPeerAnswerBytes + 1))).slice(
                0,
                maximumPeerAnswerBytes + 1,
            );
            if(utf8ByteLength(output) > maximumPeerAnswerBytes) {
                kill();
            }
        });
        helperProcess.stderr?.on('data', function(chunk: Uint8Array) {
            said = `${said}${bytesToUtf8(chunk)}`.slice(-saidCharacters);
        });
        helperProcess.once('error', function(error) {
            deadline.cancel();
            resolve({ outcome: 'Failure', message: `the peer's uid helper doesn't start: ${errorMessage(error)}` });
        });
        helperProcess.once('close', function(code) {
            deadline.cancel();
            const words = said.trim() === '' ? '' : `: ${encodeJson(said.trim())}`;
            if(late) {
                resolve({
                    outcome: 'Failure',
                    message: `the peer's uid helper didn't answer within ${PeerUidHelperMilliseconds / 1000} s${words}`,
                });
                return;
            }
            const peer = unixPeerIdentityOf(output, code);
            resolve(peer.outcome === 'Failure' ? { outcome: 'Failure', message: peer.message + words } : peer);
        });
    });
}

// Event-driven consumers of the native connection may inspect backpressure and transfer it to the credential helper.
export type NativeUnixPeerConnectionType = NodeNet.Socket;

// Accept connections paused so the caller can authenticate or read its bounded preamble before attaching a protocol.
export function listenForUnixPeers(
    path: string,
    allowHalfOpen: boolean,
    accepted: (connection: NativeUnixPeerConnectionType) => void,
): Promise<NodeNet.Server> {
    const server = NodeNet.createServer({ pauseOnConnect: true, allowHalfOpen }, accepted);
    return new Promise(function(resolve, reject) {
        server.once('error', reject);
        server.listen(path, function() {
            server.off('error', reject);
            resolve(server);
        });
    });
}
