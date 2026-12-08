// Canonical JSON and the object text used as AES-GCM additional authenticated data share one structural writer.

// Dependencies - Nexus
import { encodeJson } from '@nexus/source/structured-text/json/Json';

type KeyOrderType = 'Text' | 'ArrayIndicesFirst';
type FormatType = 'Json' | 'AuthenticatedObject';

export interface CanonicalJsonOptionsInterface {
    // Existing hashJson fingerprints enumerate array indices before the other keys, as encodeJson does.
    readonly keyOrder?: KeyOrderType;
}

// ECMAScript array-index property names are the canonical decimals from 0 to 2^32 - 2.
function arrayIndex(key: string): number | undefined {
    const index = Number(key);
    return Number.isInteger(index) && index >= 0 && index < 0xffff_ffff && String(index) === key ? index : undefined;
}

function sortedKeys(value: object, order: KeyOrderType): string[] {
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

function canonicalText(input: unknown, order: KeyOrderType, format: FormatType): string | undefined {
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
            return encodeJson(value);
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
                members.push(`${encodeJson(name)}:${String(text)}`);
        }
        ancestors.delete(value);
        return `{${members.join(',')}}`;
    }
    return writeValue(input, '');
}

/**
 * Writes JSON with member names in UTF-16 code unit order at every depth, including numeric names. Objects omit
 * undefined members, arrays write absent elements as null, and a toJSON method supplies its wire value.
 *
 * @example
 * encodeCanonicalJson({ '9': 1, '10': 2 }) // '{"10":2,"9":1}'
 */
export function encodeCanonicalJson(value: unknown, options: CanonicalJsonOptionsInterface = {}): string {
    const text = canonicalText(value, options.keyOrder ?? 'Text', 'Json');
    if(text === undefined) throw new TypeError('the value has no JSON representation');
    return text;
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
    const text = canonicalText(value, 'Text', 'AuthenticatedObject');
    if(text === undefined) throw new Error('Invalid object');
    return text;
}
