/*
 * The fixture stays an enum because `typeFunctionUnwrap` is specified to accept one, so the test
 * has to hand it the construct it claims to handle.
 */
// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import type { ConstructorType } from '@nexus/source/types/Constructor';
import type { EnumLikeType } from '@nexus/source/types/EnumLike';
import type { NestedEnumLikeType } from '@nexus/source/types/EnumLike';
import type {
    ConstructorTypeFunctionType,
    EnumTypeFunctionType,
    TypeFunctionType,
} from '@nexus/source/types/TypeFunction';
import { typeFunctionUnwrap } from '@nexus/source/types/TypeFunction';
import { AnotherTestClass } from '@nexus/source/types/tests/AnotherTestClass';
import { TestClass } from '@nexus/source/types/tests/TestClass';
import { TestEnum, TestEnumLike } from '@nexus/source/types/tests/TypeFunctionFixtures';

Test.group('TypeFunction', function() {
    Test.group('Type Definitions', function() {
        Test.case('ConstructorTypeFunction works with simple constructor', function() {
            const constructorFunction: ConstructorTypeFunctionType<TestClass> = () => TestClass;
            const result = constructorFunction();
            Assert.same(result, TestClass);
            Assert.equal(typeof result, 'function');
        });

        Test.case('ConstructorTypeFunction works with nested constructor arrays', function() {
            const nestedConstructorFunction: ConstructorTypeFunctionType<TestClass> = () => [TestClass];
            const result = nestedConstructorFunction();
            Assert.equal(Array.isArray(result), true);
            if(Array.isArray(result)) {
                Assert.same(result[0], TestClass);
            }
        });

        Test.case('EnumTypeFunction works with enum', function() {
            const enumFunction: EnumTypeFunctionType = () => TestEnum;
            const result = enumFunction();
            Assert.same(result, TestEnum);
            Assert.equal(typeof result, 'object');
        });

        Test.case('EnumTypeFunction works with enum-like object', function() {
            const enumLikeFunction: EnumTypeFunctionType = () => TestEnumLike;
            const result = enumLikeFunction();
            Assert.equal(result, TestEnumLike);
            Assert.equal(typeof result, 'object');
        });

        Test.case('TypeFunction accepts both constructor and enum functions', function() {
            const constructorTypeFunction: TypeFunctionType<TestClass> = () => TestClass;
            const enumTypeFunction: TypeFunctionType = () => TestEnum;

            Assert.equal(typeof constructorTypeFunction, 'function');
            Assert.equal(typeof enumTypeFunction, 'function');
        });
    });

    Test.group('typeFuncUnwrap', function() {
        Test.group('Constructor unwrapping', function() {
            Test.case('unwraps simple constructor function', function() {
                const typeFunction: TypeFunctionType<TestClass> = () => TestClass;
                const result = typeFunctionUnwrap(typeFunction);

                Assert.same(result, TestClass);
                Assert.equal(typeof result, 'function');
            });

            Test.case('unwraps constructor from single-element array', function() {
                const typeFunction: TypeFunctionType<TestClass> = () => [TestClass];
                const result = typeFunctionUnwrap(typeFunction);

                Assert.same(result, TestClass);
                Assert.equal(typeof result, 'function');
            });

            Test.case('unwraps constructor from deeply nested arrays', function() {
                const typeFunction: TypeFunctionType<TestClass> = () => [[[TestClass]]];
                const result = typeFunctionUnwrap(typeFunction);

                Assert.same(result, TestClass);
                Assert.equal(typeof result, 'function');
            });

            Test.case('unwraps different constructor types', function() {
                const testClassFunction: TypeFunctionType<TestClass> = () => TestClass;
                const anotherClassFunction: TypeFunctionType<AnotherTestClass> = () => AnotherTestClass;

                Assert.same(typeFunctionUnwrap(testClassFunction), TestClass);
                Assert.same(typeFunctionUnwrap(anotherClassFunction), AnotherTestClass);
            });
        });

        Test.group('Enum unwrapping', function() {
            Test.case('unwraps enum directly', function() {
                const enumFunction: TypeFunctionType = () => TestEnum;
                const result = typeFunctionUnwrap(enumFunction);

                Assert.same(result, TestEnum);
                Assert.equal(typeof result, 'object');
            });

            Test.case('unwraps enum-like object directly', function() {
                const enumLikeFunction: TypeFunctionType = () => TestEnumLike;
                const result = typeFunctionUnwrap(enumLikeFunction);

                Assert.equal(result, TestEnumLike);
                Assert.equal(typeof result, 'object');
            });

            Test.case('unwraps enum from single-element array', function() {
                const enumFunction: TypeFunctionType = () => [TestEnum];
                const result = typeFunctionUnwrap(enumFunction);

                Assert.same(result, TestEnum);
                Assert.equal(typeof result, 'object');
            });

            Test.case('unwraps enum from deeply nested arrays', function() {
                const enumFunction: TypeFunctionType = () => [[[TestEnumLike]]];
                const result = typeFunctionUnwrap(enumFunction);

                Assert.equal(result, TestEnumLike);
                Assert.equal(typeof result, 'object');
            });
        });

        Test.group('Error cases', function() {
            Test.case('throws error for empty array', function() {
                const invalidFunction = () => [] as unknown;

                Assert.throws(() => typeFunctionUnwrap(invalidFunction as TypeFunctionType), {
                    message: /TypeFunction array literal must have exactly one element/u,
                });
            });

            Test.case('throws error for array with multiple elements', function() {
                const invalidFunction = () => [TestClass, AnotherTestClass] as unknown;

                Assert.throws(() => typeFunctionUnwrap(invalidFunction as TypeFunctionType), {
                    message: /TypeFunction array literal must have exactly one element/u,
                });
            });

            Test.case('throws error for nested empty array', function() {
                const invalidFunction = () => [[]] as unknown;

                Assert.throws(() => typeFunctionUnwrap(invalidFunction as TypeFunctionType), {
                    message: /TypeFunction array literal must have exactly one element/u,
                });
            });

            Test.case('throws error for nested array with multiple elements', function() {
                const invalidFunction = () => [[TestClass, AnotherTestClass]] as unknown;

                Assert.throws(() => typeFunctionUnwrap(invalidFunction as TypeFunctionType), {
                    message: /TypeFunction array literal must have exactly one element/u,
                });
            });
        });

        Test.group('Complex nesting scenarios', function() {
            Test.case('handles alternating nesting levels', function() {
                const complexFunction: TypeFunctionType<TestClass> = () => [[[[TestClass]]]];
                const result = typeFunctionUnwrap(complexFunction);

                Assert.same(result, TestClass);
            });

            Test.case('works with very deep nesting', function() {
                // TestEnum wrapped in ten levels of array.
                let deeplyNested: NestedEnumLikeType = TestEnum;
                for(let depth = 0; depth < 10; depth++) {
                    deeplyNested = [deeplyNested];
                }
                const deeplyNestedFunction: TypeFunctionType = () => deeplyNested;
                const result = typeFunctionUnwrap(deeplyNestedFunction);

                Assert.same(result, TestEnum);
            });
        });

        Test.group('Return type verification', function() {
            Test.case('returns Constructor type for constructor input', function() {
                const constructorFunction: TypeFunctionType<TestClass> = () => TestClass;
                const result = typeFunctionUnwrap(constructorFunction);

                // Verify it can be used as a constructor
                const instance = new (result as ConstructorType<TestClass>)('test');
                Assert.instanceOf(instance, TestClass);
                Assert.equal(instance.value, 'test');
            });

            Test.case('returns EnumLike type for enum input', function() {
                const enumFunction: TypeFunctionType = () => TestEnum;
                const result = typeFunctionUnwrap(enumFunction) as EnumLikeType;

                // Verify it has enum properties
                Assert.equal(result.VALUE1, 'value1');
                Assert.equal(result.VALUE2, 'value2');
                Assert.equal(result.VALUE3, 'value3');
            });

            Test.case('returns EnumLike type for enum-like object input', function() {
                const enumLikeFunction: TypeFunctionType = () => TestEnumLike;
                const result = typeFunctionUnwrap(enumLikeFunction) as EnumLikeType;

                // Verify it has enum-like properties
                Assert.equal(result.OPTION_A, 'optionA');
                Assert.equal(result.OPTION_B, 'optionB');
                Assert.equal(result.OPTION_C, 'optionC');
            });
        });
    });

    Test.group('Real-world usage scenarios', function() {
        Test.case('works in decorator-like pattern', function() {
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
            Assert.same(metadata.get('testClass'), TestClass);
            Assert.same(metadata.get('anotherClass'), AnotherTestClass);
            Assert.same(metadata.get('testEnum'), TestEnum);
        });

        Test.case('works with lazy evaluation pattern', function() {
            // Simulate lazy evaluation where type is resolved only when needed
            let constructorCallCount = 0;
            let enumCallCount = 0;

            const lazyConstructorFunction: TypeFunctionType<TestClass> = function() {
                constructorCallCount++;
                return TestClass;
            };

            const lazyEnumFunction: TypeFunctionType = function() {
                enumCallCount++;
                return TestEnum;
            };

            // Functions are created but not called yet
            Assert.equal(constructorCallCount, 0);
            Assert.equal(enumCallCount, 0);

            // Only when unwrapped are they evaluated
            const constructorResult = typeFunctionUnwrap(lazyConstructorFunction);
            const enumResult = typeFunctionUnwrap(lazyEnumFunction);

            Assert.equal(constructorCallCount, 1);
            Assert.equal(enumCallCount, 1);
            Assert.same(constructorResult, TestClass);
            Assert.same(enumResult, TestEnum);
        });

        Test.case('works with conditional type resolution', function() {
            // Test conditional constructor resolution
            const constructorFunction: ConstructorTypeFunctionType<TestClass> = () => TestClass;
            const constructorResult = typeFunctionUnwrap(constructorFunction);
            Assert.same(constructorResult, TestClass);

            // Test conditional enum resolution
            const enumFunction: EnumTypeFunctionType = () => TestEnum;
            const enumResult = typeFunctionUnwrap(enumFunction);
            Assert.same(enumResult, TestEnum);

            // Test different constructors based on conditions
            function getConstructorType(useFirst: boolean): ConstructorTypeFunctionType<TestClass | AnotherTestClass> {
                return useFirst ? () => TestClass : () => AnotherTestClass;
            }

            const firstConstructor = typeFunctionUnwrap(getConstructorType(true));
            const secondConstructor = typeFunctionUnwrap(getConstructorType(false));

            Assert.same(firstConstructor, TestClass);
            Assert.same(secondConstructor, AnotherTestClass);
        });
    });
});
