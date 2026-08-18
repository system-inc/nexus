// Dependencies - Types
import type { ValidatorMessageOverridesArgumentType } from '@nexus/source/utilities/schema/Schema';

// Dependencies - Local Components
import { normalizeValidatorMessageOverrides } from '@nexus/source/utilities/schema/Schema';
import { BaseSchema } from '@nexus/source/utilities/schema/schemas/BaseSchema';

// Class - BooleanSchema
// Schema for validating boolean values
export class BooleanSchema extends BaseSchema<boolean, boolean> {
    parse(value: unknown): boolean {
        if(typeof value !== 'boolean') {
            throw new Error('Not a boolean');
        }
        return value;
    }

    get typeName(): string {
        return 'boolean';
    }

    // Validator - isTrue
    // Ensures the value is true.
    isTrue(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('isTrue', function (value: unknown, path) {
            const booleanValue = value as boolean;
            const parameters = { value: booleanValue };
            if(booleanValue !== true) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'isTrue', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'isTrue', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }

    // Validator - isFalse
    // Ensures the value is false.
    isFalse(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('isFalse', function (value: unknown, path) {
            const booleanValue = value as boolean;
            const parameters = { value: booleanValue };
            if(booleanValue !== false) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'isFalse', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'isFalse', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }
}
