// Dependencies - Nexus
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/schema/NormalizeValidatorMessageOverrides';
import type {
    SchemaValidationResultInterface,
    ValidatorMessageOverridesArgumentType,
} from '@nexus/source/validation/schema/Schema';

// Class - ArraySchema
// Schema for validating arrays with item-level validation
export class ArraySchema<TItem> extends BaseSchema<TItem[], TItem[]> {
    constructor(private itemSchemaValue: BaseSchema<TItem>) {
        super();
    }

    parse(value: unknown): TItem[] {
        if(!Array.isArray(value)) {
            throw new Error('Not an array.');
        }
        return value as TItem[];
    }

    readonly typeName = 'array';

    override get typeDefault(): TItem[] {
        return [];
    }

    /*
     * An empty array counts as "empty" — so .optional() skips validation and a
     * required array rejects it. This unifies the required/optional semantics for
     * containers with primitives: .optional() always means "missing or empty is OK."
     * For nested arrays (like a CheckboxGrid storing number[][]), empty also means
     * every row is empty, so a [[]] form value is not empty (one non-undefined row).
     */
    protected override isEmpty(value: unknown): boolean {
        return value === undefined || value === null || (Array.isArray(value) && value.length === 0);
    }

    // Getter - itemSchema
    // Returns the schema used for validating array items
    get itemSchema(): BaseSchema<TItem> {
        return this.itemSchemaValue;
    }

    // Override validate to handle per-item validation
    override async validate(value: unknown, path: string[] = []): Promise<SchemaValidationResultInterface<TItem[]>> {
        const result: SchemaValidationResultInterface<TItem[]> = {
            valid: true,
            value: [] as TItem[],
            errors: [],
            successes: [],
        };

        // Handle optional fields — empty array counts as "not provided" (same isEmpty rule
        // used by BaseSchema; kept in sync here because ArraySchema overrides validate).
        if(this.isOptionalValue && this.isEmpty(value)) {
            return result;
        }

        // Required validation — empty array fails (matches BaseSchema's unified rule).
        if(!this.isOptionalValue && this.isEmpty(value)) {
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
        catch {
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
        const validatedArray = itemResults.map((itemResult) => itemResult.value);

        // Run array-level validators (like minimumLength, maximumLength) on the validated array
        // concurrently, for the same reasons as BaseSchema.validate.
        const validatorResults = await Promise.all(
            this.validators.map((validator) => Promise.resolve(validator(validatedArray, path))),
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
        this.addValidator('minimumLength', function(value: unknown, path) {
            const arrayValue = value as TItem[];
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
        return this;
    }

    // Validator - maximumLength
    // Ensures array has at most the specified number of items. Templates
    // may use `{value}` and `{length}` slots.
    maximumLength(length: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'length'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('maximumLength', function(value: unknown, path) {
            const arrayValue = value as TItem[];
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
        return this;
    }

    // Validator - exactLength
    // Ensures array has exactly the specified number of items. Templates
    // may use `{value}` and `{length}` slots.
    exactLength(length: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'length'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('exactLength', function(value: unknown, path) {
            const arrayValue = value as TItem[];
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
        return this;
    }

    // Validator - notEmpty
    // Ensures array has at least one item.
    notEmpty(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('notEmpty', function(value: unknown, path) {
            const arrayValue = value as TItem[];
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
        return this;
    }
}
