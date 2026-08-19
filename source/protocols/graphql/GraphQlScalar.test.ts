/*
 * The proof that a scalar declared here is the same shape the reference
 * implementation constructs.
 *
 * This library takes no packages, so the test cannot import `graphql` to check
 * the claim directly. It checks the two halves that would break if the shapes
 * drifted apart. The kind strings are asserted against their wire spellings,
 * because those are what the parser stamps onto a node and what a coercion
 * callback compares against. The configuration is asserted to behave as a
 * scalar, using literal nodes built by hand in the shape the parser produces.
 *
 * The remaining half, that the configuration type is assignable to the real
 * constructor's parameter with no cast, is a compile-time claim rather than a
 * runtime one. It is checked where `graphql` is allowed to be imported, in
 * `base/source/common/graphql`.
 */

// Dependencies - Types
import type { GraphQlScalarConfigurationInterface } from '@nexus/source/protocols/graphql/GraphQlScalar';
import type {
    GraphQlFloatValueNodeInterface,
    GraphQlIntegerValueNodeInterface,
    GraphQlStringValueNodeInterface,
    GraphQlValueNodeType,
} from '@nexus/source/protocols/graphql/GraphQlValueNode';

// Dependencies - Local Components
import { GraphQlValueNodeKind } from '@nexus/source/protocols/graphql/GraphQlValueNode';

// A scalar declared entirely inside this library, with no package available to construct it.
const bigIntegerScalarConfiguration: GraphQlScalarConfigurationInterface<bigint, string> = {
    name: 'BigInteger',
    description: 'An integer of arbitrary size, carried across the wire as a string.',
    coerceOutputValue(outputValue) {
        if(typeof outputValue !== 'bigint') {
            throw new Error('BigInteger can only serialize bigint values');
        }
        return outputValue.toString();
    },
    coerceInputValue(inputValue) {
        if(typeof inputValue !== 'string') {
            throw new Error('BigInteger can only parse string values');
        }
        return BigInt(inputValue);
    },
    coerceInputLiteral(valueNode) {
        if(valueNode.kind !== GraphQlValueNodeKind.String) {
            throw new Error('BigInteger can only parse string values');
        }
        return BigInt(valueNode.value);
    },
};

describe('GraphQlScalar', function () {
    describe('GraphQlValueNodeKind', function () {
        // These strings are the parser's own spellings. A rename here silently stops
        // every scalar's coercion from matching the nodes it is handed.
        it('should carry the wire spellings the parser stamps onto nodes', function () {
            expect(GraphQlValueNodeKind.String).toBe('StringValue');
            expect(GraphQlValueNodeKind.Integer).toBe('IntValue');
            expect(GraphQlValueNodeKind.Float).toBe('FloatValue');
            expect(GraphQlValueNodeKind.Boolean).toBe('BooleanValue');
            expect(GraphQlValueNodeKind.Enum).toBe('EnumValue');
            expect(GraphQlValueNodeKind.Null).toBe('NullValue');
            expect(GraphQlValueNodeKind.List).toBe('ListValue');
            expect(GraphQlValueNodeKind.Object).toBe('ObjectValue');
            expect(GraphQlValueNodeKind.ObjectField).toBe('ObjectField');
        });

        it('should cover every constant literal the parser can hand a scalar', function () {
            const everyConstantNode: GraphQlValueNodeType[] = [
                { kind: GraphQlValueNodeKind.String, value: 'text' },
                { kind: GraphQlValueNodeKind.Integer, value: '1' },
                { kind: GraphQlValueNodeKind.Float, value: '1.5' },
                { kind: GraphQlValueNodeKind.Boolean, value: true },
                { kind: GraphQlValueNodeKind.Enum, value: 'Ascending' },
                { kind: GraphQlValueNodeKind.Null },
                { kind: GraphQlValueNodeKind.List, values: [] },
                { kind: GraphQlValueNodeKind.Object, fields: [] },
            ];
            expect(everyConstantNode).toHaveLength(8);
        });

        it('should carry a nested literal inside a list node', function () {
            const listNode: GraphQlValueNodeType = {
                kind: GraphQlValueNodeKind.List,
                values: [{ kind: GraphQlValueNodeKind.String, value: '12.50' }],
            };
            expect(listNode.kind === GraphQlValueNodeKind.List && listNode.values[0]?.kind).toBe('StringValue');
        });

        it('should carry a named field inside an object node', function () {
            const objectNode: GraphQlValueNodeType = {
                kind: GraphQlValueNodeKind.Object,
                fields: [
                    {
                        kind: GraphQlValueNodeKind.ObjectField,
                        name: { kind: 'Name', value: 'amount' },
                        value: { kind: GraphQlValueNodeKind.String, value: '12.50' },
                    },
                ],
            };
            expect(objectNode.kind === GraphQlValueNodeKind.Object && objectNode.fields[0]?.name.value).toBe('amount');
        });

        it('should accept a node carrying a source location', function () {
            // The parser attaches `loc` to every node it produces. A node shape that
            // rejected it would not be assignable from the real one.
            const locatedNode: GraphQlStringValueNodeInterface = {
                kind: GraphQlValueNodeKind.String,
                value: '12.50',
                loc: { start: 0, end: 7 },
            };
            expect(locatedNode.value).toBe('12.50');
        });
    });

    describe('GraphQlScalarConfigurationInterface', function () {
        it('should declare its name and description', function () {
            expect(bigIntegerScalarConfiguration.name).toBe('BigInteger');
            expect(bigIntegerScalarConfiguration.description).toBe(
                'An integer of arbitrary size, carried across the wire as a string.',
            );
        });

        it('should coerce an output value to its external representation', function () {
            expect(bigIntegerScalarConfiguration.coerceOutputValue?.(90071992547409919n)).toBe('90071992547409919');
        });

        it('should reject an output value the scalar does not represent', function () {
            expect(function () {
                bigIntegerScalarConfiguration.coerceOutputValue?.('90071992547409919');
            }).toThrow('BigInteger can only serialize bigint values');
        });

        it('should coerce an input value to its internal representation', function () {
            expect(bigIntegerScalarConfiguration.coerceInputValue?.('90071992547409919')).toBe(90071992547409919n);
        });

        it('should reject an input value the scalar cannot parse', function () {
            expect(function () {
                bigIntegerScalarConfiguration.coerceInputValue?.(1);
            }).toThrow('BigInteger can only parse string values');
        });

        it('should coerce a string literal node to its internal representation', function () {
            const stringNode: GraphQlStringValueNodeInterface = {
                kind: GraphQlValueNodeKind.String,
                value: '90071992547409919',
            };
            expect(bigIntegerScalarConfiguration.coerceInputLiteral?.(stringNode)).toBe(90071992547409919n);
        });

        it('should reject a literal node of a kind the scalar does not accept', function () {
            const integerNode: GraphQlIntegerValueNodeInterface = {
                kind: GraphQlValueNodeKind.Integer,
                value: '1',
            };
            const floatNode: GraphQlFloatValueNodeInterface = {
                kind: GraphQlValueNodeKind.Float,
                value: '1.5',
            };
            expect(function () {
                bigIntegerScalarConfiguration.coerceInputLiteral?.(integerNode);
            }).toThrow('BigInteger can only parse string values');
            expect(function () {
                bigIntegerScalarConfiguration.coerceInputLiteral?.(floatNode);
            }).toThrow('BigInteger can only parse string values');
        });

        it('should allow a scalar that declares only the coercions it needs', function () {
            const minimalScalarConfiguration: GraphQlScalarConfigurationInterface<string> = {
                name: 'Minimal',
            };
            expect(minimalScalarConfiguration.coerceInputLiteral).toBeUndefined();
        });
    });
});
