// Dependencies - Nexus
import { currentClock } from '@nexus/source/time/Clock';
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/schema/NormalizeValidatorMessageOverrides';
import type { ValidatorMessageOverridesArgumentType } from '@nexus/source/validation/schema/Schema';
import { SchemaParseError } from '@nexus/source/validation/schema/SchemaParseError';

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
        throw new SchemaParseError('Not a valid date');
    }

    readonly typeName = 'date';

    // A valid Date instance only. parse turns a form's ISO string into a Date, but a check narrows rather than
    // converts, and a string is not a Date: a date in JSON is a string, checked with Schema.string().
    protected override checkStructure(value: unknown): boolean {
        return value instanceof Date && !isNaN(value.getTime());
    }

    // Validator - minimum
    // Ensures date is at or after the specified date. Templates may use
    // `{value}` and `{minimumDate}` slots.
    minimum(minimumDate: Date, messages?: ValidatorMessageOverridesArgumentType<'value' | 'minimumDate'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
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
    }

    // Validator - maximum
    // Ensures date is at or before the specified date. Templates may use
    // `{value}` and `{maximumDate}` slots.
    maximum(maximumDate: Date, messages?: ValidatorMessageOverridesArgumentType<'value' | 'maximumDate'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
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
    }

    // Validator - past
    // Ensures date is in the past, as the clock in effect reads now.
    past(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const dateValue = value as Date;
            const parameters = { value: dateValue };
            if(dateValue.getTime() >= currentClock().nowInMilliseconds()) {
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
    }

    // Validator - future
    // Ensures date is in the future, as the clock in effect reads now.
    future(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const dateValue = value as Date;
            const parameters = { value: dateValue };
            if(dateValue.getTime() <= currentClock().nowInMilliseconds()) {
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
    }
}
