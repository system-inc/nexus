// Dependencies - Types
import type { ValidatorMessageOverridesArgumentType } from '@nexus/source/utilities/schema/Schema';

// Dependencies - Local Components
import { normalizeValidatorMessageOverrides } from '@nexus/source/utilities/schema/Schema';
import { BaseSchema } from '@nexus/source/utilities/schema/schemas/BaseSchema';

// Class - NumberSchema
// Schema for validating number values with various number-specific validators
export class NumberSchema extends BaseSchema<number, number> {
    parse(value: unknown): number {
        if(typeof value !== 'number' || isNaN(value)) {
            throw new Error('Not a number');
        }
        return value;
    }

    get typeName(): string {
        return 'number';
    }

    // Validator - minimum
    // Ensures number is at least the specified value. Templates may use
    // `{value}` and `{minimumValue}` slots.
    minimum(minimumValue: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'minimumValue'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('minimum', function (value: unknown, path) {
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
        return this;
    }

    // Validator - maximum
    // Ensures number is at most the specified value. Templates may use
    // `{value}` and `{maximumValue}` slots.
    maximum(maximumValue: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'maximumValue'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('maximum', function (value: unknown, path) {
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
        return this;
    }

    // Validator - integer
    // Ensures number is an integer (no decimal places).
    integer(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('integer', function (value: unknown, path) {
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
        return this;
    }

    // Validator - positive
    // Ensures number is greater than zero.
    positive(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('positive', function (value: unknown, path) {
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
        return this;
    }

    // Validator - negative
    // Ensures number is less than zero.
    negative(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('negative', function (value: unknown, path) {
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
        return this;
    }
}
