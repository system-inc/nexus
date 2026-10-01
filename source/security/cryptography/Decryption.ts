// Dependencies - Nexus
import { decryptString } from '@nexus/source/security/cryptography/DecryptionOperations';
import type { AuthenticatedDataType } from '@nexus/source/security/cryptography/EncryptionOperations';
import type {
    EncryptedDictionaryType,
    PlainTextDictionaryType,
    PlainTextObjectType,
} from '@nexus/source/security/cryptography/types/EncryptionTypes';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';

// Decrypts an encrypted string value.
export async function decryptData(
    data: string,
    encryptionKey: CryptoKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<string | ArrayBuffer> {
    if(typeof data !== 'string') {
        throw new Error('Unsupported type: ' + typeof data);
    }

    let dataToDecrypt: string;
    let key: CryptoKey;

    if(encryptionKey instanceof EncryptionKeyProvider) {
        // All three parts must be present and nothing may follow them. Testing
        // the parts themselves is also what narrows them for the reads below.
        const [keyId, kind, cipherText, ...extraParts] = data.split(':');
        if(keyId === undefined || kind === undefined || cipherText === undefined || extraParts.length > 0) {
            throw new Error('Invalid data');
        }
        // This will throw if the key is not found
        const storageKey = encryptionKey.getEncryptionKey(keyId);
        key = await storageKey.aesKey;
        // Reassemble the data
        dataToDecrypt = kind + ':' + cipherText;
    }
    else {
        dataToDecrypt = data;
        key = encryptionKey;
    }

    return decryptString(dataToDecrypt, key, authenticatedData);
}

// Decrypts an array of encrypted values.
// The items decrypt concurrently: each reads its own IV from its own ciphertext and only reads the
// shared key, so no item depends on another. Results come back in item order.
export function decryptArray(
    data: string[],
    encryptionKey: CryptoKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<(string | ArrayBuffer)[]> {
    return Promise.all(data.map((item) => decryptData(item, encryptionKey, authenticatedData)));
}

// Decrypts a dictionary of encrypted values.
export async function decryptDictionary<T extends EncryptedDictionaryType>(
    input: T,
    encryptionKey: CryptoKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<PlainTextObjectType<T>> {
    // Decrypt every entry concurrently, then assign them in the input's key order so the output's
    // key order matches the input's.
    const decryptedEntries = await Promise.all(
        Object.entries(input).map(async function([key, toEncrypt]) {
            if(Array.isArray(toEncrypt)) {
                return { key: key, value: await decryptArray(toEncrypt, encryptionKey, authenticatedData) };
            }
            return { key: key, value: await decryptData(toEncrypt, encryptionKey, authenticatedData) };
        }),
    );
    const out: PlainTextDictionaryType = {};
    for(const decryptedEntry of decryptedEntries) {
        out[decryptedEntry.key] = decryptedEntry.value;
    }
    // We have to cast to any because the type system doesn't understand
    // that we have added each key from the input to the output so it will match T
    return out as PlainTextObjectType<T>;
}
