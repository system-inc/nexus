/* eslint-disable nexus/max-classes-per-file -- OptionalSchema and NullableSchema live here because BaseSchema's optional() and nullable() construct them, and in modules of their own each would import BaseSchema while BaseSchema imported it, so whether the base class existed when they extended it would depend on which module a program loaded first */
// Dependencies - Nexus
import { encodeJson } from '@nexus/source/serialization/Json';
import type { GuardType } from '@nexus/source/validation/Guard';
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/NormalizeValidatorMessageOverrides';
import type {
    SchemaValidationResultInterface,
    ValidatorMessageOverridesArgumentType,
    ValidatorType,
} from '@nexus/source/validation/Schema';
import { SchemaParseError } from '@nexus/source/validation/SchemaParseError';

/*
 * A schema is one declaration read two ways.
 *
 * `check` asks whether a value is of the schema's type, synchronously, the way data arriving from outside the
 * compiler's view is read: a response body, a request body, a file, a row. A present value of the right type
 * passes, so an empty string is a string and an empty array is an array. Absent passes only an `.optional()`
 * schema, and null only a `.nullable()` one. Synchronous validators such as `minimumLength` run too; async ones
 * (`uniqueness`, `addAsynchronousValidator`) need the network and do not. `check` is a guard function, bound to its
 * schema, so it goes anywhere a guard does: `rows.filter(FinanceLedgerRowSchema.check)`.
 *
 * `validate(value)` asks whether a form field's input is acceptable, asynchronously, with every error and
 * success reported for the form to render. There an empty string or array means the user entered nothing:
 * a required field rejects it as "required", and an optional one skips its validators.
 *
 * The type a schema checks is its output, taken with `SchemaOutputType<typeof schema>`, so the schema is the
 * shape's one declaration and the type cannot drift from what is checked.
 */

// The type a schema checks and produces
export type SchemaOutputType<Schema> = Schema extends { parse: (value: unknown) => infer Output } ? Output : never;

// A validator as a schema holds it: async ones are skipped by `check`, which cannot wait
interface SchemaValidatorInterface {
    validator: ValidatorType;
    isAsynchronous: boolean;
}

// Class - BaseSchema
// Abstract base class for all schema types providing validation orchestration and common modifiers
export abstract class BaseSchema<TInput = unknown, TOutput = TInput> {
    protected validators: readonly SchemaValidatorInterface[] = [];
    protected defaultValue?: TOutput;

    // Abstract methods that each schema type must implement. parse throws a SchemaParseError for a value not of the
    // schema's type, the one throw a check or a validate reads as that value's refusal.
    abstract parse(value: unknown): TOutput;
    abstract readonly typeName: string;

    /*
     * Optional getter - only string and array implement this to provide automatic defaults
     * String → '' and Array → [] because "empty" and "undefined" mean the same thing semantically
     * Number/Boolean do not auto-default because 0/false are meaningful values distinct from "not set"
     * This forces developers to explicitly choose defaults for number/boolean fields in forms
     * Default implementation returns undefined; string and array schemas override this
     */
    get typeDefault(): TOutput | undefined {
        return undefined;
    }

    /*
     * Whether a form treats this input as not entered: undefined or null, and for strings and arrays also '' and
     * []. A required field rejects such an input as "required", and an optional one skips its validators. Public
     * because the optional wrapper asks the schema it wraps.
     */
    isEmptyInput(value: unknown): boolean {
        return value === undefined || value === null;
    }

    // Whether this schema admits an absent value, which a form's label shows as "optional"
    readonly isOptional: boolean = false;

    /*
     * The guard `check` answers, made on its first ask and kept. A schema is never changed in place, since every
     * modifier and validator makes a copy, so the guard made from it stays true for it. A store checks every row it
     * reads, so the guard is made once rather than on every ask.
     */
    private keptGuard: GuardType<TOutput> | undefined = undefined;

    /*
     * A copy of this schema, so a modifier or validator returns a new schema and leaves this one as it was.
     * A schema is shared freely (a row schema inside a page schema, inside a response schema), and a
     * modifier that changed it in place would change it everywhere it is used.
     */
    protected copy(): this {
        const next = Object.assign(Object.create(Reflect.getPrototypeOf(this)) as this, this);
        // The copy is about to change, and this schema's guard reads this schema, so the copy makes its own
        next.keptGuard = undefined;
        return next;
    }

    // This schema with one more validator, run by `validate` and, unless async, by `check`
    protected withValidator(validator: ValidatorType, isAsynchronous = false): this {
        const next = this.copy();
        next.validators = [...this.validators, { validator, isAsynchronous }];
        return next;
    }

    // Whether a value has this schema's structure. A type's own parse decides by default; a container or a
    // wrapper overrides this to check each item, property or inner schema with its `check`.
    protected checkStructure(value: unknown): boolean {
        try {
            this.parse(value);
            return true;
        }
        catch(error) {
            if(error instanceof SchemaParseError) {
                return false;
            }
            throw error;
        }
    }

    /**
     * The guard for this schema's type: true when a value has the schema's structure and passes every
     * synchronous validator, narrowing it to the schema's output. Asynchronous validators are skipped, since a check
     * cannot wait on the network. Bound to this schema, so it can be passed on as a plain function.
     *
     * @example
     * if(RedditApiErrorResponseSchema.check(body)) return body.message;
     * const rows = values.filter(FinanceLedgerRowSchema.check);
     */
    get check(): GuardType<TOutput> {
        this.keptGuard ??= this.makeGuard();
        return this.keptGuard;
    }

    /*
     * The guard check keeps: the structure, then each synchronous validator in order, stopping at the first that
     * fails. A schema with no synchronous validator is its structure check alone, so a value that passes allocates
     * nothing on the way.
     */
    private makeGuard(): GuardType<TOutput> {
        const hasStructure = this.structureGuard();
        const synchronousValidators = this.validators
            .filter(function(schemaValidator) {
                return !schemaValidator.isAsynchronous;
            })
            .map(function(schemaValidator) {
                return schemaValidator.validator;
            });
        if(synchronousValidators.length === 0) {
            return hasStructure;
        }
        return function(value: unknown): value is TOutput {
            if(!hasStructure(value)) {
                return false;
            }
            for(const validator of synchronousValidators) {
                const validatorResult = validator(value, []);
                if(!(validatorResult instanceof Promise) && validatorResult.valid === false) {
                    return false;
                }
            }
            return true;
        };
    }

    // The structure half of the guard, made once with it: checkStructure, unless a type has a faster way to ask
    protected structureGuard(): GuardType<TOutput> {
        return (value: unknown): value is TOutput => this.checkStructure(value);
    }

    // Validate - Main validation orchestration
    async validate(value: unknown, path: string[] = []): Promise<SchemaValidationResultInterface<TOutput>> {
        const result: SchemaValidationResultInterface<TOutput> = {
            valid: true,
            value: value as TOutput,
            errors: [],
            successes: [],
        };

        // An input the form reads as not entered fails a required field. An optional field never gets here,
        // since its wrapper answers an empty input itself.
        if(this.isEmptyInput(value)) {
            result.valid = false;
            result.errors.push({
                path,
                identifier: 'required',
                parameters: {},
            });
            return result;
        }

        // Type check first - use the parse method from the concrete schema type
        try {
            result.value = this.parse(value);
        }
        catch(error) {
            if(!(error instanceof SchemaParseError)) {
                throw error;
            }
            result.valid = false;
            const receivedType = typeof value;
            result.errors.push({
                path,
                identifier: 'invalidType',
                parameters: { typeName: this.typeName, receivedType },
            });
            return result;
        }

        /*
         * Run all validators concurrently. Every validator runs whatever the others report (none
         * stops the rest), each reads the same parsed value and returns its own result without
         * changing that value, so the only order that matters is how errors and successes are listed.
         * Merging the results in validator order after they all settle keeps that listing unchanged.
         */
        const validatorResults = await Promise.all(
            this.validators.map((schemaValidator) => Promise.resolve(schemaValidator.validator(result.value, path))),
        );
        for(const validatorResult of validatorResults) {
            if(validatorResult.valid === false) {
                result.valid = false;
            }

            if(validatorResult.errors) {
                result.errors.push(...validatorResult.errors);
            }

            if(validatorResult.successes) {
                result.successes.push(...validatorResult.successes);
            }
        }

        return result;
    }

    /*
     * Modifier - optional
     * This schema, admitting an absent value: `check` passes undefined, `validate` skips an empty input, and the
     * output type gains `undefined`, which makes an object's key for it optional. A wrapper around this schema,
     * so it goes last: Schema.string().emailAddress().optional().
     */
    optional(): OptionalSchema<this> {
        return new OptionalSchema(this);
    }

    // Modifier - nullable
    // This schema, admitting null, with `null` added to its output type. A wrapper, like optional(), so it goes last.
    nullable(): NullableSchema<this> {
        return new NullableSchema(this);
    }

    // Modifier - default
    // This schema with a default value for the field, as a new schema
    default(value: TOutput): this {
        const next = this.copy();
        next.defaultValue = value;
        return next;
    }

    // Method - getDefault
    // Returns the default value for this field
    // Priority: explicit default > type default (string/array only) > undefined
    getDefault(): TOutput | undefined {
        if(this.defaultValue !== undefined) {
            return this.defaultValue;
        }
        return this.typeDefault;
    }

    /*
     * Validator - addAsynchronousValidator
     * The public escape hatch for validation the schema core cannot perform
     * itself: anything that has to leave the process. A remote uniqueness
     * check ("is this username taken?") is the motivating case — it needs a
     * network client, a query language, and a response shape, none of which
     * belong to a validation core that must run unchanged on a Worker, in a
     * browser, and in a test with no network at all.
     *
     * Inverting it this way keeps the dependency pointing outward. The host
     * application owns the transport and hands in a plain async function;
     * the schema owns sequencing, the empty/optional short-circuit, and the
     * result shape. `validate()` already awaits every validator, so an async
     * one needs no special handling — the only thing that was ever missing
     * was a public way to supply it. `check()` skips it, since it cannot wait.
     *
     * The validator returns a partial result, so the identifiers it emits
     * must come from `SchemaValidationMessageIdentifierType`. Emitting an
     * unregistered one fails to compile, exactly as it would for a built-in.
     */
    addAsynchronousValidator(validator: ValidatorType): this {
        return this.withValidator(validator, true);
    }

    /*
     * Validator - is
     * Ensures value exactly equals the specified value. The `messages`
     * argument accepts either a bare string (used as the error message) or
     * an object with `errorMessage` / `successMessage` to override both.
     * Templates may use `{value}` and `{expectedValue}` slots.
     *
     * Narrowing overload: a literal `expectedValue` (e.g. `is('cron')`)
     * intersects `BaseSchema<TInput, TLiteral>` into the return so
     * `ObjectSchema`'s extraction picks up the narrowed output for the
     * form's TFormData. The wide overload preserves `this` for non-literal
     * calls; the implementation signature is `unknown` so both resolve.
     */
    is<const TLiteral extends TOutput>(
        expectedValue: TLiteral,
        messages?: ValidatorMessageOverridesArgumentType<'value' | 'expectedValue'>,
    ): this & BaseSchema<TInput, TLiteral>;
    is(expectedValue: TOutput, messages?: ValidatorMessageOverridesArgumentType<'value' | 'expectedValue'>): this;
    is(expectedValue: TOutput, messages?: ValidatorMessageOverridesArgumentType<'value' | 'expectedValue'>): unknown {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            if(value !== expectedValue) {
                return {
                    valid: false,
                    errors: [
                        {
                            path,
                            identifier: 'is',
                            message: overrides.errorMessage,
                            parameters: { value, expectedValue },
                        },
                    ],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [
                    { path, identifier: 'is', message: overrides.successMessage, parameters: { value, expectedValue } },
                ],
            };
        });
    }

    // Validator - not
    // Ensures value does not equal the specified value. Templates may use
    // `{value}` and `{forbiddenValue}` slots.
    not(forbiddenValue: TOutput, messages?: ValidatorMessageOverridesArgumentType<'value' | 'forbiddenValue'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            if(value === forbiddenValue) {
                return {
                    valid: false,
                    errors: [
                        {
                            path,
                            identifier: 'not',
                            message: overrides.errorMessage,
                            parameters: { value, forbiddenValue },
                        },
                    ],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [
                    {
                        path,
                        identifier: 'not',
                        message: overrides.successMessage,
                        parameters: { value, forbiddenValue },
                    },
                ],
            };
        });
    }

    /*
     * Validator - in
     * Ensures value is one of the allowed values. Templates may use
     * `{value}`, `{allowedValues}`, and `{allowedValuesText}` slots.
     * Accepts `readonly TOutput[]` so callers can pass `as const` arrays
     * without casting — the validator never mutates the input.
     *
     * Narrowing overload: literal values (e.g. `in(['cron', 'interval'])`)
     * intersect `BaseSchema<TInput, TValues[number]>` into the return so
     * the form's TFormData picks up the literal union. Same shape as `.is`.
     */
    in<const TValues extends readonly TOutput[]>(
        allowedValues: TValues,
        messages?: ValidatorMessageOverridesArgumentType<'value' | 'allowedValues' | 'allowedValuesText'>,
    ): this & BaseSchema<TInput, TValues[number]>;
    in(
        allowedValues: readonly TOutput[],
        messages?: ValidatorMessageOverridesArgumentType<'value' | 'allowedValues' | 'allowedValuesText'>,
    ): this;
    in(
        allowedValues: readonly TOutput[],
        messages?: ValidatorMessageOverridesArgumentType<'value' | 'allowedValues' | 'allowedValuesText'>,
    ): unknown {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const allowedValuesText = allowedValues
                .map(function(allowedValue) {
                    return encodeJson(allowedValue);
                })
                .join(', ');
            const parameters = { value, allowedValues, allowedValuesText };
            if(!allowedValues.includes(value as TOutput)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'in', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'in', message: overrides.successMessage, parameters }],
            };
        });
    }

    /*
     * Validator - notIn
     * Ensures value is not one of the forbidden values. Templates may use
     * `{value}` and `{forbiddenValues}` slots. For port-25-style
     * blocklists, pass an already-translated string from your project's
     * translation namespace, e.g.
     * `notIn([25], toolsTranslations.SchemaErrors.portBlocked)`.
     * Accepts `readonly TOutput[]` so callers can pass `as const` arrays
     * without casting — the validator never mutates the input.
     */
    notIn(
        forbiddenValues: readonly TOutput[],
        messages?: ValidatorMessageOverridesArgumentType<'value' | 'forbiddenValues'>,
    ): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const parameters = { value, forbiddenValues };
            if(forbiddenValues.includes(value as TOutput)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'notIn', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'notIn', message: overrides.successMessage, parameters }],
            };
        });
    }

    // Validator - satisfies
    // Applies a custom validation function to the value. Templates may use
    // `{value}` slot.
    satisfies(
        validationFunction: (value: TOutput) => boolean,
        messages?: ValidatorMessageOverridesArgumentType<'value'>,
    ): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            if(!validationFunction(value as TOutput)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'satisfies', message: overrides.errorMessage, parameters: { value } }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [
                    { path, identifier: 'satisfies', message: overrides.successMessage, parameters: { value } },
                ],
            };
        });
    }
}

/*
 * Class - OptionalSchema
 * A schema that admits an absent value as well as whatever the schema it wraps admits. `.optional()` returns
 * one. It lives beside BaseSchema because `optional()` constructs it, and a module of its own would import
 * BaseSchema while BaseSchema imported it.
 */
export class OptionalSchema<TInnerSchema extends BaseSchema<unknown>> extends BaseSchema<
    SchemaOutputType<TInnerSchema> | undefined
> {
    readonly innerSchema: TInnerSchema;
    readonly typeName: string;
    override readonly isOptional = true;

    constructor(innerSchema: TInnerSchema) {
        super();
        this.innerSchema = innerSchema;
        this.typeName = innerSchema.typeName;
    }

    parse(value: unknown): SchemaOutputType<TInnerSchema> | undefined {
        if(value === undefined) {
            return undefined;
        }
        // The inner schema's parse produces its own output, which is what SchemaOutputType names
        return this.innerSchema.parse(value) as SchemaOutputType<TInnerSchema>;
    }

    override get typeDefault(): SchemaOutputType<TInnerSchema> | undefined {
        // The inner schema's default is its own output, which is what SchemaOutputType names
        return this.innerSchema.getDefault() as SchemaOutputType<TInnerSchema> | undefined;
    }

    override isEmptyInput(value: unknown): boolean {
        return this.innerSchema.isEmptyInput(value);
    }

    protected override checkStructure(value: unknown): boolean {
        return value === undefined || this.innerSchema.check(value);
    }

    // An input the form reads as not entered is accepted as it is; anything else is the inner schema's to judge
    override async validate(
        value: unknown,
        path: string[] = [],
    ): Promise<SchemaValidationResultInterface<SchemaOutputType<TInnerSchema> | undefined>> {
        if(this.innerSchema.isEmptyInput(value)) {
            return { valid: true, value: undefined, errors: [], successes: [] };
        }
        // The inner schema's result carries its own output, which is what SchemaOutputType names
        return (await this.innerSchema.validate(value, path)) as SchemaValidationResultInterface<
            SchemaOutputType<TInnerSchema>
        >;
    }
}

/*
 * Class - NullableSchema
 * A schema that admits null as well as whatever the schema it wraps admits. `.nullable()` returns one. It lives
 * beside BaseSchema for the reason OptionalSchema does.
 */
export class NullableSchema<
    TInnerSchema extends BaseSchema<unknown>,
> extends BaseSchema<SchemaOutputType<TInnerSchema> | null> {
    readonly innerSchema: TInnerSchema;
    readonly typeName: string;
    // Null is not absence, so a nullable schema is optional exactly when the schema it wraps is
    override readonly isOptional: boolean;

    constructor(innerSchema: TInnerSchema) {
        super();
        this.innerSchema = innerSchema;
        this.typeName = innerSchema.typeName;
        this.isOptional = innerSchema.isOptional;
    }

    parse(value: unknown): SchemaOutputType<TInnerSchema> | null {
        if(value === null) {
            return null;
        }
        // The inner schema's parse produces its own output, which is what SchemaOutputType names
        return this.innerSchema.parse(value) as SchemaOutputType<TInnerSchema>;
    }

    override get typeDefault(): SchemaOutputType<TInnerSchema> | null | undefined {
        // The inner schema's default is its own output, which is what SchemaOutputType names
        return this.innerSchema.getDefault() as SchemaOutputType<TInnerSchema> | undefined;
    }

    override isEmptyInput(value: unknown): boolean {
        return this.innerSchema.isEmptyInput(value);
    }

    protected override checkStructure(value: unknown): boolean {
        return value === null || this.innerSchema.check(value);
    }

    // Null is accepted as it is; anything else is the inner schema's to judge
    override async validate(
        value: unknown,
        path: string[] = [],
    ): Promise<SchemaValidationResultInterface<SchemaOutputType<TInnerSchema> | null>> {
        if(value === null) {
            return { valid: true, value: null, errors: [], successes: [] };
        }
        // The inner schema's result carries its own output, which is what SchemaOutputType names
        return (await this.innerSchema.validate(value, path)) as SchemaValidationResultInterface<
            SchemaOutputType<TInnerSchema>
        >;
    }
}

// Whether a schema is an optional or nullable wrapper, the schema it wraps a BaseSchema as every wrapper's is, where
// instanceof alone would leave the wrapped schema's type as any.
function isWrapperSchema(
    schema: BaseSchema<unknown>,
): schema is OptionalSchema<BaseSchema<unknown>> | NullableSchema<BaseSchema<unknown>> {
    return schema instanceof OptionalSchema || schema instanceof NullableSchema;
}

/*
 * The schema a schema wraps, all the way in: the schema itself, unless it is an optional or nullable wrapper, which a
 * form sees through to read the field's own kind.
 *
 * @example
 * unwrappedSchema(Schema.array(Schema.file()).optional()); // the ArraySchema
 */
export function unwrappedSchema(schema: BaseSchema<unknown>): BaseSchema<unknown> {
    let unwrapped = schema;
    while(isWrapperSchema(unwrapped)) {
        unwrapped = unwrapped.innerSchema;
    }
    return unwrapped;
}
