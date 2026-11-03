// Dependencies - Nexus
import { parseJson } from '@nexus/source/structured-text/json/Json';
import { ArraySchema } from '@nexus/source/validation/schema/ArraySchema';
import type { SchemaOutputType } from '@nexus/source/validation/schema/BaseSchema';
import { Schema } from '@nexus/source/validation/schema/Schema';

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

describe('the type a schema derives', function() {
    it('makes an optional field an optional key and a nullable one admit null', function() {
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
        expect(isLedgerRowType).toBe(true);
    });

    it('makes every key optional under partial, unions included', function() {
        const isRedditType: IsExactlyType<
            RedditApiErrorResponseType,
            {
                error?: number | string | undefined;
                message?: string | undefined;
                errors?: { field?: string | undefined; code?: string | undefined }[] | undefined;
            }
        > = true;
        expect(isRedditType).toBe(true);
    });

    it('keeps a nullable item in an array', function() {
        const nullableNamesSchema = Schema.array(Schema.string().nullable());
        const isNullableItems: IsExactlyType<SchemaOutputType<typeof nullableNamesSchema>, (string | null)[]> = true;
        expect(isNullableItems).toBe(true);
        expect(nullableNamesSchema.check(['a', null])).toBe(true);
    });
});

describe('check', function() {
    it('accepts a value of the type and narrows to it', function() {
        const value: unknown = validLedgerRow;
        expect(ledgerRowSchema.check(value)).toBe(true);
        if(ledgerRowSchema.check(value)) {
            const isNarrowed: IsExactlyType<typeof value, LedgerRowType> = true;
            expect(isNarrowed).toBe(true);
        }
    });

    it('reads present values as present: an empty string and an empty array are values', function() {
        expect(ledgerRowSchema.check({ ...validLedgerRow, id: '', tags: [] })).toBe(true);
    });

    it('rejects a missing required key, admits a missing optional one', function() {
        const { id: _id, ...withoutId } = validLedgerRow;
        expect(ledgerRowSchema.check(withoutId)).toBe(false);
        expect(ledgerRowSchema.check({ ...validLedgerRow, note: 'kept' })).toBe(true);
        expect(ledgerRowSchema.check({ ...validLedgerRow, note: 7 })).toBe(false);
    });

    it('admits null only where the schema is nullable', function() {
        expect(ledgerRowSchema.check({ ...validLedgerRow, categoryName: 'Food' })).toBe(true);
        expect(ledgerRowSchema.check({ ...validLedgerRow, note: null })).toBe(false);
    });

    it('rejects a literal outside its values and a record value of the wrong type', function() {
        expect(ledgerRowSchema.check({ ...validLedgerRow, status: 'Void' })).toBe(false);
        expect(ledgerRowSchema.check({ ...validLedgerRow, totals: { january: '3' } })).toBe(false);
    });

    it('accepts either arm of a union and nothing else', function() {
        expect(redditApiErrorResponseSchema.check({ error: 401 })).toBe(true);
        expect(redditApiErrorResponseSchema.check({ error: 'invalid_grant' })).toBe(true);
        expect(redditApiErrorResponseSchema.check({ error: true })).toBe(false);
        expect(redditApiErrorResponseSchema.check({})).toBe(true);
        expect(redditApiErrorResponseSchema.check({ errors: [{ field: 'name' }, {}] })).toBe(true);
        expect(redditApiErrorResponseSchema.check({ errors: [{ field: 1 }] })).toBe(false);
    });

    it('allows keys the shape does not list, and reads own properties only', function() {
        expect(ledgerRowSchema.check({ ...validLedgerRow, extra: 'ignored' })).toBe(true);
        const inherited: unknown = Object.create({ id: 'from prototype' });
        expect(Schema.object({ id: Schema.string() }).check(inherited)).toBe(false);
    });

    it('runs synchronous validators', function() {
        const shortName = Schema.string().maximumLength(3);
        expect(shortName.check('abc')).toBe(true);
        expect(shortName.check('abcd')).toBe(false);
    });

    it('skips async validators, which cannot be waited on', function() {
        const takenName = Schema.string().uniqueness(async function() {
            return 'Taken';
        });
        expect(takenName.check('anyone')).toBe(true);
    });

    it('checks a Date as a Date instance, not a string', function() {
        expect(Schema.date().check(new Date('2026-10-12'))).toBe(true);
        expect(Schema.date().check('2026-10-12')).toBe(false);
    });
});

describe('check is a guard', function() {
    it('goes anywhere a guard does, bound to its schema', function() {
        const values: unknown[] = ['a', 1, 'b', null];
        const strings = values.filter(Schema.string().check);
        const isStrings: IsExactlyType<typeof strings, string[]> = true;
        expect(isStrings).toBe(true);
        expect(strings).toEqual(['a', 'b']);
    });

    it('keeps a modifier in the type it narrows to', function() {
        const values: unknown[] = ['a', 1, null];
        const nullableStrings = values.filter(Schema.string().nullable().check);
        const isNullableStrings: IsExactlyType<typeof nullableStrings, (string | null)[]> = true;
        expect(isNullableStrings).toBe(true);
        expect(nullableStrings).toEqual(['a', null]);
    });

    it('wraps a guard no schema can express', function() {
        const isBlob = function(value: unknown): value is Uint8Array {
            return value instanceof Uint8Array;
        };
        const rowSchema = Schema.object({ id: Schema.string(), thumbnail: Schema.custom(isBlob, 'blob').nullable() });
        expect(rowSchema.check({ id: 'a', thumbnail: new Uint8Array(2) })).toBe(true);
        expect(rowSchema.check({ id: 'a', thumbnail: null })).toBe(true);
        expect(rowSchema.check({ id: 'a', thumbnail: 'not bytes' })).toBe(false);
    });
});

describe('modifiers go last, and wrap', function() {
    it('ends the chain: a subclass method cannot follow optional', function() {
        // optional() wraps the string schema, so its own validators are behind the wrapper, in type and at runtime
        const optionalName = Schema.string().optional();
        const hasEmailAddress: 'emailAddress' extends keyof typeof optionalName ? true : false = false;
        expect(hasEmailAddress).toBe(false);
        expect('emailAddress' in optionalName).toBe(false);
    });

    it('lets a form see through the wrapper', function() {
        const attachments = Schema.array(Schema.file().maximumSizeInBytes(10)).optional();
        expect(attachments.isOptional).toBe(true);
        expect(attachments.unwrapped).toBeInstanceOf(ArraySchema);
    });
});

describe('modifiers return a new schema', function() {
    it('leaves the schema they were called on unchanged', function() {
        const name = Schema.string();
        const optionalName = name.optional();
        const shortName = name.maximumLength(2);
        expect(name.check(undefined)).toBe(false);
        expect(optionalName.check(undefined)).toBe(true);
        expect(name.check('long')).toBe(true);
        expect(shortName.check('long')).toBe(false);
    });

    it('lets one schema be reused inside others without one use changing another', function() {
        const row = Schema.object({ id: Schema.string() });
        const page = Schema.object({ rows: Schema.array(row), next: row.optional() });
        expect(row.check(undefined)).toBe(false);
        expect(page.check({ rows: [{ id: 'a' }] })).toBe(true);
    });
});

describe('validate, for a form', function() {
    it('treats an empty string as not entered: required rejects it, optional skips it', async function() {
        const requiredResult = await Schema.string().validate('');
        expect(requiredResult.valid).toBe(false);
        expect(requiredResult.errors[0]?.identifier).toBe('required');
        const optionalResult = await Schema.string().emailAddress().optional().validate('');
        expect(optionalResult.valid).toBe(true);
    });

    it('reports each failing field at its path', async function() {
        const result = await ledgerRowSchema.validate({ ...validLedgerRow, amountCents: 'twelve', tags: ['food'] });
        expect(result.valid).toBe(false);
        expect(result.errors.map((error) => error.path)).toEqual([['amountCents']]);
    });

    it('treats an empty required array as not entered, where check reads it as a value', async function() {
        const result = await ledgerRowSchema.validate({ ...validLedgerRow, tags: [] });
        expect(result.errors.map((error) => [error.path, error.identifier])).toEqual([[['tags'], 'required']]);
        expect(ledgerRowSchema.check({ ...validLedgerRow, tags: [] })).toBe(true);
    });
});

describe('a schema as a reader takes it', function() {
    it('parses JSON against a schema and types the value from it', function() {
        const parseOutcome = parseJson(
            '{"error":401,"message":"Unauthorized"}',
            'reddit error',
            redditApiErrorResponseSchema,
        );
        expect(parseOutcome.outcome).toBe('Parsed');
        if(parseOutcome.outcome === 'Parsed') {
            const isRedditValue: IsExactlyType<typeof parseOutcome.value, RedditApiErrorResponseType> = true;
            expect(isRedditValue).toBe(true);
            expect(parseOutcome.value.message).toBe('Unauthorized');
        }
        expect(parseJson('{"error":true}', 'reddit error', redditApiErrorResponseSchema).outcome).toBe('Invalid');
    });

    it('keeps a top-level modifier in the type it hands back', function() {
        const nullableRowSchema = Schema.object({ id: Schema.string() }).nullable();
        const parseOutcome = parseJson('null', 'nullable row', nullableRowSchema);
        expect(parseOutcome.outcome).toBe('Parsed');
        if(parseOutcome.outcome === 'Parsed') {
            const isNullableValue: IsExactlyType<typeof parseOutcome.value, { id: string } | null> = true;
            expect(isNullableValue).toBe(true);
            expect(parseOutcome.value).toBeNull();
        }
    });
});

describe('exact', function() {
    const frameSchema = Schema.object({ kind: Schema.string(), count: Schema.number().optional() });

    it('refuses a stray key in check, where the default schema lets it pass', function() {
        const strayFrame = { kind: 'tick', count: 1, extra: true };
        expect(frameSchema.check(strayFrame)).toBe(true);
        expect(frameSchema.exact().check(strayFrame)).toBe(false);
    });

    it('accepts exactly the listed keys, an optional one absent', function() {
        expect(frameSchema.exact().check({ kind: 'tick', count: 1 })).toBe(true);
        expect(frameSchema.exact().check({ kind: 'tick' })).toBe(true);
    });

    it('reads only own keys, so an inherited one is not stray', function() {
        const inherited = Object.create({ inheritedKey: 1 }) as Record<string, unknown>;
        inherited.kind = 'tick';
        expect(frameSchema.exact().check(inherited)).toBe(true);
    });

    it('throws from validate rather than quietly accepting a key exact refuses', async function() {
        await expect(frameSchema.exact().validate({ kind: 'tick', extra: true })).rejects.toThrow(
            'An exact object schema is checked with check()',
        );
        // The lenient schema still validates as it always did.
        expect((await frameSchema.validate({ kind: 'tick', extra: true })).valid).toBe(true);
    });

    it('returns a new schema and leaves the original lenient', function() {
        const exactSchema = frameSchema.exact();
        expect(exactSchema).not.toBe(frameSchema);
        expect(frameSchema.check({ kind: 'tick', extra: true })).toBe(true);
    });
});
