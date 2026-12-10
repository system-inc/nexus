// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    CommaSeparatedJsonValueTransformer,
    JsonObjectValueTransformer,
    type JsonValueTransformerInterface,
} from '@nexus/source/serialization/JsonValueTransformer';
import { Test } from '@nexus/source/testing/Test';

Test.group('CommaSeparatedJsonValueTransformer', function() {
    Test.case('reads comma-separated text as its segments, dropping empty ones', function() {
        Assert.equal(CommaSeparatedJsonValueTransformer.fromJson('red,,green,'), {
            outcome: 'Success',
            value: ['red', 'green'],
        });
        Assert.equal(CommaSeparatedJsonValueTransformer.fromJson(''), { outcome: 'Success', value: [] });
    });

    Test.case('reads an array as the text of each item', function() {
        Assert.equal(CommaSeparatedJsonValueTransformer.fromJson(['a', 2, true]), {
            outcome: 'Success',
            value: ['a', '2', 'true'],
        });
    });

    Test.case('refuses a value that is neither text nor an array, saying so', function() {
        for(const jsonValue of [3, null, { tags: 'a' }]) {
            Assert.failed(CommaSeparatedJsonValueTransformer.fromJson(jsonValue), {
                message: 'a comma-separated list must be text or an array',
            });
        }
    });

    Test.case('writes the list as one comma-separated text, and an absent one as null', function() {
        Assert.equal(CommaSeparatedJsonValueTransformer.toJson(['red', 'green']), 'red,green');
        Assert.equal(CommaSeparatedJsonValueTransformer.toJson(undefined), null);
        Assert.equal(CommaSeparatedJsonValueTransformer.toJson(null), null);
    });

    Test.case('throws a field holding something other than a list as a bug', function() {
        Assert.throws(
            function() {
                CommaSeparatedJsonValueTransformer.toJson('red,green');
            },
            { name: 'BugError', message: 'a comma-separated list field holds string, not a list' },
        );
    });
});

Test.group('JsonObjectValueTransformer', function() {
    Test.case('reads JSON text holding an object, and an object given as itself', function() {
        Assert.equal(JsonObjectValueTransformer.fromJson('{"key":"value"}'), {
            outcome: 'Success',
            value: { key: 'value' },
        });
        Assert.equal(JsonObjectValueTransformer.fromJson({ key: 1 }), { outcome: 'Success', value: { key: 1 } });
    });

    Test.case('reads a missing value as null', function() {
        Assert.equal(JsonObjectValueTransformer.fromJson(null), { outcome: 'Success', value: null });
        Assert.equal(JsonObjectValueTransformer.fromJson(undefined), { outcome: 'Success', value: null });
    });

    Test.case("refuses text that isn't JSON, naming the input", function() {
        Assert.failed(JsonObjectValueTransformer.fromJson('{not json'), {
            message: /^a JSON-encoded object: not valid JSON/,
        });
    });

    Test.case("refuses JSON that isn't an object, and a value that is neither text nor an object", function() {
        for(const jsonValue of ['[1,2]', '5', '"text"']) {
            Assert.failed(JsonObjectValueTransformer.fromJson(jsonValue), {
                message: 'a JSON-encoded object: valid JSON, but not an object',
            });
        }
        Assert.failed(JsonObjectValueTransformer.fromJson(5), {
            message: 'a JSON-encoded object must be text or an object',
        });
    });

    Test.case('writes the object as JSON text, and null or an absent one as null', function() {
        Assert.equal(JsonObjectValueTransformer.toJson({ key: 'value' }), '{"key":"value"}');
        Assert.equal(JsonObjectValueTransformer.toJson(null), null);
        Assert.equal(JsonObjectValueTransformer.toJson(undefined), null);
    });

    Test.case('throws a field holding something other than an object as a bug', function() {
        Assert.throws(
            function() {
                JsonObjectValueTransformer.toJson([1, 2]);
            },
            { name: 'BugError', message: 'a JSON-encoded object field holds a list, not an object' },
        );
    });

    Test.case('round-trips an object through its JSON form', function() {
        const written = JsonObjectValueTransformer.toJson({ nested: { list: [1, 2] } });
        Assert.equal(JsonObjectValueTransformer.fromJson(written), {
            outcome: 'Success',
            value: { nested: { list: [1, 2] } },
        });
    });
});

Test.group('JsonValueTransformerInterface', function() {
    Test.case("is taken where a serializer holds every field's transformer as one type", function() {
        const transformers: JsonValueTransformerInterface<unknown>[] = [
            CommaSeparatedJsonValueTransformer,
            JsonObjectValueTransformer,
        ];
        Assert.equal(
            transformers.map((transformer) => transformer.fromJson('a').outcome),
            ['Success', 'Failure'],
        );
    });
});
