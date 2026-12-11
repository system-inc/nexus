// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { decodeJson } from '@nexus/source/serialization/Json';
import { Test } from '@nexus/source/testing/Test';
import { ArraySchema } from '@nexus/source/validation/ArraySchema';
import type { SchemaOutputType } from '@nexus/source/validation/BaseSchema';
import { unwrappedSchema } from '@nexus/source/validation/BaseSchema';
import { Schema } from '@nexus/source/validation/Schema';

/*
 * The type-level assertions here are checked by the compiler rather than by the test runner:
 * `IsExactlyType` resolves to `false` unless the two types are identical, and `false` is not
 * assignable to the `true` annotation. Exact equality matters because a schema whose output
 * degraded to `any`, or kept a required key where an optional one belongs, would pass a looser check.
 */
type IsExactlyType<TLeft, TRight> =
    (<T>() => T extends TLeft ? 1 : 2) extends <T>() => T extends TRight ? 1 : 2 ? true : false;

const redditApiErrorResponseSchema = Schema.object({
    error: Schema.union(Schema.number(), Schema.string()),
    message: Schema.string(),
    errors: Schema.array(Schema.object({ field: Schema.string(), code: Schema.string() }).partial()),
}).partial();
type RedditApiErrorResponseType = SchemaOutputType<typeof redditApiErrorResponseSchema>;

const ledgerRowSchema = Schema.object({
    id: Schema.string(),
    amountCents: Schema.number(),
    categoryName: Schema.string().nullable(),
    note: Schema.string().optional(),
    status: Schema.literal('Posted', 'Pending'),
    tags: Schema.array(Schema.string()),
    totals: Schema.record(Schema.number()),
    metadata: Schema.unknown(),
});
type LedgerRowType = SchemaOutputType<typeof ledgerRowSchema>;

const validLedgerRow = {
    id: 'r1',
    amountCents: -1200,
    categoryName: null,
    status: 'Posted',
    tags: [],
    totals: { january: 3 },
    metadata: { anything: true },
};

Test.group('the type a schema derives', function() {
    Test.case('makes an optional field an optional key and a nullable one admit null', function() {
        const isLedgerRowType: IsExactlyType<
            LedgerRowType,
            {
                id: string;
                amountCents: number;
                categoryName: string | null;
                note?: string | undefined;
                status: 'Posted' | 'Pending';
                tags: string[];
                totals: Record<string, number>;
                metadata?: unknown;
            }
        > = true;
        Assert.equal(isLedgerRowType, true);
    });

    Test.case('makes every key optional under partial, unions included', function() {
        const isRedditType: IsExactlyType<
            RedditApiErrorResponseType,
            {
                error?: number | string | undefined;
                message?: string | undefined;
                errors?: { field?: string | undefined; code?: string | undefined }[] | undefined;
            }
        > = true;
        Assert.equal(isRedditType, true);
    });

    Test.case('keeps a nullable item in an array', function() {
        const nullableNamesSchema = Schema.array(Schema.string().nullable());
        const isNullableItems: IsExactlyType<SchemaOutputType<typeof nullableNamesSchema>, (string | null)[]> = true;
        Assert.equal(isNullableItems, true);
        Assert.equal(nullableNamesSchema.check(['a', null]), true);
    });
});

Test.group('check', function() {
    Test.case('accepts a value of the type and narrows to it', function() {
        const value: unknown = validLedgerRow;
        Assert.equal(ledgerRowSchema.check(value), true);
        if(ledgerRowSchema.check(value)) {
            const isNarrowed: IsExactlyType<typeof value, LedgerRowType> = true;
            Assert.equal(isNarrowed, true);
        }
    });

    Test.case('reads present values as present: an empty string and an empty array are values', function() {
        Assert.equal(ledgerRowSchema.check({ ...validLedgerRow, id: '', tags: [] }), true);
    });

    Test.case('rejects a missing required key, admits a missing optional one', function() {
        const { id, ...withoutId } = validLedgerRow;
        Assert.equal(ledgerRowSchema.check(withoutId), false);
        Assert.equal(ledgerRowSchema.check({ ...validLedgerRow, note: 'kept' }), true);
        Assert.equal(ledgerRowSchema.check({ ...validLedgerRow, note: 7 }), false);
    });

    Test.case('admits null only where the schema is nullable', function() {
        Assert.equal(ledgerRowSchema.check({ ...validLedgerRow, categoryName: 'Food' }), true);
        Assert.equal(ledgerRowSchema.check({ ...validLedgerRow, note: null }), false);
    });

    Test.case('rejects a literal outside its values and a record value of the wrong type', function() {
        Assert.equal(ledgerRowSchema.check({ ...validLedgerRow, status: 'Void' }), false);
        Assert.equal(ledgerRowSchema.check({ ...validLedgerRow, totals: { january: '3' } }), false);
    });

    Test.case('accepts either arm of a union and nothing else', function() {
        Assert.equal(redditApiErrorResponseSchema.check({ error: 401 }), true);
        Assert.equal(redditApiErrorResponseSchema.check({ error: 'invalid_grant' }), true);
        Assert.equal(redditApiErrorResponseSchema.check({ error: true }), false);
        Assert.equal(redditApiErrorResponseSchema.check({}), true);
        Assert.equal(redditApiErrorResponseSchema.check({ errors: [{ field: 'name' }, {}] }), true);
        Assert.equal(redditApiErrorResponseSchema.check({ errors: [{ field: 1 }] }), false);
    });

    Test.case('allows keys the shape does not list, and reads own properties only', function() {
        Assert.equal(ledgerRowSchema.check({ ...validLedgerRow, extra: 'ignored' }), true);
        const inherited: unknown = Object.create({ id: 'from prototype' });
        Assert.equal(Schema.object({ id: Schema.string() }).check(inherited), false);
    });

    Test.case('runs synchronous validators', function() {
        const shortName = Schema.string().maximumLength(3);
        Assert.equal(shortName.check('abc'), true);
        Assert.equal(shortName.check('abcd'), false);
    });

    Test.case('skips async validators, which cannot be waited on', function() {
        const takenName = Schema.string().uniqueness(async function() {
            return 'Taken';
        });
        Assert.equal(takenName.check('anyone'), true);
    });

    Test.case('checks a Date as a Date instance, not a string', function() {
        Assert.equal(Schema.date().check(new Date('2026-10-12')), true);
        Assert.equal(Schema.date().check('2026-10-12'), false);
    });

    Test.case("runs an object's own validators after its fields", function() {
        const distinctPair = Schema.object({ left: Schema.string(), right: Schema.string() }).satisfies(function(pair) {
            return pair.left !== pair.right;
        });
        Assert.equal(distinctPair.check({ left: 'a', right: 'b' }), true);
        Assert.equal(distinctPair.check({ left: 'a', right: 'a' }), false);
        Assert.equal(distinctPair.check({ left: 'a' }), false);
    });

    Test.case('matches a literal by ===, so NaN matches nothing and 0 matches -0', function() {
        Assert.equal(Schema.literal(Number.NaN).check(Number.NaN), false);
        Assert.equal(Schema.literal(0).check(-0), true);
        Assert.equal(Schema.literal('Posted', null).check(null), true);
        Assert.equal(Schema.literal('Posted', null).check(undefined), false);
    });
});

Test.group('check is a guard', function() {
    Test.case('goes anywhere a guard does, bound to its schema', function() {
        const values: unknown[] = ['a', 1, 'b', null];
        const strings = values.filter(Schema.string().check);
        const isStrings: IsExactlyType<typeof strings, string[]> = true;
        Assert.equal(isStrings, true);
        Assert.equal(strings, ['a', 'b']);
    });

    Test.case('keeps a modifier in the type it narrows to', function() {
        const values: unknown[] = ['a', 1, null];
        const nullableStrings = values.filter(Schema.string().nullable().check);
        const isNullableStrings: IsExactlyType<typeof nullableStrings, (string | null)[]> = true;
        Assert.equal(isNullableStrings, true);
        Assert.equal(nullableStrings, ['a', null]);
    });

    Test.case('wraps a guard no schema can express', function() {
        const isBlob = function(value: unknown): value is Uint8Array {
            return value instanceof Uint8Array;
        };
        const rowSchema = Schema.object({ id: Schema.string(), thumbnail: Schema.custom(isBlob, 'blob').nullable() });
        Assert.equal(rowSchema.check({ id: 'a', thumbnail: new Uint8Array(2) }), true);
        Assert.equal(rowSchema.check({ id: 'a', thumbnail: null }), true);
        Assert.equal(rowSchema.check({ id: 'a', thumbnail: 'not bytes' }), false);
    });
});

Test.group('modifiers go last, and wrap', function() {
    Test.case('ends the chain: a subclass method cannot follow optional', function() {
        // optional() wraps the string schema, so its own validators are behind the wrapper, in type and at runtime
        const optionalName = Schema.string().optional();
        const hasEmailAddress: 'emailAddress' extends keyof typeof optionalName ? true : false = false;
        Assert.equal(hasEmailAddress, false);
        Assert.equal('emailAddress' in optionalName, false);
    });

    Test.case('lets a form see through the wrapper', function() {
        const attachments = Schema.array(Schema.file().maximumSizeInBytes(10)).optional();
        Assert.equal(attachments.isOptional, true);
        Assert.instanceOf(unwrappedSchema(attachments), ArraySchema);
        Assert.instanceOf(unwrappedSchema(attachments.nullable().optional()), ArraySchema);
        const plain = Schema.string();
        Assert.same(unwrappedSchema(plain), plain);
    });
});

Test.group('modifiers return a new schema', function() {
    Test.case('leaves the schema they were called on unchanged', function() {
        const name = Schema.string();
        const optionalName = name.optional();
        const shortName = name.maximumLength(2);
        Assert.equal(name.check(undefined), false);
        Assert.equal(optionalName.check(undefined), true);
        Assert.equal(name.check('long'), true);
        Assert.equal(shortName.check('long'), false);
    });

    Test.case('lets one schema be reused inside others without one use changing another', function() {
        const row = Schema.object({ id: Schema.string() });
        const page = Schema.object({ rows: Schema.array(row), next: row.optional() });
        Assert.equal(row.check(undefined), false);
        Assert.equal(page.check({ rows: [{ id: 'a' }] }), true);
    });

    Test.case('gives a copy its own guard, even when the schema was checked before the copy was made', function() {
        const name = Schema.string();
        const frame = Schema.object({ kind: Schema.string() });
        Assert.equal(name.check('long'), true);
        Assert.equal(frame.check({ kind: 'tick', extra: true }), true);
        const shortName = name.maximumLength(2);
        const exactFrame = frame.exact();
        const defaultedName = name.default('x').maximumLength(3);
        Assert.equal(shortName.check('long'), false);
        Assert.equal(defaultedName.check('long'), false);
        Assert.equal(exactFrame.check({ kind: 'tick', extra: true }), false);
        Assert.equal(name.check('long'), true);
        Assert.equal(frame.check({ kind: 'tick', extra: true }), true);
    });

    Test.case('answers the same guard on every ask, so a reader checking many values makes it once', function() {
        const row = Schema.object({ id: Schema.string() });
        Assert.same(row.check, row.check);
        Assert.notSame(row.exact().check, row.check);
    });
});

Test.group('validate, for a form', function() {
    Test.case('treats an empty string as not entered: required rejects it, optional skips it', async function() {
        const requiredResult = await Schema.string().validate('');
        Assert.equal(requiredResult.valid, false);
        Assert.equal(requiredResult.errors[0]?.identifier, 'required');
        const optionalResult = await Schema.string().emailAddress().optional().validate('');
        Assert.equal(optionalResult.valid, true);
    });

    Test.case('reports each failing field at its path', async function() {
        const result = await ledgerRowSchema.validate({ ...validLedgerRow, amountCents: 'twelve', tags: ['food'] });
        Assert.equal(result.valid, false);
        Assert.equal(
            result.errors.map((error) => error.path),
            [['amountCents']],
        );
    });

    Test.case('treats an empty required array as not entered, where check reads it as a value', async function() {
        const result = await ledgerRowSchema.validate({ ...validLedgerRow, tags: [] });
        Assert.equal(
            result.errors.map((error) => [error.path, error.identifier]),
            [[['tags'], 'required']],
        );
        Assert.equal(ledgerRowSchema.check({ ...validLedgerRow, tags: [] }), true);
    });
});

Test.group('a schema as a reader takes it', function() {
    Test.case('parses JSON against a schema and types the value from it', function() {
        const decodeOutcome = decodeJson(
            '{"error":401,"message":"Unauthorized"}',
            'reddit error',
            redditApiErrorResponseSchema,
        );
        Assert.equal(decodeOutcome.outcome, 'Decoded');
        if(decodeOutcome.outcome === 'Decoded') {
            const isRedditValue: IsExactlyType<typeof decodeOutcome.value, RedditApiErrorResponseType> = true;
            Assert.equal(isRedditValue, true);
            Assert.equal(decodeOutcome.value.message, 'Unauthorized');
        }
        Assert.equal(decodeJson('{"error":true}', 'reddit error', redditApiErrorResponseSchema).outcome, 'Invalid');
    });

    Test.case('keeps a top-level modifier in the type it hands back', function() {
        const nullableRowSchema = Schema.object({ id: Schema.string() }).nullable();
        const decodeOutcome = decodeJson('null', 'nullable row', nullableRowSchema);
        Assert.equal(decodeOutcome.outcome, 'Decoded');
        if(decodeOutcome.outcome === 'Decoded') {
            const isNullableValue: IsExactlyType<typeof decodeOutcome.value, { id: string } | null> = true;
            Assert.equal(isNullableValue, true);
            Assert.equal(decodeOutcome.value, null);
        }
    });
});

const frameSchema = Schema.object({ kind: Schema.string(), count: Schema.number().optional() });

Test.group('exact', function() {
    Test.case('refuses a stray key in check, where the default schema lets it pass', function() {
        const strayFrame = { kind: 'tick', count: 1, extra: true };
        Assert.equal(frameSchema.check(strayFrame), true);
        Assert.equal(frameSchema.exact().check(strayFrame), false);
    });

    Test.case('accepts exactly the listed keys, an optional one absent', function() {
        Assert.equal(frameSchema.exact().check({ kind: 'tick', count: 1 }), true);
        Assert.equal(frameSchema.exact().check({ kind: 'tick' }), true);
    });

    Test.case('reads only own keys, so an inherited one is not stray', function() {
        const inherited = Object.create({ inheritedKey: 1 }) as Record<string, unknown>;
        inherited.kind = 'tick';
        Assert.equal(frameSchema.exact().check(inherited), true);
    });

    Test.case('throws from validate rather than quietly accepting a key exact refuses', async function() {
        await Assert.rejects(frameSchema.exact().validate({ kind: 'tick', extra: true }), {
            message: /An exact object schema is checked with check\(\)/u,
        });
        // The lenient schema still validates as it always did.
        Assert.equal((await frameSchema.validate({ kind: 'tick', extra: true })).valid, true);
    });

    Test.case('returns a new schema and leaves the original lenient', function() {
        const exactSchema = frameSchema.exact();
        Assert.notSame(exactSchema, frameSchema);
        Assert.equal(frameSchema.check({ kind: 'tick', extra: true }), true);
    });
});
