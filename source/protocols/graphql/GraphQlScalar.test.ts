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

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { GraphQlScalarConfigurationInterface } from '@nexus/source/protocols/graphql/GraphQlScalar';
import type {
    GraphQlFloatValueNodeInterface,
    GraphQlIntegerValueNodeInterface,
    GraphQlStringValueNodeInterface,
    GraphQlValueNodeType,
} from '@nexus/source/protocols/graphql/GraphQlValueNode';
import { GraphQlValueNodeKind } from '@nexus/source/protocols/graphql/GraphQlValueNode';
import { Test } from '@nexus/source/testing/Test';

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

Test.group('GraphQlScalar', function() {
    Test.group('GraphQlValueNodeKind', function() {
        // These strings are the parser's own spellings. A rename here silently stops
        // every scalar's coercion from matching the nodes it is handed.
        Test.case('carries the wire spellings the parser stamps onto nodes', function() {
            Assert.equal(GraphQlValueNodeKind.String, 'StringValue');
            Assert.equal(GraphQlValueNodeKind.Integer, 'IntValue');
            Assert.equal(GraphQlValueNodeKind.Float, 'FloatValue');
            Assert.equal(GraphQlValueNodeKind.Boolean, 'BooleanValue');
            Assert.equal(GraphQlValueNodeKind.Enum, 'EnumValue');
            Assert.equal(GraphQlValueNodeKind.Null, 'NullValue');
            Assert.equal(GraphQlValueNodeKind.List, 'ListValue');
            Assert.equal(GraphQlValueNodeKind.Object, 'ObjectValue');
            Assert.equal(GraphQlValueNodeKind.ObjectField, 'ObjectField');
        });

        Test.case('covers every constant literal the parser can hand a scalar', function() {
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
            Assert.count(everyConstantNode, 8);
        });

        Test.case('carries a nested literal inside a list node', function() {
            const listNode: GraphQlValueNodeType = {
                kind: GraphQlValueNodeKind.List,
                values: [{ kind: GraphQlValueNodeKind.String, value: '12.50' }],
            };
            Assert.equal(listNode.kind === GraphQlValueNodeKind.List && listNode.values[0]?.kind, 'StringValue');
        });

        Test.case('carries a named field inside an object node', function() {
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
            Assert.equal(objectNode.kind === GraphQlValueNodeKind.Object && objectNode.fields[0]?.name.value, 'amount');
        });

        Test.case('accepts a node carrying a source location', function() {
            // The parser attaches `loc` to every node it produces. A node shape that
            // rejected it would not be assignable from the real one.
            const locatedNode: GraphQlStringValueNodeInterface = {
                kind: GraphQlValueNodeKind.String,
                value: '12.50',
                loc: { start: 0, end: 7 },
            };
            Assert.equal(locatedNode.value, '12.50');
        });
    });

    Test.group('GraphQlScalarConfigurationInterface', function() {
        Test.case('declares its name and description', function() {
            Assert.equal(bigIntegerScalarConfiguration.name, 'BigInteger');
            Assert.equal(
                bigIntegerScalarConfiguration.description,
                'An integer of arbitrary size, carried across the wire as a string.',
            );
        });

        Test.case('coerces an output value to its external representation', function() {
            Assert.equal(bigIntegerScalarConfiguration.coerceOutputValue?.(90071992547409919n), '90071992547409919');
        });

        Test.case('rejects an output value the scalar does not represent', function() {
            Assert.throws(
                function() {
                    bigIntegerScalarConfiguration.coerceOutputValue?.('90071992547409919');
                },
                { message: /BigInteger can only serialize bigint values/u },
            );
        });

        Test.case('coerces an input value to its internal representation', function() {
            Assert.equal(bigIntegerScalarConfiguration.coerceInputValue?.('90071992547409919'), 90071992547409919n);
        });

        Test.case('rejects an input value the scalar cannot parse', function() {
            Assert.throws(
                function() {
                    bigIntegerScalarConfiguration.coerceInputValue?.(1);
                },
                { message: /BigInteger can only parse string values/u },
            );
        });

        Test.case('coerces a string literal node to its internal representation', function() {
            const stringNode: GraphQlStringValueNodeInterface = {
                kind: GraphQlValueNodeKind.String,
                value: '90071992547409919',
            };
            Assert.equal(bigIntegerScalarConfiguration.coerceInputLiteral?.(stringNode), 90071992547409919n);
        });

        Test.case('rejects a literal node of a kind the scalar does not accept', function() {
            const integerNode: GraphQlIntegerValueNodeInterface = {
                kind: GraphQlValueNodeKind.Integer,
                value: '1',
            };
            const floatNode: GraphQlFloatValueNodeInterface = {
                kind: GraphQlValueNodeKind.Float,
                value: '1.5',
            };
            Assert.throws(
                function() {
                    bigIntegerScalarConfiguration.coerceInputLiteral?.(integerNode);
                },
                { message: /BigInteger can only parse string values/u },
            );
            Assert.throws(
                function() {
                    bigIntegerScalarConfiguration.coerceInputLiteral?.(floatNode);
                },
                { message: /BigInteger can only parse string values/u },
            );
        });

        Test.case('allows a scalar that declares only the coercions it needs', function() {
            const minimalScalarConfiguration: GraphQlScalarConfigurationInterface<string> = {
                name: 'Minimal',
            };
            Assert.missing(minimalScalarConfiguration.coerceInputLiteral);
        });
    });
});
