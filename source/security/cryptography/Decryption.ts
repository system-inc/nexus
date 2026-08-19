import { decryptString } from '@nexus/source/security/cryptography/DecryptionOperations';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';
import type { AuthenticatedDataType } from '@nexus/source/security/cryptography/EncryptionOperations';
import type {
    EncryptedDictionaryType,
    PlainTextDictionaryType,
    PlainTextObjectType,
} from '@nexus/source/security/cryptography/types/EncryptionTypes';

// Decrypts a dictionary of encrypted values.
export async function decryptDictionary<T extends EncryptedDictionaryType>(
    input: T,
    encryptionKey: CryptoKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<PlainTextObjectType<T>> {
    const out: PlainTextDictionaryType = {};
    for(const key of Object.keys(input)) {
        const toEncrypt = input[key];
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
        const parts = data.split(':');
        if(parts.length != 3) {
            throw new Error('Invalid data');
        }
        const keyId = parts[0];
        // This will throw if the key is not found
        const storageKey = encryptionKey.getEncryptionKey(keyId);
        key = await storageKey.aesKey;
        // Reassemble the data
        dataToDecrypt = parts[1] + ':' + parts[2];
    }
    else {
        dataToDecrypt = data;
        key = encryptionKey;
    }

    return await decryptString(dataToDecrypt, key, authenticatedData);
}
