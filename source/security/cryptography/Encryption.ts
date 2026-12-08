// Dependencies - Nexus
import { EncryptionKey } from '@nexus/source/security/cryptography/EncryptionKey';
import type { AuthenticatedDataType } from '@nexus/source/security/cryptography/EncryptionOperations';
import { encryptToString } from '@nexus/source/security/cryptography/EncryptionOperations';
import type {
    EncryptedDictionaryType,
    EncryptedObjectType,
    PlainTextDictionaryType,
} from '@nexus/source/security/cryptography/types/EncryptionTypes';
import type { BufferSourceType } from '@nexus/source/security/cryptography/types/WebCryptographyTypes';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';

// Encrypts a plain text value.
export async function encryptData(
    data: string | BufferSourceType,
    encryptionKey: CryptoKey | EncryptionKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<string> {
    if(typeof data !== 'string' && !(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) {
        throw new Error(`Unsupported type: ${typeof data}`);
    }

    let prefix = '';
    let key: CryptoKey;

    if(encryptionKey instanceof EncryptionKeyProvider) {
        const serverKey = encryptionKey.getPreferredEncryptionKey();
        prefix = `${serverKey.id}:`;
        key = await serverKey.aesKey;
    }
    else if(encryptionKey instanceof EncryptionKey) {
        prefix = `${encryptionKey.id}:`;
        key = await encryptionKey.aesKey;
    }
    else {
        key = encryptionKey;
    }

    const ciphertext: string = await encryptToString(data, key, authenticatedData);
    return prefix + ciphertext;
}

// Encrypts an array of plain text values.
// The items encrypt concurrently: each draws its own random IV and only reads the shared key, so no
// item depends on another. Results come back in item order.
export function encryptArray(
    input: (string | BufferSourceType)[],
    encryptionKey: CryptoKey | EncryptionKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<string[]> {
    return Promise.all(input.map((item) => encryptData(item, encryptionKey, authenticatedData)));
}

// Encrypts a dictionary of plain text values.
export async function encryptDictionary<T extends PlainTextDictionaryType>(
    input: T,
    encryptionKey: CryptoKey | EncryptionKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<EncryptedObjectType<T>> {
    // Encrypt every entry concurrently, then assign them in the input's key order so the output's
    // key order matches the input's.
    const encryptedEntries = await Promise.all(
        Object.entries(input).map(async function([key, toEncrypt]) {
            if(Array.isArray(toEncrypt)) {
                return { key, value: await encryptArray(toEncrypt, encryptionKey, authenticatedData) };
            }
            return { key, value: await encryptData(toEncrypt, encryptionKey, authenticatedData) };
        }),
    );
    const out: EncryptedDictionaryType = {};
    for(const encryptedEntry of encryptedEntries) {
        out[encryptedEntry.key] = encryptedEntry.value;
    }
    // We have to cast to any because the type system doesn't understand
    // that we have added each key from the input to the output so it will match T
    return out as EncryptedObjectType<T>;
}
