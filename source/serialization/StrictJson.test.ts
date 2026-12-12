// Holds strict JSON to its rules: the parser refuses what JSON.parse lets slip and keeps what it forgets, the string
// writer escapes what JSON forbids raw and nothing more, and the compactor takes out only the space between tokens.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Json } from '@nexus/source/serialization/Json';
import type { JsonNodeType } from '@nexus/source/serialization/StrictJson';
import { StrictJson } from '@nexus/source/serialization/StrictJson';
import { Test } from '@nexus/source/testing/Test';

// The node parsed from text, failing the test when the text is refused.
function parsed(text: string): JsonNodeType {
    const node = StrictJson.decode(text);
    if(node === undefined) {
        throw new Error(`${text} was refused`);
    }
    return node;
}

Test.group('StrictJson.decode', function() {
    Test.case('each kind of value, with its span in the text', function() {
        Assert.equal(parsed(' null '), { kind: 'Null', start: 1, end: 5 });
        Assert.equal(parsed('true'), { kind: 'Boolean', value: true, start: 0, end: 4 });
        Assert.equal(parsed('false'), { kind: 'Boolean', value: false, start: 0, end: 5 });
        Assert.equal(parsed('"a\\n\\u00e9"'), { kind: 'String', value: 'a\né', start: 0, end: 11 });
        const array = parsed('[1, [] ]');
        Assert.equal(array.kind, 'Array');
        Assert.equal(array.start, 0);
        Assert.equal(array.end, 8);
    });

    Test.case('a number keeps its literal, so 3 and 3.0 stay apart', function() {
        const three = parsed('3');
        const threePointZero = parsed('3.0');
        if(three.kind !== 'Number' || threePointZero.kind !== 'Number') {
            throw new Error('a number parsed as another kind');
        }
        Assert.equal(three.literal, '3');
        Assert.equal(threePointZero.literal, '3.0');
        Assert.equal(StrictJson.numberValue(three), StrictJson.numberValue(threePointZero));
        Assert.equal(StrictJson.isIntegerLiteral(three), true);
        Assert.equal(StrictJson.isIntegerLiteral(threePointZero), false);
        const huge = parsed('1e400');
        if(huge.kind !== 'Number') {
            throw new Error('a number parsed as another kind');
        }
        Assert.equal(StrictJson.isFiniteNumber(three), true);
        Assert.equal(StrictJson.isFiniteNumber(huge), false);
        Assert.equal(StrictJson.isIntegerLiteral(huge), false);
    });

    Test.case("an object's members come in the order the text holds them", function() {
        const object = parsed('{"b":1,"a":"x"}');
        if(object.kind !== 'Object') {
            throw new Error('an object parsed as another kind');
        }
        Assert.equal(
            object.members.map((member) => member.key),
            ['b', 'a'],
        );
        Assert.equal(StrictJson.memberOf(object, 'a'), { kind: 'String', value: 'x', start: 11, end: 14 });
        Assert.missing(StrictJson.memberOf(object, 'c'));
    });

    Test.case('a key given twice is refused, at any depth', function() {
        Assert.missing(StrictJson.decode('{"a":1,"a":2}'));
        Assert.missing(StrictJson.decode('[{"x":{"a":1,"a":1}}]'));
        // The same key in two different objects is two keys.
        Assert.notEqual(StrictJson.decode('[{"a":1},{"a":2}]'), undefined);
    });

    Test.case('a lone surrogate is refused, raw or escaped, and a pair is kept', function() {
        Assert.missing(StrictJson.decode('"\uD800"'));
        Assert.missing(StrictJson.decode('"\uDC00\uD800"'));
        Assert.missing(StrictJson.decode('"\\uD800"'));
        Assert.missing(StrictJson.decode('"\\uDC00"'));
        Assert.missing(StrictJson.decode('"\\uD800\\u0041"'));
        Assert.equal(parsed('"\\uD83D\\uDE00"'), { kind: 'String', value: '😀', start: 0, end: 14 });
        Assert.equal(parsed('"😀"'), { kind: 'String', value: '😀', start: 0, end: 4 });
    });

    Test.case("text that isn't exactly one JSON value is refused", function() {
        for(const text of [
            '',
            '   ',
            '{"a":1} {"b":2}',
            '{"a":1,}',
            '[1,]',
            '{a:1}',
            '"a\nb"',
            '"\\x"',
            '01',
            '1.',
            '.5',
            '+1',
            '-',
            '1e',
            'nul',
            'True',
            '\uFEFF{}',
        ]) {
            Assert.missing(StrictJson.decode(text), `${Json.encode(text)} was read`);
        }
    });

    Test.case('nesting deeper than any stack is read without recursion', function() {
        const depth = 200000;
        const node = parsed('['.repeat(depth) + ']'.repeat(depth));
        Assert.equal(node.kind, 'Array');
        Assert.equal(node.end, depth * 2);
    });
});

Test.group('StrictJson.decodeBytes', function() {
    Test.case('any one value is read with the text it was decoded from', function() {
        const read = StrictJson.decodeBytes(utf8ToBytes('[1, "é"]'));
        Assert.equal(read?.text, '[1, "é"]');
        Assert.equal(read?.node.kind, 'Array');
        Assert.equal(StrictJson.decodeBytes(utf8ToBytes('3.0'))?.text, '3.0');
    });

    Test.case("bytes that aren't UTF-8, or text that isn't strict JSON, are refused", function() {
        Assert.missing(StrictJson.decodeBytes(new Uint8Array([0x22, 0xc3, 0x22])));
        Assert.missing(StrictJson.decodeBytes(utf8ToBytes('{"a":1,"a":1}')));
    });
});

Test.group('StrictJson.decodeObjectBytes', function() {
    Test.case('an object is read with the text it was decoded from', function() {
        const read = StrictJson.decodeObjectBytes(utf8ToBytes(' {"é":1} '));
        Assert.equal(read?.text, ' {"é":1} ');
        Assert.equal(
            read?.object.members.map((member) => member.key),
            ['é'],
        );
    });

    Test.case("bytes that aren't UTF-8 are refused", function() {
        Assert.missing(
            StrictJson.decodeObjectBytes(new Uint8Array([...utf8ToBytes('{"a":"'), 0xff, ...utf8ToBytes('"}')])),
        );
    });

    Test.case('a byte order mark is kept as a character, so the text is refused', function() {
        Assert.missing(StrictJson.decodeObjectBytes(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8ToBytes('{}')])));
    });

    Test.case('a value that is not an object is refused', function() {
        Assert.missing(StrictJson.decodeObjectBytes(utf8ToBytes('[]')));
        Assert.missing(StrictJson.decodeObjectBytes(utf8ToBytes('1')));
    });
});

// A JSON string any parser reads back as the same text, on one line: quotes, backslashes and every control character
// escaped, characters past ASCII written as themselves.
Test.case('StrictJson.encodeString', function() {
    const text = 'a "quoted" \\ line\nand\r\ttab \u0000\u001f é 😀';
    const written = StrictJson.encodeString(text);
    Assert.equal(written, '"a \\"quoted\\" \\\\ line\\nand\\r\\ttab \\u0000\\u001f é 😀"');
    // The platform's own parser, which shares nothing with the writer, reads it back as the same text.
    Assert.equal(Json.decode(written, 'the written string'), { outcome: 'Decoded', value: text });
    Assert.true(
        ![...written].some(function(character) {
            return (character.codePointAt(0) ?? 0) <= 0x1f;
        }),
        `a control character is written as itself in ${written}`,
    );
    // A lone surrogate, which no UTF-8 holds, is replaced, so the strict parser reads the written text.
    Assert.equal(StrictJson.encodeString('a\uD800b'), '"a\uFFFDb"');
    Assert.notEqual(StrictJson.decode(StrictJson.encodeString('a\uD800b')), undefined);
});

// Compacting takes out the whitespace between tokens and only there, and refuses text that isn't exactly one value.
Test.case('StrictJson.compact', function() {
    Assert.equal(StrictJson.compact(' { "a" : [ 1 , 2 ] ,\n "b" : " x \\" y " } '), '{"a":[1,2],"b":" x \\" y "}');
    Assert.missing(StrictJson.compact('{"a":1} {"b":2}'));
    Assert.missing(StrictJson.compact(''));
    Assert.equal(StrictJson.compact('null'), 'null');
    Assert.missing(StrictJson.compact('{"a":1,"a":2}'));
});
