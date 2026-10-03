// Dependencies - Nexus
import { assert, required } from '@nexus/source/errors/Assert';
import type { ConstructorType, NestedConstructorType } from '@nexus/source/types/ClassTypes';
import { isConstructor } from '@nexus/source/types/ClassTypes';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// Helper to get GeneratorFunction and AsyncFunction constructors. The bodies are empty because only
// each function's constructor is wanted, never the function itself.
const generatorFunction = function*() {
    // Empty: read for its constructor, never run
}.constructor as ConstructorType;
const asyncFunction = async function() {
    // Empty: read for its constructor, never run
}.constructor as ConstructorType;

describe('Constructor', function() {
    // Test classes for constructor testing
    class SimpleClass {
        constructor(public value: string) {}
    }

    class ComplexClass {
        constructor(
            public name: string,
            public age: number,
            public active: boolean = true,
        ) {}

        method() {
            return `${this.name} is ${this.age} years old`;
        }
    }

    // A class whose constructor takes nothing. The field is set by the implicit constructor, so the
    // fixture stays a real class rather than an empty one
    class NoParamClass {
        readonly kind = 'NoParameters';
    }

    class GenericClass<T> {
        constructor(public data: T) {}
    }

    // Abstract class for testing
    abstract class AbstractClass {
        constructor(public id: number) {}
        abstract abstractMethod(): void;
    }

    class ConcreteClass extends AbstractClass {
        constructor(
            id: number,
            public name: string,
        ) {
            super(id);
        }
        abstractMethod(): void {
            // Implementation
        }
    }

    describe('Type Definitions', function() {
        describe('Constructor<T, A> type', function() {
            test('should work with simple constructor signatures', function() {
                // Using object types to avoid wrapper object type warnings
                const stringConstructor: ConstructorType<object, [string]> = String;
                const numberConstructor: ConstructorType<object, [number | undefined]> = Number;
                const booleanConstructor: ConstructorType<object, [boolean | undefined]> = Boolean;

                expect(typeof stringConstructor).toBe('function');
                expect(typeof numberConstructor).toBe('function');
                expect(typeof booleanConstructor).toBe('function');

                // Test construction
                const string = new stringConstructor('test');
                const number = new numberConstructor(42);
                const bool = new booleanConstructor(true);

                expect(string).toBeInstanceOf(String);
                expect(number).toBeInstanceOf(Number);
                expect(bool).toBeInstanceOf(Boolean);
            });

            test('should work with custom class constructors', function() {
                const simpleConstructor: ConstructorType<SimpleClass, [string]> = SimpleClass;
                const complexConstructor: ConstructorType<ComplexClass, [string, number, boolean?]> = ComplexClass;

                expect(typeof simpleConstructor).toBe('function');
                expect(typeof complexConstructor).toBe('function');

                // Test construction
                const simple = new simpleConstructor('test');
                const complex = new complexConstructor('Alice', 30, false);

                expect(simple).toBeInstanceOf(SimpleClass);
                expect(simple.value).toBe('test');
                expect(complex).toBeInstanceOf(ComplexClass);
                expect(complex.name).toBe('Alice');
                expect(complex.age).toBe(30);
                expect(complex.active).toBe(false);
            });

            test('should work with no-parameter constructors', function() {
                const noParamConstructor: ConstructorType<NoParamClass, []> = NoParamClass;

                expect(typeof noParamConstructor).toBe('function');

                const instance = new noParamConstructor();
                expect(instance).toBeInstanceOf(NoParamClass);
            });

            test('should work with built-in constructors', function() {
                const dateConstructor: ConstructorType<Date, [string | number | Date | undefined]> = Date;
                const arrayConstructor: ConstructorType<unknown[], [number | undefined]> = Array;
                const objectConstructor: ConstructorType<object, []> = Object;

                expect(typeof dateConstructor).toBe('function');
                expect(typeof arrayConstructor).toBe('function');
                expect(typeof objectConstructor).toBe('function');

                // Test construction
                const date = new dateConstructor('2023-01-01');
                const array = new arrayConstructor(5);
                const object = new objectConstructor();

                expect(date).toBeInstanceOf(Date);
                expect(array).toBeInstanceOf(Array);
                expect(array).toHaveLength(5);
                expect(object).toBeInstanceOf(Object);
            });

            test('should work with generic constructors', function() {
                const genericStringConstructor: ConstructorType<GenericClass<string>, [string]> = GenericClass;
                const genericNumberConstructor: ConstructorType<GenericClass<number>, [number]> = GenericClass;

                expect(typeof genericStringConstructor).toBe('function');
                expect(typeof genericNumberConstructor).toBe('function');

                const stringInstance = new genericStringConstructor('test');
                const numberInstance = new genericNumberConstructor(42);

                expect(stringInstance).toBeInstanceOf(GenericClass);
                expect(stringInstance.data).toBe('test');
                expect(numberInstance).toBeInstanceOf(GenericClass);
                expect(numberInstance.data).toBe(42);
            });

            test('should work with inheritance', function() {
                const concreteConstructor: ConstructorType<ConcreteClass, [number, string]> = ConcreteClass;

                expect(typeof concreteConstructor).toBe('function');

                const instance = new concreteConstructor(1, 'test');
                expect(instance).toBeInstanceOf(ConcreteClass);
                expect(instance).toBeInstanceOf(AbstractClass);
                expect(instance.id).toBe(1);
                expect(instance.name).toBe('test');
            });

            test('should default to object type when no type parameter provided', function() {
                const defaultConstructor: ConstructorType = Object;
                expect(typeof defaultConstructor).toBe('function');

                const instance = new defaultConstructor();
                expect(typeof instance).toBe('object');
            });

            test('should work with any[] default for arguments', function() {
                const flexibleConstructor: ConstructorType<SimpleClass> = SimpleClass;
                expect(typeof flexibleConstructor).toBe('function');

                // This should work even though we didn't specify argument types
                const instance = new flexibleConstructor('test');
                expect(instance).toBeInstanceOf(SimpleClass);
                expect(instance.value).toBe('test');
            });
        });

        describe('NestedConstructor<T> type', function() {
            test('should accept single constructors', function() {
                const singleConstructor: NestedConstructorType<SimpleClass> = SimpleClass;
                expect(typeof singleConstructor).toBe('function');
            });

            test('should accept arrays of constructors', function() {
                const constructorArray: NestedConstructorType<object> = [SimpleClass, ComplexClass, NoParamClass];

                expect(Array.isArray(constructorArray)).toBe(true);
                expect(constructorArray).toHaveLength(3);
                expect(typeof constructorArray[0]).toBe('function');
                expect(typeof constructorArray[1]).toBe('function');
                expect(typeof constructorArray[2]).toBe('function');
            });

            test('should accept deeply nested arrays', function() {
                const deeplyNested: NestedConstructorType<object> = [SimpleClass, [ComplexClass, [NoParamClass]]];

                expect(Array.isArray(deeplyNested)).toBe(true);
                expect(typeof deeplyNested[0]).toBe('function');
                expect(Array.isArray(deeplyNested[1])).toBe(true);
                const secondLevel = required(deeplyNested[1], 'The fixture nests a second level at index 1.');
                expect(typeof (secondLevel as NestedConstructorType<object>[])[0]).toBe('function');
                expect(Array.isArray((secondLevel as NestedConstructorType<object>[])[1])).toBe(true);
            });

            test('should work with mixed nesting levels', function() {
                const mixed: NestedConstructorType<object> = [
                    SimpleClass,
                    [ComplexClass],
                    [[NoParamClass]],
                    [[[Date]]],
                ];

                expect(Array.isArray(mixed)).toBe(true);
                expect(mixed).toHaveLength(4);
                expect(typeof mixed[0]).toBe('function');
                expect(Array.isArray(mixed[1])).toBe(true);
                expect(Array.isArray(mixed[2])).toBe(true);
                expect(Array.isArray(mixed[3])).toBe(true);
            });

            test('should work with specific type constraints', function() {
                const typedNested: NestedConstructorType<SimpleClass> = [SimpleClass, [SimpleClass, SimpleClass]];

                expect(Array.isArray(typedNested)).toBe(true);
                expect(typeof typedNested[0]).toBe('function');
                expect(Array.isArray(typedNested[1])).toBe(true);
            });
        });
    });

    describe('isConstructor function', function() {
        describe('should return true for constructor functions', function() {
            test('custom class constructors', function() {
                expect(isConstructor(SimpleClass)).toBe(true);
                expect(isConstructor(ComplexClass)).toBe(true);
                expect(isConstructor(NoParamClass)).toBe(true);
                expect(isConstructor(GenericClass)).toBe(true);
            });

            test('built-in constructors', function() {
                expect(isConstructor(Object)).toBe(true);
                expect(isConstructor(Array)).toBe(true);
                expect(isConstructor(String)).toBe(true);
                expect(isConstructor(Number)).toBe(true);
                expect(isConstructor(Boolean)).toBe(true);
                expect(isConstructor(Date)).toBe(true);
                expect(isConstructor(RegExp)).toBe(true);
                expect(isConstructor(Error)).toBe(true);
                expect(isConstructor(Map)).toBe(true);
                expect(isConstructor(Set)).toBe(true);
                expect(isConstructor(Promise)).toBe(true);
            });

            test('function constructors created at runtime', function() {
                const runtimeConstructor = function(this: { value: string }, value: string) {
                    (this as { value: string }).value = value;
                };
                // `Function.prototype` is typed `any`; read it as an unknown and check it before writing.
                const runtimePrototype: unknown = runtimeConstructor.prototype;
                assert(isObjectRecord(runtimePrototype), 'A function expression always carries a prototype object');
                runtimePrototype['method'] = function(this: { value: string }) {
                    return this.value;
                };

                expect(isConstructor(runtimeConstructor)).toBe(true);
            });

            test('class expressions', function() {
                const classExpression = class {
                    constructor(public value: string) {}
                };

                expect(isConstructor(classExpression)).toBe(true);
            });

            test('inherited classes', function() {
                expect(isConstructor(ConcreteClass)).toBe(true);
                expect(isConstructor(AbstractClass)).toBe(true);
            });

            test('constructor functions with modified prototypes', function() {
                function CustomConstructor(this: { name: string }, name: string) {
                    (this as { name: string }).name = name;
                }
                CustomConstructor.prototype = {
                    constructor: CustomConstructor,
                    getName: function(this: { name: string }): string {
                        return this.name;
                    },
                };

                expect(isConstructor(CustomConstructor)).toBe(true);
            });
        });

        describe('should return false for non-constructor functions', function() {
            test('regular functions', function() {
                const regularFunction = function() {
                    return 'hello';
                };
                const arrowFunction = () => 'hello';

                // Regular functions have prototype.constructor, so they're detected as constructors
                expect(isConstructor(regularFunction)).toBe(true);
                // Arrow functions don't have prototype
                expect(isConstructor(arrowFunction)).toBe(false);
            });

            test('bound functions', function() {
                const boundFunction = SimpleClass.bind(null);
                // Bound constructors lose their prototype property structure
                expect(isConstructor(boundFunction)).toBe(false);
            });

            test('functions without prototype', function() {
                // An expression body, not an empty block: the formatter breaks `{ /* comment */ }` onto
                // lines, and a multi-line arrow is rewritten as a function, which has a prototype.
                const noProtoFunction = () => undefined;
                expect(isConstructor(noProtoFunction)).toBe(false);
            });

            test('functions with null prototype', function() {
                function nullProtoFunction() {
                    // Empty: only its prototype is under test
                }
                (nullProtoFunction as { prototype: unknown }).prototype = null;
                // A null prototype has no constructor to find, so the answer is no rather than a TypeError
                expect(isConstructor(nullProtoFunction)).toBe(false);
            });

            test('functions with non-object prototype', function() {
                function stringProtoFunction() {
                    // Empty: only its prototype is under test
                }
                (stringProtoFunction as { prototype: unknown }).prototype = 'not an object';
                expect(isConstructor(stringProtoFunction)).toBe(false);
            });

            test('functions with prototype lacking constructor', function() {
                function noConstructorFunction() {
                    // Empty: only its prototype is under test
                }
                const originalProto: unknown = noConstructorFunction.prototype;
                // Create object with null prototype to truly lack constructor
                const nullPrototype: unknown = Object.create(null);
                Object.defineProperty(noConstructorFunction, 'prototype', { value: nullPrototype });
                expect(isConstructor(noConstructorFunction)).toBe(false);
                // Restore original for cleanup
                (noConstructorFunction as { prototype: unknown }).prototype = originalProto;
            });

            test('functions with non-function constructor', function() {
                function badConstructorFunction() {
                    // Empty: only its prototype is under test
                }
                (badConstructorFunction.prototype as { constructor: unknown }).constructor = 'not a function';
                expect(isConstructor(badConstructorFunction)).toBe(false);
            });
        });

        describe('should return false for non-function values', function() {
            test('primitive values', function() {
                expect(isConstructor(null)).toBe(false);
                expect(isConstructor(undefined)).toBe(false);
                expect(isConstructor('string')).toBe(false);
                expect(isConstructor(42)).toBe(false);
                expect(isConstructor(true)).toBe(false);
                expect(isConstructor(Symbol('test'))).toBe(false);
                expect(isConstructor(123n)).toBe(false);
            });

            test('objects', function() {
                expect(isConstructor({})).toBe(false);
                expect(isConstructor([])).toBe(false);
                expect(isConstructor(new Date())).toBe(false);
                expect(isConstructor(/test/)).toBe(false);
                expect(isConstructor(new Map())).toBe(false);
                expect(isConstructor(new Set())).toBe(false);
            });

            test('class instances', function() {
                const simpleInstance = new SimpleClass('test');
                const complexInstance = new ComplexClass('test', 25);

                expect(isConstructor(simpleInstance)).toBe(false);
                expect(isConstructor(complexInstance)).toBe(false);
            });
        });

        describe('edge cases', function() {
            test('should handle Proxy objects', function() {
                const proxyConstructor = new Proxy(SimpleClass, {});
                // Proxy should preserve constructor behavior
                expect(isConstructor(proxyConstructor)).toBe(true);
            });

            test('should handle functions with prototype chains', function() {
                function ParentConstructor(this: { value: string }, value: string) {
                    (this as { value: string }).value = value;
                }

                function ChildConstructor(this: { value: string; extra: number }, value: string, extra: number) {
                    ParentConstructor.call(this, value);
                    (this as { value: string; extra: number }).extra = extra;
                }

                // Chain the child's prototype onto the parent's, keeping its own `constructor`.
                const parentPrototype: unknown = ParentConstructor.prototype;
                const childPrototype: unknown = ChildConstructor.prototype;
                assert(
                    isObjectRecord(parentPrototype) && isObjectRecord(childPrototype),
                    'Function declarations always carry a prototype object',
                );
                Object.setPrototypeOf(childPrototype, parentPrototype);

                expect(isConstructor(ParentConstructor)).toBe(true);
                expect(isConstructor(ChildConstructor)).toBe(true);
            });

            test('should handle frozen functions', function() {
                const frozenConstructor = Object.freeze(SimpleClass);
                expect(isConstructor(frozenConstructor)).toBe(true);
            });

            test('should handle sealed functions', function() {
                const sealedConstructor = Object.seal(SimpleClass);
                expect(isConstructor(sealedConstructor)).toBe(true);
            });

            test('should handle functions with modified name', function() {
                function OriginalName() {
                    // Empty: only its name is under test
                }
                Object.defineProperty(OriginalName, 'name', {
                    value: 'ModifiedName',
                });
                expect(isConstructor(OriginalName)).toBe(true);
            });

            test('should handle native constructors with unusual properties', function() {
                // Function constructor has a function prototype, not object
                expect(isConstructor(Function)).toBe(false);
                // GeneratorFunction and AsyncFunction are actually valid constructors
                expect(isConstructor(generatorFunction)).toBe(true);
                expect(isConstructor(asyncFunction)).toBe(true);
            });
        });
    });

    describe('Integration tests', function() {
        test('should work with type guards in practical scenarios', function() {
            const values = [
                SimpleClass,
                ComplexClass,
                Object,
                Array,
                // An arrow function, which is not a constructor (an expression body keeps it one).
                () => undefined,
                'not a constructor',
                42,
                {},
                new SimpleClass('test'),
                null,
                undefined,
            ];

            const constructors = values.filter(isConstructor);

            expect(constructors).toHaveLength(4);
            expect(constructors).toContain(SimpleClass);
            expect(constructors).toContain(ComplexClass);
            expect(constructors).toContain(Object);
            expect(constructors).toContain(Array);
        });

        test('should preserve type information after type guard', function() {
            function createInstance(classType: unknown, ...constructorArguments: unknown[]): object | null {
                if(isConstructor(classType)) {
                    // TypeScript should know classType is Constructor here
                    return new classType(...constructorArguments);
                }
                return null;
            }

            const simpleInstance = createInstance(SimpleClass, 'test');
            const complexInstance = createInstance(ComplexClass, 'Alice', 30);
            const invalidInstance = createInstance('not a constructor');

            expect(simpleInstance).toBeInstanceOf(SimpleClass);
            assert(
                simpleInstance instanceof SimpleClass,
                'SimpleClass is a constructor, so createInstance builds an instance of it.',
            );
            expect(simpleInstance.value).toBe('test');
            expect(complexInstance).toBeInstanceOf(ComplexClass);
            assert(
                complexInstance instanceof ComplexClass,
                'ComplexClass is a constructor, so createInstance builds an instance of it.',
            );
            expect(complexInstance.name).toBe('Alice');
            expect(invalidInstance).toBeNull();
        });

        test('should work with constructor factories', function() {
            function createConstructor<T>(
                baseConstructor: ConstructorType<T>,
                ...mixins: ConstructorType[]
            ): ConstructorType<T> {
                // Verify all inputs are constructors
                if(!isConstructor(baseConstructor)) {
                    throw new Error('Base must be a constructor');
                }

                for(const mixin of mixins) {
                    if(!isConstructor(mixin)) {
                        throw new Error('All mixins must be constructors');
                    }
                }

                // Simple factory implementation
                return baseConstructor;
            }

            const factoryResult = createConstructor(SimpleClass, ComplexClass);
            expect(isConstructor(factoryResult)).toBe(true);
            expect(factoryResult).toBe(SimpleClass);

            // Should throw for non-constructors
            expect(() => createConstructor('not a constructor' as unknown as ConstructorType, SimpleClass)).toThrow(
                'Base must be a constructor',
            );
            expect(() => createConstructor(SimpleClass, 'not a constructor' as unknown as ConstructorType)).toThrow(
                'All mixins must be constructors',
            );
        });

        test('should work with nested constructor processing', function() {
            function processNestedConstructors(nested: NestedConstructorType): ConstructorType[] {
                const result: ConstructorType[] = [];

                function process(item: NestedConstructorType): void {
                    if(Array.isArray(item)) {
                        item.forEach(process);
                    }
                    else if(isConstructor(item)) {
                        result.push(item);
                    }
                }

                process(nested);
                return result;
            }

            const nestedStructure: NestedConstructorType = [SimpleClass, [ComplexClass, NoParamClass], [[Date, Array]]];

            const flattened = processNestedConstructors(nestedStructure);

            expect(flattened).toHaveLength(5);
            expect(flattened).toContain(SimpleClass);
            expect(flattened).toContain(ComplexClass);
            expect(flattened).toContain(NoParamClass);
            expect(flattened).toContain(Date);
            expect(flattened).toContain(Array);
        });

        test('should work with reflection and metadata systems', function() {
            // Simulate a metadata system that uses Constructor types
            const metadata = new Map<ConstructorType, Record<string, unknown>>();

            function registerMetadata(classType: unknown, data: Record<string, unknown>): void {
                if(isConstructor(classType)) {
                    metadata.set(classType, data);
                }
                else {
                    throw new Error('Can only register metadata for constructors');
                }
            }

            function getMetadata(classType: ConstructorType): Record<string, unknown> | undefined {
                return metadata.get(classType);
            }

            // Register metadata
            registerMetadata(SimpleClass, {
                type: 'simple',
                version: 1,
            });
            registerMetadata(ComplexClass, {
                type: 'complex',
                version: 2,
            });

            // Retrieve metadata
            expect(getMetadata(SimpleClass)).toEqual({
                type: 'simple',
                version: 1,
            });
            expect(getMetadata(ComplexClass)).toEqual({
                type: 'complex',
                version: 2,
            });
            expect(getMetadata(Date)).toBeUndefined();

            // Should throw for non-constructors
            expect(function() {
                registerMetadata('not a constructor', {});
            }).toThrow('Can only register metadata for constructors');
        });
    });
});
