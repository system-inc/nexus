// Dependencies - Nexus
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/schema/NormalizeValidatorMessageOverrides';
import type {
    ValidatorType,
    SchemaValidationResultInterface,
    ValidatorMessageOverridesArgumentType,
} from '@nexus/source/validation/schema/Schema';

/*
 * A schema is one declaration read two ways.
 *
 * `check(value)` asks whether a value is of the schema's type, synchronously, the way data arriving from
 * outside the compiler's view is read: a response body, a request body, a file, a row. A present value of
 * the right type passes, so an empty string is a string and an empty array is an array. Absent passes only
 * when the schema is `.optional()`, and null only when it is `.nullable()`. Synchronous validators such as
 * `minimumLength` run too; async ones (`uniqueness`, `addAsyncValidator`) need the network and do not.
 *
 * `validate(value)` asks whether a form field's input is acceptable, asynchronously, with every error and
 * success reported for the form to render. There an empty string or array means the user entered nothing:
 * a required field rejects it as "required", and an optional one skips its validators.
 *
 * The type a schema checks is its output, taken with `SchemaOutputType<typeof schema>`, so the schema is the
 * shape's one declaration and the type cannot drift from what is checked.
 */

// Brands that exist only in the type system, marking a schema `.optional()` or `.nullable()` added
declare const optionalSchemaBrand: unique symbol;
declare const nullableSchemaBrand: unique symbol;

// A schema that admits an absent value, so its output includes `undefined` and an object's key for it is optional
export interface OptionalSchemaInterface {
    readonly [optionalSchemaBrand]: true;
}

// A schema that admits null, so its output includes `null`
export interface NullableSchemaInterface {
    readonly [nullableSchemaBrand]: true;
}

/*
 * The type a schema checks and produces, with `undefined` and `null` where its modifiers admit them.
 * Read from `parse` alone rather than by matching the whole class, because the class's `check` is typed by
 * this very type, and matching it would ask the compiler to resolve this type inside itself.
 */
export type SchemaOutputType<Schema> = Schema extends { parse: (value: unknown) => infer Output }
    ? | Output
      | (Schema extends OptionalSchemaInterface ? undefined : never)
      | (Schema extends NullableSchemaInterface ? null : never)
    : never;

// A validator as a schema holds it: async ones are skipped by `check`, which cannot wait
interface SchemaValidatorInterface {
    validator: ValidatorType;
    isAsync: boolean;
}

// Class - BaseSchema
// Abstract base class for all schema types providing validation orchestration and common modifiers
export abstract class BaseSchema<TInput = unknown, TOutput = TInput> {
    protected isOptionalValue = false;
    protected isNullableValue = false;
    protected validators: readonly SchemaValidatorInterface[] = [];
    protected defaultValue?: TOutput;

    // Abstract methods that each schema type must implement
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

    // Per-type "empty" definition used by both the optional-skip and required-fail paths.
    // Default: undefined or null. String and Array override to also treat '' and [] as empty —
    // which unifies the required/optional semantics across primitives and containers so that
    // .optional() works consistently for every schema type.
    protected isEmpty(value: unknown): boolean {
        return value === undefined || value === null;
    }

    /*
     * A copy of this schema, so a modifier or validator returns a new schema and leaves this one as it was.
     * A schema is shared freely (a row schema inside a page schema, inside a response schema), and a
     * modifier that changed it in place would change it everywhere it is used.
     */
    protected copy(): this {
        const next = Object.create(Reflect.getPrototypeOf(this)) as this;
        return Object.assign(next, this);
    }

    // This schema with one more validator, run by `validate` and, unless async, by `check`
    protected withValidator(validator: ValidatorType, isAsync = false): this {
        const next = this.copy();
        next.validators = [...this.validators, { validator, isAsync }];
        return next;
    }

    // Whether a present, non-null value has this schema's structure. A type's own parse decides by default;
    // a container overrides this to check each item or property with `check`.
    protected checkStructure(value: unknown): boolean {
        try {
            this.parse(value);
            return true;
        }
        catch {
            return false;
        }
    }

    /**
     * Whether a value is of this schema's type, synchronously, narrowing it when it is.
     *
     * Absent passes only an optional schema and null only a nullable one. Then the structure is checked
     * and every synchronous validator run; async validators are skipped, since a check cannot wait on the
     * network. See the top of this file for how this reads a value differently from `validate`.
     *
     * @example
     * if(RedditApiErrorResponseSchema.check(body)) return body.message;
     */
    check(value: unknown): value is TOutput {
        if(value === undefined) {
            return this.isOptionalValue;
        }
        if(value === null && this.isNullableValue) {
            return true;
        }
        if(!this.checkStructure(value)) {
            return false;
        }
        return this.validators.every(function(schemaValidator) {
            if(schemaValidator.isAsync) {
                return true;
            }
            const validatorResult = schemaValidator.validator(value, []);
            return validatorResult instanceof Promise || validatorResult.valid !== false;
        });
    }

    // Validate - Main validation orchestration
    async validate(value: unknown, path: string[] = []): Promise<SchemaValidationResultInterface<TOutput>> {
        const result: SchemaValidationResultInterface<TOutput> = {
            valid: true,
            value: value as TOutput,
            errors: [],
            successes: [],
        };

        // Handle optional fields - allow any "empty" value (per-type: undefined/null for
        // primitives, also '' for strings, also [] for arrays). Empty → skip validation.
        if(this.isOptionalValue && this.isEmpty(value)) {
            return result;
        }

        // Handle nullable fields - allow null
        if(this.isNullableValue && value === null) {
            return result;
        }

        // Required validation - if not optional and value is empty, fail
        if(!this.isOptionalValue && this.isEmpty(value)) {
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
        catch {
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
     * This schema, admitting an absent value: `check` passes undefined, `validate` skips an empty value, and
     * the output type gains `undefined` (an object's key for it becomes optional). A new schema, so the
     * concrete subclass is kept and chaining goes on, e.g. Schema.string().optional().emailAddress().
     *
     * The return type does three jobs. The widened BaseSchema comes first so a call to `check` resolves to its
     * signature and narrows to `TOutput | undefined`. `this` keeps the subclass's own methods. The brand lets
     * SchemaOutputType and an object's key see the modifier, since they read the output from `parse`, whose
     * last signature is the subclass's own. Typing `check` by `this` instead would make an optional schema
     * unassignable to the plain one it came from, which every form's shape relies on.
     */
    optional(): BaseSchema<TInput, TOutput | undefined> & this & OptionalSchemaInterface {
        const next = this.copy();
        next.isOptionalValue = true;
        // The widened output and the brand exist only in the type system; the flag just set is what they record
        return next as BaseSchema<TInput, TOutput | undefined> & this & OptionalSchemaInterface;
    }

    // Public getter - isOptional
    get isOptional(): boolean {
        return this.isOptionalValue;
    }

    // Modifier - nullable
    // This schema, admitting null, with `null` added to its output type. A new schema, as optional() returns.
    nullable(): BaseSchema<TInput, TOutput | null> & this & NullableSchemaInterface {
        const next = this.copy();
        next.isNullableValue = true;
        // The widened output and the brand exist only in the type system; the flag just set is what they record
        return next as BaseSchema<TInput, TOutput | null> & this & NullableSchemaInterface;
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
     * Validator - addAsyncValidator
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
    addAsyncValidator(validator: ValidatorType): this {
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
                    return JSON.stringify(allowedValue);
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
