// Dependencies - Nexus
import { decryptString } from '@nexus/source/security/cryptography/DecryptionOperations';
import type { AuthenticatedDataType } from '@nexus/source/security/cryptography/EncryptionOperations';
import type {
    EncryptedDictionaryType,
    PlainTextDictionaryType,
    PlainTextObjectType,
} from '@nexus/source/security/cryptography/types/EncryptionTypes';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';

// Decrypts a dictionary of encrypted values.
export async function decryptDictionary<T extends EncryptedDictionaryType>(
    input: T,
    encryptionKey: CryptoKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<PlainTextObjectType<T>> {
    const out: PlainTextDictionaryType = {};
    for(const [key, toEncrypt] of Object.entries(input)) {
        if(Array.isArray(toEncrypt)) {
            out[key] = await decryptArray(toEncrypt, encryptionKey, authenticatedData);
        }
        else {
            out[key] = await decryptData(toEncrypt, encryptionKey, authenticatedData);
        }
    }
    // We have to cast to any because the type system doesn't understand
    // that we have added each key from the input to the output so it will match T
    return out as PlainTextObjectType<T>;
}

// Decrypts an array of encrypted values.
export async function decryptArray(
    data: Array<string>,
    encryptionKey: CryptoKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<Array<string | ArrayBuffer>> {
    const outArray: Array<string | ArrayBuffer> = [];
    for(const item of data) {
        outArray.push(await decryptData(item, encryptionKey, authenticatedData));
    }
    return outArray;
}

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

    return await decryptString(dataToDecrypt, key, authenticatedData);
}
