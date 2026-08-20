// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';

// A dictionary of decrypted plain text values, as either strings or ArrayBuffers.
export type PlainTextDictionaryType = DictionaryType<string | ArrayBuffer | Array<string | ArrayBuffer>>;

// A dictionary of encrypted values, as either strings or arrays of strings.
export type EncryptedDictionaryType = DictionaryType<string | Array<string>>;

/**
 * A dictionary with matching keys from the source dictionary
 * of encrypted values, as either strings or arrays of strings.
 */
export type EncryptedObjectType<T extends PlainTextDictionaryType> = {
    [K in keyof T]: string;
};

/**
 * A dictionary with matching keys from the source dictionary
 * of decrypted plain text values, as either strings or ArrayBuffers.
 */
export type PlainTextObjectType<T extends EncryptedDictionaryType> = {
    [K in keyof T]: string | ArrayBuffer;
};

// Enum for the type of encrypted data.
export const EncryptedDataKind = {
    String: 0,
    Buffer: 1,
} as const;
export type EncryptedDataKindType = (typeof EncryptedDataKind)[keyof typeof EncryptedDataKind];
