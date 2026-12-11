/*
 * Deep strict equality, written with only what browsers and Node both have, so one `Assert` can compare values in a
 * test and in a browser bundle alike. It answers what `node:util`'s `isDeepStrictEqual` answers, by the rules Node
 * documents for `assert.deepStrictEqual`:
 *
 * - Primitives compare by `Object.is`, so `0` and `-0` differ and `NaN` equals `NaN`. Functions and symbols are
 *   equal only to themselves.
 * - Two objects have the same prototype and the same `Object.prototype.toString` tag.
 * - Own enumerable string and symbol keys are compared, in any order, and their values deeply. Non-enumerable keys
 *   aren't, except where a kind below names one.
 * - An array has the same length, and a hole is a missing key, so it differs from an `undefined` that is there.
 * - A `Map`'s entries and a `Set`'s members compare in any order, an object key or member matched deeply.
 * - A `Date` compares by its time, as a primitive does, so two invalid dates, whose time is `NaN`, are equal.
 * - A `RegExp` compares by source, flags and `lastIndex`.
 * - Typed arrays, `DataView`, `ArrayBuffer` and `SharedArrayBuffer` compare by their bytes, the type by the tag.
 * - A boxed primitive compares by the value inside.
 * - An `Error` compares by name and message, and by `cause` and `errors` when it holds them, though none of these is
 *   enumerable. Its stack isn't compared.
 * - A `URL` compares by its `href`, which Node compares too, since a URL holds no own keys.
 * - Distinct `WeakMap`, `WeakSet` and `Promise` instances always differ, since what they hold can't be read.
 * - A cycle ends the walk: when both sides come back to an object they are already inside, that pair is equal, and
 *   when only one side does, it differs.
 *
 * Where this differs from Node, on values our tests don't hold:
 *
 * - Node compares `.constructor` rather than the prototype when the constructor is inherited or well known, so to
 *   Node `Object.create({})` equals `{}`. This compares the prototype itself, as Node's documentation says it does.
 * - Node before 25 holds two invalid dates unequal, and two distinct promises equal; from 25 it holds them as this
 *   does.
 * - Node tells a kind by its internal slot; this tells it by `instanceof`. A `Date`, `Map` or similar from another
 *   realm compares only by its keys, and an object made with `Object.create(Map.prototype)`, with no map inside,
 *   throws rather than comparing as a plain object.
 * - A Proxy is compared through its traps, as any object is; Node sees through some of them.
 * - Node keeps the objects it is inside in one set shared by both sides; this keeps one set a side, which only
 *   answers differently when a value on one side is also an ancestor on the other.
 * - Node's own kinds (`KeyObject`, `CryptoKey`, `Buffer`'s custom comparison) aren't known here; a `Buffer` is a
 *   `Uint8Array` subclass and compares by its bytes.
 */

// A key that names an element, as a typed array's indices do.
const indexKeyPattern = /^(?:0|[1-9][0-9]*)$/u;

// An object or array, as opposed to a primitive or a function, which compare by identity alone.
function objectOrNull(value: unknown): object | null {
    return typeof value === 'object' ? value : null;
}

// Whether two runs of bytes are the same length and hold the same bytes.
function bytesEqual(actual: Uint8Array, expected: Uint8Array): boolean {
    if(actual.length !== expected.length) {
        return false;
    }
    for(let index = 0; index < actual.length; index++) {
        if(actual[index] !== expected[index]) {
            return false;
        }
    }
    return true;
}

// An object's own enumerable string and symbol keys, without index keys when skipIndices is set.
function enumerableOwnKeys(value: object, skipIndices: boolean): (string | symbol)[] {
    const keys: (string | symbol)[] = Object.keys(value).filter(function(key) {
        return !skipIndices || !indexKeyPattern.test(key);
    });
    for(const symbol of Object.getOwnPropertySymbols(value)) {
        if(Object.prototype.propertyIsEnumerable.call(value, symbol)) {
            keys.push(symbol);
        }
    }
    return keys;
}

// Whether two boxed primitives hold the same value, or true when neither is one.
function boxedPrimitivesEqual(actual: object, expected: object): boolean {
    if(actual instanceof Number && expected instanceof Number) {
        return Object.is(Number.prototype.valueOf.call(actual), Number.prototype.valueOf.call(expected));
    }
    if(actual instanceof String && expected instanceof String) {
        return String.prototype.valueOf.call(actual) === String.prototype.valueOf.call(expected);
    }
    if(actual instanceof Boolean && expected instanceof Boolean) {
        return Boolean.prototype.valueOf.call(actual) === Boolean.prototype.valueOf.call(expected);
    }
    if(actual instanceof BigInt && expected instanceof BigInt) {
        return BigInt.prototype.valueOf.call(actual) === BigInt.prototype.valueOf.call(expected);
    }
    if(actual instanceof Symbol && expected instanceof Symbol) {
        return Symbol.prototype.valueOf.call(actual) === Symbol.prototype.valueOf.call(expected);
    }
    return true;
}

/*
 * One comparison, holding the objects each side is inside while their children are compared, so a cycle is noticed
 * instead of walked forever. A set a side means an object that is an ancestor on one side and a plain value on the
 * other is still compared as a value there.
 */
class DeepStrictEqualityWalk {
    private readonly actualAncestors = new Set<object>();
    private readonly expectedAncestors = new Set<object>();

    // Whether two values are equal, deeply when both are objects.
    valuesEqual(actual: unknown, expected: unknown): boolean {
        if(Object.is(actual, expected)) {
            return true;
        }
        const actualObject = objectOrNull(actual);
        const expectedObject = objectOrNull(expected);
        if(actualObject === null || expectedObject === null) {
            return false;
        }
        const actualPrototype: unknown = Object.getPrototypeOf(actualObject);
        const expectedPrototype: unknown = Object.getPrototypeOf(expectedObject);
        if(actualPrototype !== expectedPrototype) {
            return false;
        }
        // The tag tells apart what one prototype can't, like an `arguments` object from a plain one.
        if(Object.prototype.toString.call(actualObject) !== Object.prototype.toString.call(expectedObject)) {
            return false;
        }
        const actualSeen = this.actualAncestors.has(actualObject);
        const expectedSeen = this.expectedAncestors.has(expectedObject);
        if(actualSeen || expectedSeen) {
            return actualSeen && expectedSeen;
        }
        this.actualAncestors.add(actualObject);
        this.expectedAncestors.add(expectedObject);
        try {
            return this.objectsEqual(actualObject, expectedObject);
        }
        finally {
            this.actualAncestors.delete(actualObject);
            this.expectedAncestors.delete(expectedObject);
        }
    }

    // Whether two objects of one prototype and tag are equal: what their kind holds inside, then their own keys.
    private objectsEqual(actual: object, expected: object): boolean {
        if(!this.innerValuesEqual(actual, expected)) {
            return false;
        }
        // A typed array's elements are its bytes, compared above, so only its other keys are compared here.
        const skipIndices = ArrayBuffer.isView(actual);
        const actualKeys = enumerableOwnKeys(actual, skipIndices);
        const expectedKeys = enumerableOwnKeys(expected, skipIndices);
        if(actualKeys.length !== expectedKeys.length) {
            return false;
        }
        for(const key of actualKeys) {
            if(!Object.prototype.propertyIsEnumerable.call(expected, key)) {
                return false;
            }
        }
        for(const key of actualKeys) {
            if(!this.valuesEqual(Reflect.get(actual, key), Reflect.get(expected, key))) {
                return false;
            }
        }
        return true;
    }

    // Whether what each kind holds outside its own enumerable keys is equal. A plain object holds nothing there.
    private innerValuesEqual(actual: object, expected: object): boolean {
        if(Array.isArray(actual) && Array.isArray(expected)) {
            // The length isn't an enumerable key, and an array of holes has no keys at all.
            return actual.length === expected.length;
        }
        if(actual instanceof Date && expected instanceof Date) {
            return Object.is(actual.getTime(), expected.getTime());
        }
        if(actual instanceof RegExp && expected instanceof RegExp) {
            return (
                actual.source === expected.source &&
                actual.flags === expected.flags &&
                actual.lastIndex === expected.lastIndex
            );
        }
        if(actual instanceof Error && expected instanceof Error) {
            return this.errorsEqual(actual, expected);
        }
        if(ArrayBuffer.isView(actual) && ArrayBuffer.isView(expected)) {
            return bytesEqual(
                new Uint8Array(actual.buffer, actual.byteOffset, actual.byteLength),
                new Uint8Array(expected.buffer, expected.byteOffset, expected.byteLength),
            );
        }
        if(actual instanceof ArrayBuffer && expected instanceof ArrayBuffer) {
            return bytesEqual(new Uint8Array(actual), new Uint8Array(expected));
        }
        // A browser without cross-origin isolation has no SharedArrayBuffer.
        if(
            typeof SharedArrayBuffer === 'function' &&
            actual instanceof SharedArrayBuffer &&
            expected instanceof SharedArrayBuffer
        ) {
            return bytesEqual(new Uint8Array(actual), new Uint8Array(expected));
        }
        if(actual instanceof Map && expected instanceof Map) {
            return this.mapsEqual(actual, expected);
        }
        if(actual instanceof Set && expected instanceof Set) {
            return this.setsEqual(actual, expected);
        }
        if(actual instanceof WeakMap || actual instanceof WeakSet || actual instanceof Promise) {
            // Two distinct ones differ, since what they hold can't be read; the same one never reaches here.
            return false;
        }
        if(typeof URL === 'function' && actual instanceof URL && expected instanceof URL) {
            return actual.href === expected.href;
        }
        return boxedPrimitivesEqual(actual, expected);
    }

    // Whether two errors match by name and message, and by the cause and errors they hold, none of them enumerable.
    private errorsEqual(actual: Error, expected: Error): boolean {
        if(Reflect.get(actual, 'name') !== Reflect.get(expected, 'name')) {
            return false;
        }
        if(Reflect.get(actual, 'message') !== Reflect.get(expected, 'message')) {
            return false;
        }
        for(const key of ['cause', 'errors']) {
            const actualHolds = Object.hasOwn(actual, key);
            if(actualHolds !== Object.hasOwn(expected, key)) {
                return false;
            }
            if(actualHolds && !this.valuesEqual(Reflect.get(actual, key), Reflect.get(expected, key))) {
                return false;
            }
        }
        return true;
    }

    /*
     * Whether two maps hold the same entries in any order. A primitive key is looked up by the map's own rule, so `0`
     * finds `-0`; an object key is matched to the first unmatched entry whose key and value are both deeply equal, as
     * Node matches them.
     */
    private mapsEqual(actual: ReadonlyMap<unknown, unknown>, expected: ReadonlyMap<unknown, unknown>): boolean {
        if(actual.size !== expected.size) {
            return false;
        }
        const unmatched: (readonly [unknown, unknown])[] = [];
        for(const entry of actual) {
            if(objectOrNull(entry[0]) !== null) {
                unmatched.push(entry);
            }
            else if(!expected.has(entry[0]) || !this.valuesEqual(entry[1], expected.get(entry[0]))) {
                return false;
            }
        }
        for(const entry of expected) {
            if(objectOrNull(entry[0]) === null) {
                continue;
            }
            const index = unmatched.findIndex(
                (candidate) => this.valuesEqual(candidate[0], entry[0]) && this.valuesEqual(candidate[1], entry[1]),
            );
            if(index === -1) {
                return false;
            }
            unmatched.splice(index, 1);
        }
        // Every object key of actual found its match, so with equal sizes the primitive keys left over agree too.
        return unmatched.length === 0;
    }

    // Whether two sets hold the same members in any order, an object member matched deeply as a map's object key is.
    private setsEqual(actual: ReadonlySet<unknown>, expected: ReadonlySet<unknown>): boolean {
        if(actual.size !== expected.size) {
            return false;
        }
        const unmatched: unknown[] = [];
        for(const member of actual) {
            if(objectOrNull(member) !== null) {
                unmatched.push(member);
            }
            else if(!expected.has(member)) {
                return false;
            }
        }
        for(const member of expected) {
            if(objectOrNull(member) === null) {
                continue;
            }
            const index = unmatched.findIndex((candidate) => this.valuesEqual(candidate, member));
            if(index === -1) {
                return false;
            }
            unmatched.splice(index, 1);
        }
        return unmatched.length === 0;
    }
}

/**
 * Whether two values are deeply and strictly equal, as `node:util`'s `isDeepStrictEqual` answers, without importing
 * anything from Node.
 *
 * @param actual The value that came.
 * @param expected The value it should equal.
 */
export function deepStrictEqual(actual: unknown, expected: unknown): boolean {
    return new DeepStrictEqualityWalk().valuesEqual(actual, expected);
}
