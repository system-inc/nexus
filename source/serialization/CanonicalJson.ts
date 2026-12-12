/*
 * Canonical JSON and the object text used as AES-GCM additional authenticated data share one structural writer.
 * Json.encodeCanonical writes canonical JSON through it. The writer sits beneath Json and writes its primitives with
 * `JSON.stringify` itself, so Json.ts can import it without the two modules importing each other.
 */

// The order an object's member names are written in.
export type CanonicalKeyOrderType = 'Text' | 'ArrayIndicesFirst';

// What the writer writes: JSON, or the authenticated-object text, which spells undefined and bigint literally.
export type CanonicalTextFormatType = 'Json' | 'AuthenticatedObject';

export interface CanonicalJsonOptionsInterface {
    // Existing Hash.digestJson fingerprints enumerate array indices before the other keys, as Json.encode does.
    readonly keyOrder?: CanonicalKeyOrderType;
}

// ECMAScript array-index property names are the canonical decimals from 0 to 2^32 - 2.
function arrayIndex(key: string): number | undefined {
    const index = Number(key);
    return Number.isInteger(index) && index >= 0 && index < 0xffff_ffff && String(index) === key ? index : undefined;
}

function sortedKeys(value: object, order: CanonicalKeyOrderType): string[] {
    const keys = Object.keys(value);
    if(order === 'Text') return keys.sort();
    return keys.sort(function(first, second) {
        const firstIndex = arrayIndex(first);
        const secondIndex = arrayIndex(second);
        if(firstIndex !== undefined) return secondIndex === undefined ? -1 : firstIndex - secondIndex;
        if(secondIndex !== undefined) return 1;
        return first < second ? -1 : first > second ? 1 : 0;
    });
}

// The value written with sorted member names at every depth, or undefined when JSON gives it no representation.
export function writeCanonicalText(
    input: unknown,
    order: CanonicalKeyOrderType,
    format: CanonicalTextFormatType,
): string | undefined {
    const ancestors = new Set<object>();
    function writeValue(member: unknown, key: string): string | undefined {
        let value = member;
        if(format === 'Json' && value !== null && (typeof value === 'object' || typeof value === 'function')) {
            const toJson: unknown = Reflect.get(value, 'toJSON');
            if(typeof toJson === 'function') value = Reflect.apply(toJson, value, [key]);
        }
        // JSON omits a function returned by toJSON without calling that function's own hook a second time.
        if(format === 'Json' && typeof value === 'function') return undefined;
        if(value === null || typeof value !== 'object') {
            if(format === 'AuthenticatedObject') {
                if(value === undefined) return 'undefined';
                if(typeof value === 'bigint') return `${value}n`;
            }
            return JSON.stringify(value);
        }

        if(ancestors.has(value)) throw new TypeError('cannot write a circular value');
        ancestors.add(value);
        if(Array.isArray(value)) {
            const array = value;
            const items = Array.from({ length: array.length }, function(element, index) {
                if(format === 'AuthenticatedObject' && !(index in array)) return '';
                return writeValue(array[index], String(index)) ?? (format === 'Json' ? 'null' : '');
            });
            ancestors.delete(value);
            return `[${items.join(',')}]`;
        }
        // Capture JSON members before descending, so getters run in their original enumeration order.
        const record = format === 'Json' ? Object.fromEntries(Object.entries(value)) : value;
        const members: string[] = [];
        for(const name of sortedKeys(record, order)) {
            const text = writeValue(Reflect.get(record, name), name);
            if(text !== undefined || format === 'AuthenticatedObject')
                members.push(`${JSON.stringify(name)}:${String(text)}`);
        }
        ancestors.delete(value);
        return `{${members.join(',')}}`;
    }
    return writeValue(input, '');
}

/**
 * Writes the object text already authenticated alongside AES-GCM ciphertext. All keys are in text order. Undefined
 * and bigint have literal spellings, and an object contributes its own enumerable fields even when it has toJSON.
 *
 * @example
 * encodeAuthenticatedObject({ b: 2n, a: undefined }) // '{"a":undefined,"b":2n}'
 */
export function encodeAuthenticatedObject(value: unknown): string {
    if(typeof value !== 'object') throw new Error('Invalid object');
    const text = writeCanonicalText(value, 'Text', 'AuthenticatedObject');
    if(text === undefined) throw new Error('Invalid object');
    return text;
}
