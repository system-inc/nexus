// Dependencies - Nexus
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/schema/NormalizeValidatorMessageOverrides';
import type { ValidatorMessageOverridesArgumentType } from '@nexus/source/validation/schema/Schema';
import { SchemaParseError } from '@nexus/source/validation/schema/SchemaParseError';

// Class - NumberSchema
// Schema for validating number values with various number-specific validators
export class NumberSchema extends BaseSchema<number, number> {
    parse(value: unknown): number {
        if(typeof value !== 'number' || isNaN(value)) {
            throw new SchemaParseError('Not a number');
        }
        return value;
    }

    readonly typeName = 'number';

    // Validator - minimum
    // Ensures number is at least the specified value. Templates may use
    // `{value}` and `{minimumValue}` slots.
    minimum(minimumValue: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'minimumValue'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const numberValue = value as number;
            const parameters = { value: numberValue, minimumValue };
            if(numberValue < minimumValue) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'numberMinimum', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'numberMinimum', message: overrides.successMessage, parameters }],
            };
        });
    }

    // Validator - maximum
    // Ensures number is at most the specified value. Templates may use
    // `{value}` and `{maximumValue}` slots.
    maximum(maximumValue: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'maximumValue'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const numberValue = value as number;
            const parameters = { value: numberValue, maximumValue };
            if(numberValue > maximumValue) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'numberMaximum', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'numberMaximum', message: overrides.successMessage, parameters }],
            };
        });
    }

    // Validator - integer
    // Ensures number is an integer (no decimal places).
    integer(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const numberValue = value as number;
            const parameters = { value: numberValue };
            if(!Number.isInteger(numberValue)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'integer', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'integer', message: overrides.successMessage, parameters }],
            };
        });
    }

    // Validator - positive
    // Ensures number is greater than zero.
    positive(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const numberValue = value as number;
            const parameters = { value: numberValue };
            if(numberValue <= 0) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'positive', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'positive', message: overrides.successMessage, parameters }],
            };
        });
    }

    // Validator - negative
    // Ensures number is less than zero.
    negative(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const numberValue = value as number;
            const parameters = { value: numberValue };
            if(numberValue >= 0) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'negative', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'negative', message: overrides.successMessage, parameters }],
            };
        });
    }
}
