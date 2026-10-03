/*
 * The fixture stays an enum because `typeFunctionUnwrap` is specified to accept one, so the test
 * has to hand it the construct it claims to handle.
 */
// Dependencies - Nexus
import type { ConstructorType } from '@nexus/source/types/ClassTypes';
import type { EnumLikeType } from '@nexus/source/types/ClassTypes';
import type {
    ConstructorTypeFunctionType,
    EnumTypeFunctionType,
    NestedEnumLikeType,
    TypeFunctionType,
} from '@nexus/source/types/ClassTypes';
import { typeFunctionUnwrap } from '@nexus/source/types/ClassTypes';

describe('TypeFunction', function() {
    // Test classes for constructor testing
    class TestClass {
        constructor(public value: string) {}
    }

    class AnotherTestClass {
        constructor(
            public id: number,
            public name: string,
        ) {}
    }

    // Test enums for enum testing
    // eslint-disable-next-line nexus/consistency-no-enum -- Each enum case pairs with an `as const` case below; only a declared enum proves TypeFunctionType accepts one.
    enum TestEnum {
        VALUE1 = 'value1',
        VALUE2 = 'value2',
        VALUE3 = 'value3',
    }

    const testEnumLike = {
        OPTION_A: 'optionA',
        OPTION_B: 'optionB',
        OPTION_C: 'optionC',
    } as const;

    describe('Type Definitions', function() {
        test('ConstructorTypeFunction should work with simple constructor', function() {
            const constructorFunc: ConstructorTypeFunctionType<TestClass> = () => TestClass;
            const result = constructorFunc();
            expect(result).toBe(TestClass);
            expect(typeof result).toBe('function');
        });

        test('ConstructorTypeFunction should work with nested constructor arrays', function() {
            const nestedConstructorFunc: ConstructorTypeFunctionType<TestClass> = () => [TestClass];
            const result = nestedConstructorFunc();
            expect(Array.isArray(result)).toBe(true);
            if(Array.isArray(result)) {
                expect(result[0]).toBe(TestClass);
            }
        });

        test('EnumTypeFunction should work with enum', function() {
            const enumFunc: EnumTypeFunctionType = () => TestEnum;
            const result = enumFunc();
            expect(result).toBe(TestEnum);
            expect(typeof result).toBe('object');
        });

        test('EnumTypeFunction should work with enum-like object', function() {
            const enumLikeFunc: EnumTypeFunctionType = () => testEnumLike;
            const result = enumLikeFunc();
            expect(result).toBe(testEnumLike);
            expect(typeof result).toBe('object');
        });

        test('TypeFunction should accept both constructor and enum functions', function() {
            const constructorTypeFunction: TypeFunctionType<TestClass> = () => TestClass;
            const enumTypeFunction: TypeFunctionType = () => TestEnum;

            expect(typeof constructorTypeFunction).toBe('function');
            expect(typeof enumTypeFunction).toBe('function');
        });
    });

    describe('typeFuncUnwrap', function() {
        describe('Constructor unwrapping', function() {
            test('should unwrap simple constructor function', function() {
                const typeFunction: TypeFunctionType<TestClass> = () => TestClass;
                const result = typeFunctionUnwrap(typeFunction);

                expect(result).toBe(TestClass);
                expect(typeof result).toBe('function');
            });

            test('should unwrap constructor from single-element array', function() {
                const typeFunction: TypeFunctionType<TestClass> = () => [TestClass];
                const result = typeFunctionUnwrap(typeFunction);

                expect(result).toBe(TestClass);
                expect(typeof result).toBe('function');
            });

            test('should unwrap constructor from deeply nested arrays', function() {
                const typeFunction: TypeFunctionType<TestClass> = () => [[[TestClass]]];
                const result = typeFunctionUnwrap(typeFunction);

                expect(result).toBe(TestClass);
                expect(typeof result).toBe('function');
            });

            test('should unwrap different constructor types', function() {
                const testClassFunc: TypeFunctionType<TestClass> = () => TestClass;
                const anotherClassFunc: TypeFunctionType<AnotherTestClass> = () => AnotherTestClass;

                expect(typeFunctionUnwrap(testClassFunc)).toBe(TestClass);
                expect(typeFunctionUnwrap(anotherClassFunc)).toBe(AnotherTestClass);
            });
        });

        describe('Enum unwrapping', function() {
            test('should unwrap enum directly', function() {
                const enumFunc: TypeFunctionType = () => TestEnum;
                const result = typeFunctionUnwrap(enumFunc);

                expect(result).toBe(TestEnum);
                expect(typeof result).toBe('object');
            });

            test('should unwrap enum-like object directly', function() {
                const enumLikeFunc: TypeFunctionType = () => testEnumLike;
                const result = typeFunctionUnwrap(enumLikeFunc);

                expect(result).toBe(testEnumLike);
                expect(typeof result).toBe('object');
            });

            test('should unwrap enum from single-element array', function() {
                const enumFunc: TypeFunctionType = () => [TestEnum];
                const result = typeFunctionUnwrap(enumFunc);

                expect(result).toBe(TestEnum);
                expect(typeof result).toBe('object');
            });

            test('should unwrap enum from deeply nested arrays', function() {
                const enumFunc: TypeFunctionType = () => [[[testEnumLike]]];
                const result = typeFunctionUnwrap(enumFunc);

                expect(result).toBe(testEnumLike);
                expect(typeof result).toBe('object');
            });
        });

        describe('Error cases', function() {
            test('should throw error for empty array', function() {
                const invalidFunc = () => [] as unknown;

                expect(() => typeFunctionUnwrap(invalidFunc as TypeFunctionType)).toThrow(
                    'TypeFunction array literal must have exactly one element',
                );
            });

            test('should throw error for array with multiple elements', function() {
                const invalidFunc = () => [TestClass, AnotherTestClass] as unknown;

                expect(() => typeFunctionUnwrap(invalidFunc as TypeFunctionType)).toThrow(
                    'TypeFunction array literal must have exactly one element',
                );
            });

            test('should throw error for nested empty array', function() {
                const invalidFunc = () => [[]] as unknown;

                expect(() => typeFunctionUnwrap(invalidFunc as TypeFunctionType)).toThrow(
                    'TypeFunction array literal must have exactly one element',
                );
            });

            test('should throw error for nested array with multiple elements', function() {
                const invalidFunc = () => [[TestClass, AnotherTestClass]] as unknown;

                expect(() => typeFunctionUnwrap(invalidFunc as TypeFunctionType)).toThrow(
                    'TypeFunction array literal must have exactly one element',
                );
            });
        });

        describe('Complex nesting scenarios', function() {
            test('should handle alternating nesting levels', function() {
                const complexFunc: TypeFunctionType<TestClass> = () => [[[[TestClass]]]];
                const result = typeFunctionUnwrap(complexFunc);

                expect(result).toBe(TestClass);
            });

            test('should work with very deep nesting', function() {
                // TestEnum wrapped in ten levels of array.
                let deeplyNested: NestedEnumLikeType = TestEnum;
                for(let depth = 0; depth < 10; depth++) {
                    deeplyNested = [deeplyNested];
                }
                const deeplyNestedFunc: TypeFunctionType = () => deeplyNested;
                const result = typeFunctionUnwrap(deeplyNestedFunc);

                expect(result).toBe(TestEnum);
            });
        });

        describe('Return type verification', function() {
            test('should return Constructor type for constructor input', function() {
                const constructorFunc: TypeFunctionType<TestClass> = () => TestClass;
                const result = typeFunctionUnwrap(constructorFunc);

                // Verify it can be used as a constructor
                const instance = new (result as ConstructorType<TestClass>)('test');
                expect(instance).toBeInstanceOf(TestClass);
                expect(instance.value).toBe('test');
            });

            test('should return EnumLike type for enum input', function() {
                const enumFunc: TypeFunctionType = () => TestEnum;
                const result = typeFunctionUnwrap(enumFunc) as EnumLikeType;

                // Verify it has enum properties
                expect(result.VALUE1).toBe('value1');
                expect(result.VALUE2).toBe('value2');
                expect(result.VALUE3).toBe('value3');
            });

            test('should return EnumLike type for enum-like object input', function() {
                const enumLikeFunc: TypeFunctionType = () => testEnumLike;
                const result = typeFunctionUnwrap(enumLikeFunc) as EnumLikeType;

                // Verify it has enum-like properties
                expect(result.OPTION_A).toBe('optionA');
                expect(result.OPTION_B).toBe('optionB');
                expect(result.OPTION_C).toBe('optionC');
            });
        });
    });

    describe('Real-world usage scenarios', function() {
        test('should work in decorator-like pattern', function() {
            // Simulate a metadata system that uses TypeFunction
            const metadata = new Map<string, ConstructorType | EnumLikeType>();

            function processTypeFunction(key: string, typeFunction: TypeFunctionType) {
                const type = typeFunctionUnwrap(typeFunction);
                metadata.set(key, type);
            }

            // Process different types
            processTypeFunction('testClass', () => TestClass);
            processTypeFunction('anotherClass', () => [AnotherTestClass]);
            processTypeFunction('testEnum', () => TestEnum);

            // Verify metadata was stored correctly
            expect(metadata.get('testClass')).toBe(TestClass);
            expect(metadata.get('anotherClass')).toBe(AnotherTestClass);
            expect(metadata.get('testEnum')).toBe(TestEnum);
        });

        test('should work with lazy evaluation pattern', function() {
            // Simulate lazy evaluation where type is resolved only when needed
            let constructorCallCount = 0;
            let enumCallCount = 0;

            const lazyConstructorFunc: TypeFunctionType<TestClass> = function() {
                constructorCallCount++;
                return TestClass;
            };

            const lazyEnumFunc: TypeFunctionType = function() {
                enumCallCount++;
                return TestEnum;
            };

            // Functions are created but not called yet
            expect(constructorCallCount).toBe(0);
            expect(enumCallCount).toBe(0);

            // Only when unwrapped are they evaluated
            const constructorResult = typeFunctionUnwrap(lazyConstructorFunc);
            const enumResult = typeFunctionUnwrap(lazyEnumFunc);

            expect(constructorCallCount).toBe(1);
            expect(enumCallCount).toBe(1);
            expect(constructorResult).toBe(TestClass);
            expect(enumResult).toBe(TestEnum);
        });

        test('should work with conditional type resolution', function() {
            // Test conditional constructor resolution
            const constructorFunc: ConstructorTypeFunctionType<TestClass> = () => TestClass;
            const constructorResult = typeFunctionUnwrap(constructorFunc);
            expect(constructorResult).toBe(TestClass);

            // Test conditional enum resolution
            const enumFunc: EnumTypeFunctionType = () => TestEnum;
            const enumResult = typeFunctionUnwrap(enumFunc);
            expect(enumResult).toBe(TestEnum);

            // Test different constructors based on conditions
            function getConstructorType(useFirst: boolean): ConstructorTypeFunctionType<TestClass | AnotherTestClass> {
                return useFirst ? () => TestClass : () => AnotherTestClass;
            }

            const firstConstructor = typeFunctionUnwrap(getConstructorType(true));
            const secondConstructor = typeFunctionUnwrap(getConstructorType(false));

            expect(firstConstructor).toBe(TestClass);
            expect(secondConstructor).toBe(AnotherTestClass);
        });
    });
});
