// A dictionary type, which is a map from a string to a value of type T.
export type DictionaryType<T> = Record<string, T>;

// A partial dictionary type, which is a map from a string to an optional value of type T.
export type PartialDictionaryType<T> = Partial<Record<string, T>>;

/**
 * A restricted dictionary type.
 * This only allows the keys in K, and the values are required.
 */
export type RestrictedDictionaryType<T, K extends string> = Record<K, T>;

/**
 * A partial restricted dictionary type.
 * This only allows the keys in K, and the values are optional.
 */
export type PartialRestrictedDictionaryType<T, K extends string> = Partial<Record<K, T>>;

// Creates a new dictionary from the given object.
export function dictionaryFrom<ValueType = unknown>(object: object): DictionaryType<ValueType> {
    return Object.fromEntries(Object.entries(object));
}
