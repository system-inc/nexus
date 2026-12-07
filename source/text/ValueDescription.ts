/*
 * A value described for a failure message, written with only what browsers and Node both have, so one `Assert` can
 * say what came in a test and in a browser bundle alike. It prints close to what `node:util`'s `inspect` prints with
 * `{ depth: 12, maxArrayLength: 300, maxStringLength: 4000 }`, in the forms a reader of a failed test needs:
 *
 * - Strings in single quotes, escaped as inspect escapes them, or in double quotes when they hold a single quote and
 *   no double quote, or in backticks when they hold both and no backtick.
 * - `-0`, `1n`, `undefined`, `null`, `Symbol(name)`.
 * - `[ 1, 2 ]`, `{ a: 1 }`, `Map(1) { 'a' => 1 }`, `Set(2) { 1, 2 }`, `Uint8Array(2) [ 1, 2 ]`, and `{}` and `[]`
 *   when empty; a class instance as `ClassName { a: 1 }`.
 * - A date as its ISO time, a regular expression as its source, a function as `[Function: name]`.
 * - An error as its stack's first line, or as `Name: message` where the stack doesn't begin with its name, as in
 *   browsers that leave the header out of the stack.
 * - `[Circular *1]` where a value comes back to an object it is inside, and `<ref *1>` before that object.
 * - `[Object]` and `[Array]` past depth 12, `... N more items` past 300 items, `... N more characters` past 4000
 *   characters.
 *
 * A value goes on one line when the whole of it fits in 72 columns, counting its indentation, and every part of it is
 * itself one line. Otherwise each entry takes a line of its own, indented two spaces a level, each but the last ending
 * with a comma, as inspect's own multi-line form does.
 *
 * Where this differs from inspect: it doesn't group long arrays of short items into columns, doesn't split a long
 * string at its newlines, doesn't hold a value with three nested levels below it off one line, prints an error's
 * header and not its whole stack, and doesn't call a class's own `[util.inspect.custom]`. A getter is shown as
 * `[Getter]` and never called, as inspect shows it.
 */

// How many levels of objects are described before one is named and not opened.
const maximumDepth = 12;
// How many items of an array, typed array, map or set are described before the rest are counted.
const maximumItems = 300;
// How many characters of a string are described before the rest are counted.
const maximumStringLength = 4000;
// How many columns a value can take, its indentation included, and still be described on one line.
const lineWidth = 72;

// A key that names an element, which an array or typed array describes as one of its items and not as a key.
const indexKeyPattern = /^(?:0|[1-9][0-9]*)$/u;

// A key inspect prints bare; any other is quoted.
const bareKeyPattern = /^[a-zA-Z_][a-zA-Z_0-9]*$/u;

// The escapes with a name of their own; every other control character is written as its code in hex.
const namedEscapes = new Map<number, string>([
    [8, '\\b'],
    [9, '\\t'],
    [10, '\\n'],
    [12, '\\f'],
    [13, '\\r'],
    [92, '\\\\'],
]);

/*
 * An object's description before it is joined: what goes before its brackets, the brackets, and its entries. A kind
 * whose header says what it is, like a date or a function, leaves out its empty brackets when it holds no entries.
 */
interface ObjectShapeInterface {
    readonly prefix: string;
    readonly open: string;
    readonly close: string;
    readonly entries: readonly string[];
    readonly bracketsWhenEmpty: boolean;
}

// A number as it reads in source, with the sign of a negative zero kept, which `String` drops.
function describedNumber(value: number): string {
    return Object.is(value, -0) ? '-0' : String(value);
}

// A string in the quotes inspect would choose for it, with control characters, backslashes, the quote itself and
// lone surrogates escaped.
function quotedString(text: string): string {
    let quote = "'";
    if(text.includes("'")) {
        if(!text.includes('"')) {
            quote = '"';
        }
        else if(!text.includes('`') && !text.includes('${')) {
            quote = '`';
        }
    }
    let escaped = '';
    let index = 0;
    while(index < text.length) {
        const code = text.charCodeAt(index);
        if(code === 39 && quote === "'") {
            escaped += "\\'";
        }
        else if(code === 92 || code < 32 || (code > 126 && code < 160)) {
            escaped += namedEscapes.get(code) ?? `\\x${code.toString(16).toUpperCase().padStart(2, '0')}`;
        }
        else if(code >= 0xd800 && code <= 0xdfff) {
            const next = text.charCodeAt(index + 1);
            if(code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
                // A surrogate pair is one character, kept as it is.
                escaped += text.slice(index, index + 2);
                index++;
            }
            else {
                escaped += `\\u${code.toString(16)}`;
            }
        }
        else {
            escaped += text.charAt(index);
        }
        index++;
    }
    return `${quote}${escaped}${quote}`;
}

// A string quoted and escaped, cut past the most characters described with a count of the rest.
function describedString(text: string): string {
    if(text.length <= maximumStringLength) {
        return quotedString(text);
    }
    const remaining = text.length - maximumStringLength;
    return `${quotedString(text.slice(0, maximumStringLength))}... ${remaining} more character${remaining > 1 ? 's' : ''}`;
}

// A shape in braces, after a header that may be empty, that shows its braces even when it holds nothing.
function braced(prefix: string, entries: readonly string[]): ObjectShapeInterface {
    return { prefix, open: '{', close: '}', entries, bracketsWhenEmpty: true };
}

// A shape whose header says what it is, with braces only for the keys it holds.
function headed(prefix: string, entries: readonly string[]): ObjectShapeInterface {
    return { prefix, open: '{', close: '}', entries, bracketsWhenEmpty: false };
}

// A shape joined on one line when it fits and every entry is one line, else with each entry on a line of its own.
function joinedShape(shape: ObjectShapeInterface, indentation: number): string {
    const header = shape.prefix === '' ? '' : `${shape.prefix} `;
    if(shape.entries.length === 0) {
        return shape.bracketsWhenEmpty ? `${header}${shape.open}${shape.close}` : shape.prefix;
    }
    const singleLine = `${header}${shape.open} ${shape.entries.join(', ')} ${shape.close}`;
    if(
        indentation + singleLine.length <= lineWidth &&
        shape.entries.every(function(entry) {
            return !entry.includes('\n');
        })
    ) {
        return singleLine;
    }
    const lineStart = `\n${' '.repeat(indentation)}`;
    return `${header}${shape.open}${lineStart}  ${shape.entries.join(`,${lineStart}  `)}${lineStart}${shape.close}`;
}

// The count of items left undescribed.
function moreItems(remaining: number): string {
    return `... ${remaining} more item${remaining > 1 ? 's' : ''}`;
}

// The items described, as many as the most items allows, then a count of the rest.
function limitedEntries<Item>(items: Iterable<Item>, describe: (item: Item) => string): string[] {
    const entries: string[] = [];
    let remaining = 0;
    for(const item of items) {
        if(entries.length < maximumItems) {
            entries.push(describe(item));
        }
        else {
            remaining++;
        }
    }
    if(remaining > 0) {
        entries.push(moreItems(remaining));
    }
    return entries;
}

// A buffer's bytes in hex, as many as the most items allows, then a count of the rest.
function byteContents(bytes: Uint8Array): string {
    const shown = Array.from(bytes.subarray(0, maximumItems), function(byte) {
        return byte.toString(16).padStart(2, '0');
    });
    const remaining = bytes.length - shown.length;
    const rest = remaining > 0 ? ` ... ${remaining} more byte${remaining > 1 ? 's' : ''}` : '';
    return `<${shown.join(' ')}${rest}>`;
}

// Whether a value is an instance of a constructor, false where the check throws, as for a function with no prototype.
function instanceOf(value: object, constructor: unknown): boolean {
    try {
        return typeof constructor === 'function' && value instanceof constructor;
    }
    catch(error) {
        // instanceof says a constructor it can't check against with a TypeError, and that check is all the try holds.
        if(error instanceof TypeError) {
            return false;
        }
        throw error;
    }
}

/*
 * The name of the class an object was made by: the first constructor along its prototype chain that has a name and
 * that the object is an instance of, so a class's own prototype reads as a plain object. Undefined for an object with
 * no prototype.
 */
function constructorName(value: object): string | undefined {
    let holder: unknown = value;
    while(typeof holder === 'object' || typeof holder === 'function') {
        if(holder === null) {
            return undefined;
        }
        const descriptor = Object.getOwnPropertyDescriptor(holder, 'constructor');
        const constructor: unknown = descriptor?.value;
        if(typeof constructor === 'function') {
            const name: unknown = Reflect.get(constructor, 'name');
            if(typeof name === 'string' && name !== '' && instanceOf(value, constructor)) {
                return name;
            }
        }
        holder = Object.getPrototypeOf(holder);
    }
    return undefined;
}

// A function as `[Function: name]`, by its kind, or a class as `[class Name extends Base]`.
function functionHeader(value: object): string {
    const name: unknown = Reflect.get(value, 'name');
    const nameText = typeof name === 'string' ? name : '';
    if(/^class[\s{]/u.test(Function.prototype.toString.call(value))) {
        const base: unknown = Object.getPrototypeOf(value);
        const baseName: unknown = typeof base === 'function' ? Reflect.get(base, 'name') : undefined;
        const extendsText = typeof baseName === 'string' && baseName !== '' ? ` extends ${baseName}` : '';
        return `[class ${nameText === '' ? '(anonymous)' : nameText}${extendsText}]`;
    }
    // The kind is the function's own constructor: Function, AsyncFunction, GeneratorFunction or AsyncGeneratorFunction.
    const kind = constructorName(value) ?? 'Function';
    return nameText === '' ? `[${kind} (anonymous)]` : `[${kind}: ${nameText}]`;
}

// An error's first line: its stack's first line where the stack begins with its name, as V8 writes it, else
// `Name: message`, as for a browser whose stack holds only frames.
function errorHeader(value: Error): string {
    const name: unknown = Reflect.get(value, 'name');
    const message: unknown = Reflect.get(value, 'message');
    const stack: unknown = Reflect.get(value, 'stack');
    const nameText = typeof name === 'string' ? name : 'Error';
    if(typeof stack === 'string') {
        const firstLine = stack.split('\n')[0] ?? '';
        if(firstLine.startsWith(nameText)) {
            return firstLine;
        }
    }
    return typeof message === 'string' && message !== '' ? `${nameText}: ${message}` : nameText;
}

// A boxed primitive as `[Number: 1]`, or undefined when the value isn't one.
function boxedHeader(value: object): string | undefined {
    if(value instanceof Number) {
        return `[Number: ${describedNumber(Number.prototype.valueOf.call(value))}]`;
    }
    if(value instanceof String) {
        return `[String: ${describedString(String.prototype.valueOf.call(value))}]`;
    }
    if(value instanceof Boolean) {
        return `[Boolean: ${String(Boolean.prototype.valueOf.call(value))}]`;
    }
    if(value instanceof BigInt) {
        return `[BigInt: ${BigInt.prototype.valueOf.call(value)}n]`;
    }
    if(value instanceof Symbol) {
        return `[Symbol: ${Symbol.prototype.valueOf.call(value).toString()}]`;
    }
    return undefined;
}

/*
 * One description, holding the objects it is inside, so a value that comes back to one is named and not walked
 * forever, and the number each such object was given, so it can be marked where it begins.
 */
class ValueDescriber {
    private readonly ancestors: object[] = [];
    private readonly circularReferences = new Map<object, number>();

    // A value described at a depth of nesting, with its later lines indented by indentation columns.
    described(value: unknown, depth: number, indentation: number): string {
        switch(typeof value) {
            case 'string':
                return describedString(value);
            case 'number':
                return describedNumber(value);
            case 'bigint':
                return `${value}n`;
            case 'symbol':
                return value.toString();
            case 'boolean':
            case 'undefined':
                return String(value);
            case 'function':
                return this.describedObject(value, depth, indentation);
            case 'object':
                return value === null ? 'null' : this.describedObject(value, depth, indentation);
        }
    }

    // An object or function described whole, or named only, past the deepest level or where it comes back to itself.
    private describedObject(value: object, depth: number, indentation: number): string {
        if(this.ancestors.includes(value)) {
            let reference = this.circularReferences.get(value);
            if(reference === undefined) {
                reference = this.circularReferences.size + 1;
                this.circularReferences.set(value, reference);
            }
            return `[Circular *${reference}]`;
        }
        if(depth > maximumDepth && typeof value === 'object') {
            const name = constructorName(value);
            return name === undefined ? '[Object: null prototype]' : `[${name}]`;
        }
        this.ancestors.push(value);
        let text: string;
        try {
            text = joinedShape(this.objectShape(value, depth, indentation), indentation);
        }
        finally {
            this.ancestors.pop();
        }
        const reference = this.circularReferences.get(value);
        return reference === undefined ? text : `<ref *${reference}> ${text}`;
    }

    // An object's shape: what goes before its brackets, by its kind, and the entries it holds.
    private objectShape(value: object, depth: number, indentation: number): ObjectShapeInterface {
        const name = constructorName(value);
        if(typeof value === 'function') {
            return headed(functionHeader(value), this.propertyEntries(value, false, depth, indentation));
        }
        if(Array.isArray(value)) {
            const array: readonly unknown[] = value;
            return {
                prefix: name === 'Array' ? '' : `${name ?? 'Array'}(${array.length})`,
                open: '[',
                close: ']',
                entries: [
                    ...this.arrayEntries(array, depth, indentation),
                    ...this.propertyEntries(value, true, depth, indentation),
                ],
                bracketsWhenEmpty: true,
            };
        }
        if(value instanceof DataView) {
            return braced(name ?? 'DataView', [
                `[byteLength]: ${value.byteLength}`,
                `[byteOffset]: ${value.byteOffset}`,
                `[buffer]: ${this.described(value.buffer, depth + 1, indentation + 2)}`,
            ]);
        }
        if(ArrayBuffer.isView(value)) {
            return this.typedArrayShape(value, name, depth, indentation);
        }
        if(
            value instanceof ArrayBuffer ||
            (typeof SharedArrayBuffer === 'function' && value instanceof SharedArrayBuffer)
        ) {
            return braced(name ?? 'ArrayBuffer', [
                `[Uint8Contents]: ${byteContents(new Uint8Array(value))}`,
                `[byteLength]: ${value.byteLength}`,
                ...this.propertyEntries(value, false, depth, indentation),
            ]);
        }
        if(value instanceof Map) {
            const map: ReadonlyMap<unknown, unknown> = value;
            return braced(`${name ?? 'Map'}(${map.size})`, [
                ...limitedEntries(map, (entry) => {
                    const key = this.described(entry[0], depth + 1, indentation + 2);
                    return `${key} => ${this.described(entry[1], depth + 1, indentation + 2)}`;
                }),
                ...this.propertyEntries(value, false, depth, indentation),
            ]);
        }
        if(value instanceof Set) {
            const set: ReadonlySet<unknown> = value;
            return braced(`${name ?? 'Set'}(${set.size})`, [
                ...limitedEntries(set, (member) => this.described(member, depth + 1, indentation + 2)),
                ...this.propertyEntries(value, false, depth, indentation),
            ]);
        }
        if(value instanceof WeakMap || value instanceof WeakSet) {
            return braced(name ?? 'WeakMap', ['<items unknown>']);
        }
        return this.headedShape(value, name, depth, indentation);
    }

    // The shape of the kinds described by a header of their own, followed by their keys: dates, regular expressions,
    // errors, boxed primitives, and plain objects and class instances, whose header is their class's name.
    private headedShape(
        value: object,
        name: string | undefined,
        depth: number,
        indentation: number,
    ): ObjectShapeInterface {
        // A boxed string's characters are its value, shown in its header, not keys.
        const properties = this.propertyEntries(value, value instanceof String, depth, indentation);
        if(value instanceof Date) {
            return headed(Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString(), properties);
        }
        if(value instanceof RegExp) {
            return headed(RegExp.prototype.toString.call(value), properties);
        }
        if(value instanceof Error) {
            const hidden: string[] = [];
            for(const key of ['cause', 'errors']) {
                if(Object.hasOwn(value, key) && !Object.prototype.propertyIsEnumerable.call(value, key)) {
                    hidden.push(`[${key}]: ${this.described(Reflect.get(value, key), depth + 1, indentation + 2)}`);
                }
            }
            return headed(errorHeader(value), [...properties, ...hidden]);
        }
        const boxed = boxedHeader(value);
        if(boxed !== undefined) {
            return headed(boxed, properties);
        }
        if(name === undefined) {
            return braced('[Object: null prototype]', properties);
        }
        return braced(name === 'Object' ? '' : name, properties);
    }

    // A typed array's shape: its elements, as many as are described, then its other keys.
    private typedArrayShape(
        value: ArrayBufferView,
        name: string | undefined,
        depth: number,
        indentation: number,
    ): ObjectShapeInterface {
        const length: unknown = Reflect.get(value, 'length');
        const elements: unknown[] = [];
        if(typeof length === 'number') {
            for(let index = 0; index < length; index++) {
                elements.push(Reflect.get(value, index));
            }
        }
        return {
            prefix: `${name ?? 'TypedArray'}(${elements.length})`,
            open: '[',
            close: ']',
            entries: [
                ...limitedEntries(elements, (element) => this.described(element, depth + 1, indentation + 2)),
                ...this.propertyEntries(value, true, depth, indentation),
            ],
            bracketsWhenEmpty: true,
        };
    }

    // An array's elements, with each run of holes counted as one entry, as many as the most items allows.
    private arrayEntries(array: readonly unknown[], depth: number, indentation: number): string[] {
        const entries: string[] = [];
        let index = 0;
        // The indices that hold an element, read only once a hole is met, so a dense array never lists its keys.
        let heldIndices: number[] | undefined;
        while(index < array.length && entries.length < maximumItems) {
            if(Object.hasOwn(array, index)) {
                entries.push(this.described(array[index], depth + 1, indentation + 2));
                index++;
                continue;
            }
            heldIndices ??= Object.keys(array)
                .filter(function(key) {
                    return indexKeyPattern.test(key);
                })
                .map(Number);
            const holeStart = index;
            const nextHeld = heldIndices.find(function(held) {
                return held > holeStart;
            });
            const holes = (nextHeld ?? array.length) - index;
            entries.push(`<${holes} empty item${holes > 1 ? 's' : ''}>`);
            index += holes;
        }
        if(index < array.length) {
            entries.push(moreItems(array.length - index));
        }
        return entries;
    }

    // An object's own enumerable keys and their values, string keys first, then symbols, without index keys when
    // skipIndices is set. An accessor is named and not called, so describing a value never runs its code.
    private propertyEntries(value: object, skipIndices: boolean, depth: number, indentation: number): string[] {
        const keys: (string | symbol)[] = Object.keys(value).filter(function(key) {
            return !skipIndices || !indexKeyPattern.test(key);
        });
        for(const symbol of Object.getOwnPropertySymbols(value)) {
            if(Object.prototype.propertyIsEnumerable.call(value, symbol)) {
                keys.push(symbol);
            }
        }
        return keys.map((key) => {
            const keyText =
                typeof key === 'symbol' ? key.toString() : bareKeyPattern.test(key) ? key : quotedString(key);
            const descriptor = Object.getOwnPropertyDescriptor(value, key);
            if(descriptor === undefined) {
                return `${keyText}: undefined`;
            }
            if(descriptor.get !== undefined || descriptor.set !== undefined) {
                const accessor =
                    descriptor.get === undefined ? 'Setter' : descriptor.set === undefined ? 'Getter' : 'Getter/Setter';
                return `${keyText}: [${accessor}]`;
            }
            const propertyValue: unknown = descriptor.value;
            return `${keyText}: ${this.described(propertyValue, depth + 1, indentation + 2)}`;
        });
    }
}

/**
 * Describes a value for a failure message, close to how `node:util`'s `inspect` prints it, without importing anything
 * from Node.
 *
 * @param value The value to describe.
 */
export function describeValue(value: unknown): string {
    return new ValueDescriber().described(value, 0, 0);
}
