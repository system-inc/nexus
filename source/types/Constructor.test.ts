// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import type { ConstructorType, NestedConstructorType } from '@nexus/source/types/Constructor';
import { isConstructor } from '@nexus/source/types/Constructor';
import { AbstractClass } from '@nexus/source/types/tests/AbstractClass';
import { ComplexClass } from '@nexus/source/types/tests/ComplexClass';
import { ConcreteClass } from '@nexus/source/types/tests/ConcreteClass';
import { GenericClass } from '@nexus/source/types/tests/GenericClass';
import { NoParamClass } from '@nexus/source/types/tests/NoParamClass';
import { SimpleClass } from '@nexus/source/types/tests/SimpleClass';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// Helper to get GeneratorFunction and AsyncFunction constructors. The bodies are empty because only
// each function's constructor is wanted, never the function itself.
const generatorFunction = function*() {
    // Empty: read for its constructor, never run
}.constructor as ConstructorType;
const asynchronousFunction = async function() {
    // Empty: read for its constructor, never run
}.constructor as ConstructorType;

Test.group('Constructor', function() {
    Test.group('Type Definitions', function() {
        Test.group('Constructor<T, A> type', function() {
            Test.case('works with simple constructor signatures', function() {
                // Using object types to avoid wrapper object type warnings
                const stringConstructor: ConstructorType<object, [string]> = String;
                const numberConstructor: ConstructorType<object, [number | undefined]> = Number;
                const booleanConstructor: ConstructorType<object, [boolean | undefined]> = Boolean;

                Assert.equal(typeof stringConstructor, 'function');
                Assert.equal(typeof numberConstructor, 'function');
                Assert.equal(typeof booleanConstructor, 'function');

                // Test construction
                const string = new stringConstructor('test');
                const number = new numberConstructor(42);
                const bool = new booleanConstructor(true);

                Assert.instanceOf(string, String);
                Assert.instanceOf(number, Number);
                Assert.instanceOf(bool, Boolean);
            });

            Test.case('works with custom class constructors', function() {
                const simpleConstructor: ConstructorType<SimpleClass, [string]> = SimpleClass;
                const complexConstructor: ConstructorType<ComplexClass, [string, number, boolean?]> = ComplexClass;

                Assert.equal(typeof simpleConstructor, 'function');
                Assert.equal(typeof complexConstructor, 'function');

                // Test construction
                const simple = new simpleConstructor('test');
                const complex = new complexConstructor('Alice', 30, false);

                Assert.instanceOf(simple, SimpleClass);
                Assert.equal(simple.value, 'test');
                Assert.instanceOf(complex, ComplexClass);
                Assert.equal(complex.name, 'Alice');
                Assert.equal(complex.age, 30);
                Assert.equal(complex.active, false);
            });

            Test.case('works with no-parameter constructors', function() {
                const noParamConstructor: ConstructorType<NoParamClass, []> = NoParamClass;

                Assert.equal(typeof noParamConstructor, 'function');

                const instance = new noParamConstructor();
                Assert.instanceOf(instance, NoParamClass);
            });

            Test.case('works with built-in constructors', function() {
                const dateConstructor: ConstructorType<Date, [string | number | Date | undefined]> = Date;
                const arrayConstructor: ConstructorType<unknown[], [number | undefined]> = Array;
                const objectConstructor: ConstructorType<object, []> = Object;

                Assert.equal(typeof dateConstructor, 'function');
                Assert.equal(typeof arrayConstructor, 'function');
                Assert.equal(typeof objectConstructor, 'function');

                // Test construction
                const date = new dateConstructor('2023-01-01');
                const array = new arrayConstructor(5);
                const object = new objectConstructor();

                Assert.instanceOf(date, Date);
                Assert.instanceOf(array, Array);
                Assert.count(array, 5);
                Assert.instanceOf(object, Object);
            });

            Test.case('works with generic constructors', function() {
                const genericStringConstructor: ConstructorType<GenericClass<string>, [string]> = GenericClass;
                const genericNumberConstructor: ConstructorType<GenericClass<number>, [number]> = GenericClass;

                Assert.equal(typeof genericStringConstructor, 'function');
                Assert.equal(typeof genericNumberConstructor, 'function');

                const stringInstance = new genericStringConstructor('test');
                const numberInstance = new genericNumberConstructor(42);

                Assert.instanceOf(stringInstance, GenericClass);
                Assert.equal(stringInstance.data, 'test');
                Assert.instanceOf(numberInstance, GenericClass);
                Assert.equal(numberInstance.data, 42);
            });

            Test.case('works with inheritance', function() {
                const concreteConstructor: ConstructorType<ConcreteClass, [number, string]> = ConcreteClass;

                Assert.equal(typeof concreteConstructor, 'function');

                const instance = new concreteConstructor(1, 'test');
                Assert.instanceOf(instance, ConcreteClass);
                Assert.instanceOf(instance, AbstractClass);
                Assert.equal(instance.id, 1);
                Assert.equal(instance.name, 'test');
            });

            Test.case('defaults to object type when no type parameter provided', function() {
                const defaultConstructor: ConstructorType = Object;
                Assert.equal(typeof defaultConstructor, 'function');

                const instance = new defaultConstructor();
                Assert.equal(typeof instance, 'object');
            });

            Test.case('works with any[] default for arguments', function() {
                const flexibleConstructor: ConstructorType<SimpleClass> = SimpleClass;
                Assert.equal(typeof flexibleConstructor, 'function');

                // This should work even though we didn't specify argument types
                const instance = new flexibleConstructor('test');
                Assert.instanceOf(instance, SimpleClass);
                Assert.equal(instance.value, 'test');
            });
        });

        Test.group('NestedConstructor<T> type', function() {
            Test.case('accepts single constructors', function() {
                const singleConstructor: NestedConstructorType<SimpleClass> = SimpleClass;
                Assert.equal(typeof singleConstructor, 'function');
            });

            Test.case('accepts arrays of constructors', function() {
                const constructorArray: NestedConstructorType<object> = [SimpleClass, ComplexClass, NoParamClass];

                Assert.equal(Array.isArray(constructorArray), true);
                Assert.count(constructorArray, 3);
                Assert.equal(typeof constructorArray[0], 'function');
                Assert.equal(typeof constructorArray[1], 'function');
                Assert.equal(typeof constructorArray[2], 'function');
            });

            Test.case('accepts deeply nested arrays', function() {
                const deeplyNested: NestedConstructorType<object> = [SimpleClass, [ComplexClass, [NoParamClass]]];

                Assert.equal(Array.isArray(deeplyNested), true);
                Assert.equal(typeof deeplyNested[0], 'function');
                Assert.equal(Array.isArray(deeplyNested[1]), true);
                const secondLevel = Assert.exists(deeplyNested[1], 'The fixture nests a second level at index 1.');
                Assert.equal(typeof (secondLevel as NestedConstructorType<object>[])[0], 'function');
                Assert.equal(Array.isArray((secondLevel as NestedConstructorType<object>[])[1]), true);
            });

            Test.case('works with mixed nesting levels', function() {
                const mixed: NestedConstructorType<object> = [
                    SimpleClass,
                    [ComplexClass],
                    [[NoParamClass]],
                    [[[Date]]],
                ];

                Assert.equal(Array.isArray(mixed), true);
                Assert.count(mixed, 4);
                Assert.equal(typeof mixed[0], 'function');
                Assert.equal(Array.isArray(mixed[1]), true);
                Assert.equal(Array.isArray(mixed[2]), true);
                Assert.equal(Array.isArray(mixed[3]), true);
            });

            Test.case('works with specific type constraints', function() {
                const typedNested: NestedConstructorType<SimpleClass> = [SimpleClass, [SimpleClass, SimpleClass]];

                Assert.equal(Array.isArray(typedNested), true);
                Assert.equal(typeof typedNested[0], 'function');
                Assert.equal(Array.isArray(typedNested[1]), true);
            });
        });
    });

    Test.group('isConstructor function', function() {
        Test.group('returns true for constructor functions', function() {
            Test.case('custom class constructors', function() {
                Assert.equal(isConstructor(SimpleClass), true);
                Assert.equal(isConstructor(ComplexClass), true);
                Assert.equal(isConstructor(NoParamClass), true);
                Assert.equal(isConstructor(GenericClass), true);
            });

            Test.case('built-in constructors', function() {
                Assert.equal(isConstructor(Object), true);
                Assert.equal(isConstructor(Array), true);
                Assert.equal(isConstructor(String), true);
                Assert.equal(isConstructor(Number), true);
                Assert.equal(isConstructor(Boolean), true);
                Assert.equal(isConstructor(Date), true);
                Assert.equal(isConstructor(RegExp), true);
                Assert.equal(isConstructor(Error), true);
                Assert.equal(isConstructor(Map), true);
                Assert.equal(isConstructor(Set), true);
                Assert.equal(isConstructor(Promise), true);
            });

            Test.case('function constructors created at runtime', function() {
                const runtimeConstructor = function(this: { value: string }, value: string) {
                    (this as { value: string }).value = value;
                };
                // `Function.prototype` is typed `any`; read it as an unknown and check it before writing.
                const runtimePrototype: unknown = runtimeConstructor.prototype;
                Assert.true(
                    isObjectRecord(runtimePrototype),
                    'A function expression always carries a prototype object',
                );
                runtimePrototype.method = function(this: { value: string }) {
                    return this.value;
                };

                Assert.equal(isConstructor(runtimeConstructor), true);
            });

            Test.case('class expressions', function() {
                const classExpression = class {
                    constructor(public value: string) {}
                };

                Assert.equal(isConstructor(classExpression), true);
            });

            Test.case('inherited classes', function() {
                Assert.equal(isConstructor(ConcreteClass), true);
                Assert.equal(isConstructor(AbstractClass), true);
            });

            Test.case('constructor functions with modified prototypes', function() {
                function CustomConstructor(this: { name: string }, name: string) {
                    (this as { name: string }).name = name;
                }
                CustomConstructor.prototype = {
                    constructor: CustomConstructor,
                    getName: function(this: { name: string }): string {
                        return this.name;
                    },
                };

                Assert.equal(isConstructor(CustomConstructor), true);
            });
        });

        Test.group('returns false for non-constructor functions', function() {
            Test.case('regular functions', function() {
                const regularFunction = function() {
                    return 'hello';
                };
                const arrowFunction = () => 'hello';

                // Regular functions have prototype.constructor, so they're detected as constructors
                Assert.equal(isConstructor(regularFunction), true);
                // Arrow functions don't have prototype
                Assert.equal(isConstructor(arrowFunction), false);
            });

            Test.case('bound functions', function() {
                const boundFunction = SimpleClass.bind(null);
                // Bound constructors lose their prototype property structure
                Assert.equal(isConstructor(boundFunction), false);
            });

            Test.case('functions without prototype', function() {
                // An expression body, not an empty block: the formatter breaks `{ /* comment */ }` onto
                // lines, and a multi-line arrow is rewritten as a function, which has a prototype.
                const noProtoFunction = () => undefined;
                Assert.equal(isConstructor(noProtoFunction), false);
            });

            Test.case('functions with null prototype', function() {
                function nullProtoFunction() {
                    // Empty: only its prototype is under test
                }
                (nullProtoFunction as { prototype: unknown }).prototype = null;
                // A null prototype has no constructor to find, so the answer is no rather than a TypeError
                Assert.equal(isConstructor(nullProtoFunction), false);
            });

            Test.case('functions with non-object prototype', function() {
                function stringProtoFunction() {
                    // Empty: only its prototype is under test
                }
                (stringProtoFunction as { prototype: unknown }).prototype = 'not an object';
                Assert.equal(isConstructor(stringProtoFunction), false);
            });

            Test.case('functions with prototype lacking constructor', function() {
                function noConstructorFunction() {
                    // Empty: only its prototype is under test
                }
                const originalProto: unknown = noConstructorFunction.prototype;
                // Create object with null prototype to truly lack constructor
                const nullPrototype: unknown = Object.create(null);
                Object.defineProperty(noConstructorFunction, 'prototype', { value: nullPrototype });
                Assert.equal(isConstructor(noConstructorFunction), false);
                // Restore original for cleanup
                (noConstructorFunction as { prototype: unknown }).prototype = originalProto;
            });

            Test.case('functions with non-function constructor', function() {
                function badConstructorFunction() {
                    // Empty: only its prototype is under test
                }
                (badConstructorFunction.prototype as { constructor: unknown }).constructor = 'not a function';
                Assert.equal(isConstructor(badConstructorFunction), false);
            });
        });

        Test.group('returns false for non-function values', function() {
            Test.case('primitive values', function() {
                Assert.equal(isConstructor(null), false);
                Assert.equal(isConstructor(undefined), false);
                Assert.equal(isConstructor('string'), false);
                Assert.equal(isConstructor(42), false);
                Assert.equal(isConstructor(true), false);
                Assert.equal(isConstructor(Symbol('test')), false);
                Assert.equal(isConstructor(123n), false);
            });

            Test.case('objects', function() {
                Assert.equal(isConstructor({}), false);
                Assert.equal(isConstructor([]), false);
                Assert.equal(isConstructor(new Date(0)), false);
                Assert.equal(isConstructor(/test/), false);
                Assert.equal(isConstructor(new Map()), false);
                Assert.equal(isConstructor(new Set()), false);
            });

            Test.case('class instances', function() {
                const simpleInstance = new SimpleClass('test');
                const complexInstance = new ComplexClass('test', 25);

                Assert.equal(isConstructor(simpleInstance), false);
                Assert.equal(isConstructor(complexInstance), false);
            });
        });

        Test.group('edge cases', function() {
            Test.case('handles Proxy objects', function() {
                const proxyConstructor = new Proxy(SimpleClass, {});
                // Proxy should preserve constructor behavior
                Assert.equal(isConstructor(proxyConstructor), true);
            });

            Test.case('handles functions with prototype chains', function() {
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
                Assert.true(
                    isObjectRecord(parentPrototype) && isObjectRecord(childPrototype),
                    'Function declarations always carry a prototype object',
                );
                Object.setPrototypeOf(childPrototype, parentPrototype);

                Assert.equal(isConstructor(ParentConstructor), true);
                Assert.equal(isConstructor(ChildConstructor), true);
            });

            Test.case('handles frozen functions', function() {
                const frozenConstructor = Object.freeze(SimpleClass);
                Assert.equal(isConstructor(frozenConstructor), true);
            });

            Test.case('handles sealed functions', function() {
                const sealedConstructor = Object.seal(SimpleClass);
                Assert.equal(isConstructor(sealedConstructor), true);
            });

            Test.case('handles functions with modified name', function() {
                function originalName() {
                    // Empty: only its name is under test
                }
                Object.defineProperty(originalName, 'name', {
                    value: 'ModifiedName',
                });
                Assert.equal(isConstructor(originalName), true);
            });

            Test.case('handles native constructors with unusual properties', function() {
                // Function constructor has a function prototype, not object
                Assert.equal(isConstructor(Function), false);
                // GeneratorFunction and AsyncFunction are actually valid constructors
                Assert.equal(isConstructor(generatorFunction), true);
                Assert.equal(isConstructor(asynchronousFunction), true);
            });
        });
    });

    Test.group('Integration tests', function() {
        Test.case('works with type guards in practical scenarios', function() {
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

            Assert.count(constructors, 4);
            Assert.contains(constructors, SimpleClass);
            Assert.contains(constructors, ComplexClass);
            Assert.contains(constructors, Object);
            Assert.contains(constructors, Array);
        });

        Test.case('preserves type information after type guard', function() {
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

            Assert.instanceOf(simpleInstance, SimpleClass);
            Assert.instanceOf(
                simpleInstance,
                SimpleClass,
                'SimpleClass is a constructor, so createInstance builds an instance of it.',
            );
            Assert.equal(simpleInstance.value, 'test');
            Assert.instanceOf(complexInstance, ComplexClass);
            Assert.instanceOf(
                complexInstance,
                ComplexClass,
                'ComplexClass is a constructor, so createInstance builds an instance of it.',
            );
            Assert.equal(complexInstance.name, 'Alice');
            Assert.equal(invalidInstance, null);
        });

        Test.case('works with constructor factories', function() {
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
            Assert.equal(isConstructor(factoryResult), true);
            Assert.same(factoryResult, SimpleClass);

            // Should throw for non-constructors
            Assert.throws(() => createConstructor('not a constructor' as unknown as ConstructorType, SimpleClass), {
                message: /Base must be a constructor/u,
            });
            Assert.throws(() => createConstructor(SimpleClass, 'not a constructor' as unknown as ConstructorType), {
                message: /All mixins must be constructors/u,
            });
        });

        Test.case('works with nested constructor processing', function() {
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

            Assert.count(flattened, 5);
            Assert.contains(flattened, SimpleClass);
            Assert.contains(flattened, ComplexClass);
            Assert.contains(flattened, NoParamClass);
            Assert.contains(flattened, Date);
            Assert.contains(flattened, Array);
        });

        Test.case('works with reflection and metadata systems', function() {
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
            Assert.equal(getMetadata(SimpleClass), {
                type: 'simple',
                version: 1,
            });
            Assert.equal(getMetadata(ComplexClass), {
                type: 'complex',
                version: 2,
            });
            Assert.missing(getMetadata(Date));

            // Should throw for non-constructors
            Assert.throws(
                function() {
                    registerMetadata('not a constructor', {});
                },
                { message: /Can only register metadata for constructors/u },
            );
        });
    });
});
