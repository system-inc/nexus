// Dependencies - Nexus
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/schema/NormalizeValidatorMessageOverrides';
import type {
    ValidatorType,
    SchemaValidationResultInterface,
    ValidatorMessageOverridesArgumentType,
} from '@nexus/source/validation/schema/Schema';

// Class - BaseSchema
// Abstract base class for all schema types providing validation orchestration and common modifiers
export abstract class BaseSchema<TInput = unknown, TOutput = TInput> {
    protected isOptionalValue = false;
    protected isNullableValue = false;
    protected validators: ValidatorType[] = [];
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
            this.validators.map((validator) => Promise.resolve(validator(result.value, path))),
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

    // Modifier - optional
    // Flags this schema as optional (BaseSchema.isEmpty values skip validation).
    // Returns `this` so callers keep the concrete subclass and can continue chaining
    // type-specific validators, e.g. Schema.string().optional().emailAddress().
    optional(): this {
        this.isOptionalValue = true;
        return this;
    }

    // Public getter - isOptional
    get isOptional(): boolean {
        return this.isOptionalValue;
    }

    // Modifier - nullable
    // Flags this schema as nullable (null passes validation). Returns `this` for the
    // same chain-preservation reasons as optional().
    nullable(): this {
        this.isNullableValue = true;
        return this;
    }

    // Modifier - default
    // Sets the default value for this field
    default(value: TOutput): this {
        this.defaultValue = value;
        return this;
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

    // Protected helper to add validators
    protected addValidator(identifier: string, validator: ValidatorType): void {
        this.validators.push(validator);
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
     * was a public way to supply it.
     *
     * The validator returns a partial result, so the identifiers it emits
     * must come from `SchemaValidationMessageIdentifierType`. Emitting an
     * unregistered one fails to compile, exactly as it would for a built-in.
     */
    addAsyncValidator(validator: ValidatorType): this {
        this.addValidator('async', validator);
        return this;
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
        this.addValidator('is', function(value: unknown, path) {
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
        return this;
    }

    // Validator - not
    // Ensures value does not equal the specified value. Templates may use
    // `{value}` and `{forbiddenValue}` slots.
    not(forbiddenValue: TOutput, messages?: ValidatorMessageOverridesArgumentType<'value' | 'forbiddenValue'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('not', function(value: unknown, path) {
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
        return this;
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
        this.addValidator('in', function(value: unknown, path) {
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
        return this;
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
        this.addValidator('notIn', function(value: unknown, path) {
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
        return this;
    }

    // Validator - satisfies
    // Applies a custom validation function to the value. Templates may use
    // `{value}` slot.
    satisfies(
        validationFunction: (value: TOutput) => boolean,
        messages?: ValidatorMessageOverridesArgumentType<'value'>,
    ): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('satisfies', function(value: unknown, path) {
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
        return this;
    }
}
