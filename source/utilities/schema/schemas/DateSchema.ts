// Dependencies - Types
import type { ValidatorMessageOverridesArgumentType } from '@nexus/source/utilities/schema/Schema';

// Dependencies - Local Components
import { normalizeValidatorMessageOverrides } from '@nexus/source/utilities/schema/Schema';
import { BaseSchema } from '@nexus/source/utilities/schema/schemas/BaseSchema';

// Class - DateSchema
// Schema for validating Date values with date-specific validators
export class DateSchema extends BaseSchema<Date, Date> {
    parse(value: unknown): Date {
        if(value instanceof Date && !isNaN(value.getTime())) {
            return value;
        }
        // Also accept ISO date strings and convert to Date
        if(typeof value === 'string') {
            const parsed = new Date(value);
            if(!isNaN(parsed.getTime())) {
                return parsed;
            }
        }
        throw new Error('Not a valid date');
    }

    get typeName(): string {
        return 'date';
    }

    // Validator - minimum
    // Ensures date is at or after the specified date. Templates may use
    // `{value}` and `{minimumDate}` slots.
    minimum(minimumDate: Date, messages?: ValidatorMessageOverridesArgumentType<'value' | 'minimumDate'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('minimum', function (value: unknown, path) {
            const dateValue = value as Date;
            const parameters = { value: dateValue, minimumDate };
            if(dateValue.getTime() < minimumDate.getTime()) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'dateMinimum', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'dateMinimum', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }

    // Validator - maximum
    // Ensures date is at or before the specified date. Templates may use
    // `{value}` and `{maximumDate}` slots.
    maximum(maximumDate: Date, messages?: ValidatorMessageOverridesArgumentType<'value' | 'maximumDate'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('maximum', function (value: unknown, path) {
            const dateValue = value as Date;
            const parameters = { value: dateValue, maximumDate };
            if(dateValue.getTime() > maximumDate.getTime()) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'dateMaximum', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'dateMaximum', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }

    // Validator - past
    // Ensures date is in the past.
    past(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('past', function (value: unknown, path) {
            const dateValue = value as Date;
            const parameters = { value: dateValue };
            if(dateValue.getTime() >= Date.now()) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'past', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'past', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }

    // Validator - future
    // Ensures date is in the future.
    future(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('future', function (value: unknown, path) {
            const dateValue = value as Date;
            const parameters = { value: dateValue };
            if(dateValue.getTime() <= Date.now()) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'future', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'future', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }
}
