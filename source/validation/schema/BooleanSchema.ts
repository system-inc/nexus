// Dependencies - Nexus
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/schema/NormalizeValidatorMessageOverrides';
import type { ValidatorMessageOverridesArgumentType } from '@nexus/source/validation/schema/Schema';

// Class - BooleanSchema
// Schema for validating boolean values
export class BooleanSchema extends BaseSchema<boolean, boolean> {
    parse(value: unknown): boolean {
        if(typeof value !== 'boolean') {
            throw new Error('Not a boolean');
        }
        return value;
    }

    readonly typeName = 'boolean';

    // Validator - isTrue
    // Ensures the value is true.
    isTrue(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('isTrue', function(value: unknown, path) {
            const booleanValue = value as boolean;
            const parameters = { value: booleanValue };
            if(!booleanValue) {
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
        this.addValidator('isFalse', function(value: unknown, path) {
            const booleanValue = value as boolean;
            const parameters = { value: booleanValue };
            if(booleanValue) {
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
