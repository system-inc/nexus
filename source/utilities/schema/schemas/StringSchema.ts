// Dependencies - Types
import type { ValidatorMessageOverridesArgumentType } from '@nexus/source/utilities/schema/Schema';

// Dependencies - Local Components
import { normalizeValidatorMessageOverrides } from '@nexus/source/utilities/schema/Schema';
import { isValidEmailAddress, isValidUsername } from '@nexus/source/utilities/schema/validators/StringValidators';
import { BaseSchema } from '@nexus/source/utilities/schema/schemas/BaseSchema';

/*
 * Type - UniquenessOutcome
 * The four answers a remote uniqueness authority can give about a value.
 * Deliberately its own vocabulary rather than a re-export of any API's enum,
 * so a caller adapts their transport's response into these four words at the
 * boundary and the schema core never learns what that transport was.
 * `Invalid` means the authority rejected the value's shape; `Forbidden` means
 * the shape was fine but the value is reserved.
 */
export type UniquenessOutcomeType = 'Available' | 'Taken' | 'Forbidden' | 'Invalid';

/*
 * Class - StringSchema
 * Schema for validating string values with various string-specific validators.
 * Narrowing to literal unions (e.g. `Schema.string().in(['cron', 'interval'])`)
 * is handled generically by `BaseSchema.in`'s narrowing overload — no
 * per-subclass override needed.
 */
export class StringSchema extends BaseSchema<string, string> {
    parse(value: unknown): string {
        if(typeof value !== 'string') {
            throw new Error('Not a string');
        }
        return value;
    }

    get typeName(): string {
        return 'string';
    }

    get typeDefault(): string {
        return '';
    }

    // An empty string counts as "empty" — so .optional() skips validation and a
    // required string rejects it. Matches the type default: '' means "not provided."
    protected override isEmpty(value: unknown): boolean {
        return value === undefined || value === null || value === '';
    }

    // Validator - minimumLength
    // Ensures string has at least the specified number of characters.
    // Templates may use `{value}` and `{length}` slots.
    minimumLength(length: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'length'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('minimumLength', function (value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue, length };
            if(stringValue.length < length) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'stringMinimumLength', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'stringMinimumLength', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }

    // Validator - maximumLength
    // Ensures string has at most the specified number of characters.
    // Templates may use `{value}` and `{length}` slots.
    maximumLength(length: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'length'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('maximumLength', function (value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue, length };
            if(stringValue.length > length) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'stringMaximumLength', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'stringMaximumLength', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }

    // Validator - emailAddress
    // Validates that the string is a valid email address format. Templates
    // may use `{value}` slot.
    emailAddress(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('emailAddress', function (value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue };
            if(!isValidEmailAddress(stringValue)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'emailAddress', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'emailAddress', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }

    // Validator - username
    // Validates username format: 3-32 chars, letters/numbers/underscores,
    // single internal period.
    username(currentUsername?: string): this {
        // Username must meet length requirements
        this.minimumLength(3);
        this.maximumLength(32);

        this.addValidator('username', function (value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue };
            // If this is the current username, only show that message
            if(currentUsername && stringValue === currentUsername) {
                return {
                    valid: true,
                    errors: [],
                    successes: [{ path, identifier: 'currentUsername', parameters }],
                };
            }

            if(!isValidUsername(stringValue)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'username', parameters }],
                    successes: [],
                };
            }

            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'username', parameters }],
            };
        });

        return this;
    }

    // Validator - password
    // Validates password strength: 8-128 chars, uppercase, number, special character
    password(): this {
        this.minimumLength(8);
        this.maximumLength(128);

        // Check for uppercase letter
        this.addValidator('passwordUppercase', function (value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue };
            if(!/[A-Z]/.test(stringValue)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'passwordUppercase', parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'passwordUppercase', parameters }],
            };
        });

        // Check for number
        this.addValidator('passwordNumber', function (value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue };
            if(!/[0-9]/.test(stringValue)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'passwordNumber', parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'passwordNumber', parameters }],
            };
        });

        // Check for special character
        this.addValidator('passwordSpecial', function (value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue };
            if(!/[^a-zA-Z0-9]/.test(stringValue)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'passwordSpecial', parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'passwordSpecial', parameters }],
            };
        });

        return this;
    }

    /*
     * Validator - uniqueness (Async)
     * Checks the value against a remote authority — "is this username
     * already taken?" — without knowing anything about how that authority
     * is reached. The caller supplies `checkFunction`, which performs the
     * lookup however it likes (GraphQL, REST, a local set in a test) and
     * returns one of four outcomes. This schema owns the skip rule, the
     * failure fallback, and the emitted result shape.
     *
     * The transport stays outside on purpose: a network client is the one
     * dependency that would pin this class to a single runtime, and the
     * class is otherwise portable. See Structure's `graphQlValidate`
     * extension for the GraphQL binding built on top of this.
     */
    uniqueness(
        checkFunction: (value: string) => Promise<UniquenessOutcomeType>,
        skipFunction?: (value: string) => boolean,
    ): this {
        this.addValidator('uniqueness', async function (value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue };

            // Skip validation if skip function returns true
            if(skipFunction && skipFunction(stringValue)) {
                return { valid: true, errors: [], successes: [] };
            }

            let outcome: UniquenessOutcomeType;
            try {
                outcome = await checkFunction(stringValue);
            } catch {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'uniquenessCheckFailed', parameters }],
                    successes: [],
                };
            }

            if(outcome === 'Available') {
                return {
                    valid: true,
                    errors: [],
                    successes: [{ path, identifier: 'available', parameters }],
                };
            }
            else if(outcome === 'Taken') {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'taken', parameters }],
                    successes: [],
                };
            }
            else if(outcome === 'Forbidden') {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'forbidden', parameters }],
                    successes: [],
                };
            }
            else if(outcome === 'Invalid') {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'invalid', parameters }],
                    successes: [],
                };
            }

            // An outcome the caller could not classify is not a failure.
            return { valid: true, errors: [], successes: [] };
        });

        return this;
    }

    // Validator - notEmpty
    // Ensures string is not empty (has at least one character).
    notEmpty(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        this.addValidator('notEmpty', function (value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue };
            if(stringValue.length === 0) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'stringNotEmpty', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'stringNotEmpty', message: overrides.successMessage, parameters }],
            };
        });
        return this;
    }
}
