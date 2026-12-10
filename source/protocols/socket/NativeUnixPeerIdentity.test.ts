// Dependencies - Node
import * as NodeNet from 'node:net';

// Dependencies - Nexus
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { listenForUnixPeers, readUnixPeerIdentity } from '@nexus/source/protocols/socket/NativeUnixPeerIdentity';
import { Test } from '@nexus/source/testing/Test';

const helper = EnvironmentVariables.get('NEXUS_PEER_IDENTITY_EXECUTABLE');

Test.case(
    'reads the kernel UID while the accepted socket is paused',
    {
        skip:
            helper && process.getuid
                ? undefined
                : 'Set NEXUS_PEER_IDENTITY_EXECUTABLE to an executable that implements the peer-uid command for this host.',
    },
    async function(testContext) {
        if(!helper || !process.getuid)
            throw new Error('The native peer identity check needs its helper and a Unix user');
        const path = Path.join(testContext.temporaryDirectory(), 'peer.sock');
        const accepted = Promise.withResolvers<NodeNet.Socket>();
        const server = await listenForUnixPeers(path, false, accepted.resolve);
        const client = NodeNet.createConnection({ path });
        try {
            client.write('application data');
            const connection = await accepted.promise;
            try {
                const peer = await readUnixPeerIdentity(helper, connection);
                Assert.equal(peer, { outcome: 'Success', userIdentifier: process.getuid() });
                Assert.same(connection.bytesRead, 0);
            }
            finally {
                connection.destroy();
            }
        }
        finally {
            client.destroy();
            await new Promise<void>(function(resolve) {
                server.close(function() {
                    resolve();
                });
            });
        }
    },
);
