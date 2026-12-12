/*
 * A private key and a self-signed certificate for localhost and 127.0.0.1, for the TLS cases of the socket and HTTP
 * tests. Test support: imported only by tests.
 */

// Dependencies - Nexus
import { base64ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Hash } from '@nexus/source/encoding/hashing/Hash';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { Program } from '@nexus/source/system/Program';
import type { TestContext } from '@nexus/source/testing/Test';

// What openssl reads as its whole configuration, so the case never reads the machine's own. LibreSSL's req refuses to
// run without a distinguished_name section, even an empty one, when -subj gives the name.
const opensslConfiguration = '[req]\ndistinguished_name = name\n[name]\n';

/*
 * Made by openssl in the case's own temporary directory, which is removed when the case ends. Made at run time, never
 * kept in the repository, so no private key sits there for secret scanners to flag or a reader to copy. openssl makes
 * them because Node makes key pairs but not X.509 certificates. The key's curve is written by name, as LibreSSL
 * otherwise writes it out in full and Node refuses it.
 */
export function loopbackCertificate(testContext: TestContext): {
    readonly certificate: string;
    readonly key: string;
    readonly fingerprint: string;
} {
    const directory = testContext.temporaryDirectory();
    const configurationPath = Path.join(directory, 'openssl.cnf');
    const keyPath = Path.join(directory, 'key.pem');
    const certificatePath = Path.join(directory, 'certificate.pem');
    requireSuccessOutcome(File.write(configurationPath, opensslConfiguration));
    const made = Program.run(
        'openssl',
        [
            'req',
            '-x509',
            '-config',
            configurationPath,
            '-newkey',
            'ec',
            '-pkeyopt',
            'ec_paramgen_curve:prime256v1',
            '-pkeyopt',
            'ec_param_enc:named_curve',
            '-nodes',
            '-keyout',
            keyPath,
            '-out',
            certificatePath,
            '-subj',
            '/CN=localhost',
            '-addext',
            'subjectAltName=DNS:localhost,IP:127.0.0.1',
            '-days',
            '1',
        ],
        // OpenSSL 3 loads the file OPENSSL_CONF names before any command runs, the machine's own when it is unset.
        { environmentChanges: { OPENSSL_CONF: configurationPath }, timeoutInMilliseconds: 30_000 },
    );
    if(made.outcome === 'Failure') {
        throw new Error(
            `the TLS cases make their certificate with openssl, which must be on the path: ${made.message}`,
        );
    }
    const certificate = requireSuccessOutcome(File.readText(certificatePath)).text;
    // The pin hashes the Distinguished Encoding Rules (DER) bytes inside the PEM armor; TLS writes them in uppercase hex pairs.
    const der = base64ToBytes(
        certificate.replace('-----BEGIN CERTIFICATE-----', '').replace('-----END CERTIFICATE-----', ''),
    );
    const fingerprint = Hash.digest(der)
        .toUpperCase()
        .replace(/(..)(?=.)/g, '$1:');
    return {
        certificate,
        fingerprint,
        key: requireSuccessOutcome(File.readText(keyPath)).text,
    };
}
