// Dependencies - Nexus
import { EncryptionKey } from '@nexus/source/security/cryptography/EncryptionKey';
import type { AuthenticatedDataType } from '@nexus/source/security/cryptography/EncryptionOperations';
import { encryptToString } from '@nexus/source/security/cryptography/EncryptionOperations';
import type {
    EncryptedDictionaryType,
    EncryptedObjectType,
    PlainTextDictionaryType,
} from '@nexus/source/security/cryptography/types/EncryptionTypes';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';

// Encrypts a dictionary of plain text values.
export async function encryptDictionary<T extends PlainTextDictionaryType>(
    input: T,
    encryptionKey: CryptoKey | EncryptionKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<EncryptedObjectType<T>> {
    const out: EncryptedDictionaryType = {};
    for(const [key, toEncrypt] of Object.entries(input)) {
        if(Array.isArray(toEncrypt)) {
            out[key] = await encryptArray(toEncrypt, encryptionKey, authenticatedData);
        }
        else {
            out[key] = await encryptData(toEncrypt, encryptionKey, authenticatedData);
        }
    }
    // We have to cast to any because the type system doesn't understand
    // that we have added each key from the input to the output so it will match T
    return out as EncryptedObjectType<T>;
}

// Encrypts an array of plain text values.
export async function encryptArray(
    input: Array<string | BufferSource>,
    encryptionKey: CryptoKey | EncryptionKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<Array<string>> {
    const outArray: Array<string> = [];
    for(const item of input) {
        outArray.push(await encryptData(item, encryptionKey, authenticatedData));
    }
    return outArray;
}

// Encrypts a plain text value.
export async function encryptData(
    data: string | BufferSource,
    encryptionKey: CryptoKey | EncryptionKey | EncryptionKeyProvider,
    authenticatedData?: AuthenticatedDataType,
): Promise<string> {
    if(typeof data !== 'string' && !(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) {
        throw new Error('Unsupported type: ' + typeof data);
    }

    let prefix = '';
    let key: CryptoKey;

    if(encryptionKey instanceof EncryptionKeyProvider) {
        const serverKey = encryptionKey.getPreferredEncryptionKey();
        prefix = serverKey.id + ':';
        key = await serverKey.aesKey;
    }
    else if(encryptionKey instanceof EncryptionKey) {
        prefix = encryptionKey.id + ':';
        key = await encryptionKey.aesKey;
    }
    else {
        key = encryptionKey;
    }

    const cipherText: string = await encryptToString(data, key, authenticatedData);
    return prefix + cipherText;
}
