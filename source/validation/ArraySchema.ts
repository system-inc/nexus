// Dependencies - Nexus
import { BaseSchema, type SchemaOutputType } from '@nexus/source/validation/BaseSchema';
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/NormalizeValidatorMessageOverrides';
import type {
    SchemaValidationResultInterface,
    ValidatorMessageOverridesArgumentType,
} from '@nexus/source/validation/Schema';
import { SchemaParseError } from '@nexus/source/validation/SchemaParseError';

// Class - ArraySchema
// Schema for validating arrays with item-level validation. Typed by its item schema rather than the item
// type, so an item schema's modifiers (a nullable item) reach the array's output.
export class ArraySchema<TItemSchema extends BaseSchema<unknown>> extends BaseSchema<
    SchemaOutputType<TItemSchema>[],
    SchemaOutputType<TItemSchema>[]
> {
    private itemSchemaValue: TItemSchema;

    constructor(itemSchemaValue: TItemSchema) {
        super();
        this.itemSchemaValue = itemSchemaValue;
    }

    parse(value: unknown): SchemaOutputType<TItemSchema>[] {
        if(!Array.isArray(value)) {
            throw new SchemaParseError('Not an array.');
        }
        return value as SchemaOutputType<TItemSchema>[];
    }

    readonly typeName = 'array';

    override get typeDefault(): SchemaOutputType<TItemSchema>[] {
        return [];
    }

    // An array whose every item passes the item schema's check, a hole read as undefined
    protected override checkStructure(value: unknown): boolean {
        if(!Array.isArray(value)) {
            return false;
        }
        // for-of reads a hole in a sparse array as undefined, which the item schema then judges
        for(const item of value) {
            if(!this.itemSchemaValue.check(item)) {
                return false;
            }
        }
        return true;
    }

    /*
     * An empty array counts as "empty" — so .optional() skips validation and a
     * required array rejects it. This unifies the required/optional semantics for
     * containers with primitives: .optional() always means "missing or empty is OK."
     * For nested arrays (like a CheckboxGrid storing number[][]), empty also means
     * every row is empty, so a [[]] form value is not empty (one non-undefined row).
     */
    override isEmptyInput(value: unknown): boolean {
        return value === undefined || value === null || (Array.isArray(value) && value.length === 0);
    }

    // Getter - itemSchema
    // Returns the schema used for validating array items
    get itemSchema(): TItemSchema {
        return this.itemSchemaValue;
    }

    // Override validate to handle per-item validation
    override async validate(
        value: unknown,
        path: string[] = [],
    ): Promise<SchemaValidationResultInterface<SchemaOutputType<TItemSchema>[]>> {
        const result: SchemaValidationResultInterface<SchemaOutputType<TItemSchema>[]> = {
            valid: true,
            value: [],
            errors: [],
            successes: [],
        };

        // An empty array is an input the form reads as not entered, which a required array rejects. An optional
        // array never gets here, since its wrapper answers an empty input itself.
        if(this.isEmptyInput(value)) {
            result.valid = false;
            result.errors.push({
                path,
                identifier: 'required',
                parameters: {},
            });
            return result;
        }

        // Type check
        try {
            result.value = this.parse(value);
        }
        catch(error) {
            if(!(error instanceof SchemaParseError)) {
                throw error;
            }
            const receivedType = typeof value;
            result.valid = false;
            result.errors.push({
                path,
                identifier: 'invalidType',
                parameters: { typeName: 'array', receivedType },
            });
            return result;
        }

        const arrayValue = value as unknown[];

        /*
         * Validate every item concurrently. Each item is validated on its own value at its own path and
         * no item reads another's result, so only the merge order matters, and the merge below walks the
         * results in item order. `Array.from` rather than `map` so a hole in a sparse array is still
         * validated as `undefined`, as the indexed loop this replaces did.
         */
        const itemResults = await Promise.all(
            Array.from(arrayValue, (item, index) => this.itemSchemaValue.validate(item, [...path, String(index)])),
        );
        // Each item's validated value, which its schema's output type describes
        const validatedArray = itemResults.map((itemResult) => itemResult.value as SchemaOutputType<TItemSchema>);

        // Run array-level validators (like minimumLength, maximumLength) on the validated array
        // concurrently, for the same reasons as BaseSchema.validate.
        const validatorResults = await Promise.all(
            this.validators.map((schemaValidator) => Promise.resolve(schemaValidator.validator(validatedArray, path))),
        );

        // Merge the item results and then the validator results, each in order, so errors and
        // successes are listed exactly as the one-at-a-time loops listed them.
        result.value = validatedArray;
        for(const itemResult of itemResults) {
            if(!itemResult.valid) {
                result.valid = false;
            }

            result.errors.push(...itemResult.errors);
            result.successes.push(...itemResult.successes);
        }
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

    // Validator - minimumLength
    // Ensures array has at least the specified number of items. Templates
    // may use `{value}` (current length) and `{length}` (required minimum)
    // slots.
    minimumLength(length: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'length'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const arrayValue = value as unknown[];
            const parameters = { value: arrayValue.length, length };
            if(arrayValue.length < length) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'arrayMinimumLength', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'arrayMinimumLength', message: overrides.successMessage, parameters }],
            };
        });
    }

    // Validator - maximumLength
    // Ensures array has at most the specified number of items. Templates
    // may use `{value}` and `{length}` slots.
    maximumLength(length: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'length'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const arrayValue = value as unknown[];
            const parameters = { value: arrayValue.length, length };
            if(arrayValue.length > length) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'arrayMaximumLength', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'arrayMaximumLength', message: overrides.successMessage, parameters }],
            };
        });
    }

    // Validator - exactLength
    // Ensures array has exactly the specified number of items. Templates
    // may use `{value}` and `{length}` slots.
    exactLength(length: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'length'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const arrayValue = value as unknown[];
            const parameters = { value: arrayValue.length, length };
            if(arrayValue.length !== length) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'arrayExactLength', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'arrayExactLength', message: overrides.successMessage, parameters }],
            };
        });
    }

    // Validator - notEmpty
    // Ensures array has at least one item.
    notEmpty(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const arrayValue = value as unknown[];
            const parameters = { value: arrayValue.length };
            if(arrayValue.length === 0) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'arrayNotEmpty', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'arrayNotEmpty', message: overrides.successMessage, parameters }],
            };
        });
    }
}
