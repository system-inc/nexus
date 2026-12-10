// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';
import { BaseSchema } from '@nexus/source/validation/BaseSchema';
import type { ValidatorMessageOverridesArgumentType } from '@nexus/source/validation/Schema';
import { isEmailAddress, isUsername } from '@nexus/source/validation/StringForm';
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/schema/NormalizeValidatorMessageOverrides';
import { SchemaParseError } from '@nexus/source/validation/schema/SchemaParseError';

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
            throw new SchemaParseError('Not a string');
        }
        return value;
    }

    readonly typeName = 'string';

    override get typeDefault(): string {
        return '';
    }

    // An empty string counts as "empty" — so .optional() skips validation and a
    // required string rejects it. Matches the type default: '' means "not provided."
    override isEmptyInput(value: unknown): boolean {
        return value === undefined || value === null || value === '';
    }

    // Validator - minimumLength
    // Ensures string has at least the specified number of characters.
    // Templates may use `{value}` and `{length}` slots.
    minimumLength(length: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'length'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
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
    }

    // Validator - maximumLength
    // Ensures string has at most the specified number of characters.
    // Templates may use `{value}` and `{length}` slots.
    maximumLength(length: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'length'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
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
    }

    // Validator - emailAddress
    // Validates that the string is a valid email address format. Templates
    // may use `{value}` slot.
    emailAddress(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue };
            if(!isEmailAddress(stringValue)) {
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
    }

    // Validator - username
    // Validates username format: 3-32 chars, letters/numbers/underscores,
    // single internal period.
    username(currentUsername?: string): this {
        // Username must meet length requirements
        return this.minimumLength(3)
            .maximumLength(32)
            .withValidator(function(value: unknown, path) {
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

                if(!isUsername(stringValue)) {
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
    }

    // Validator - password
    // Validates password strength: 8-128 chars, uppercase, number, special character
    password(): this {
        return (
            this.minimumLength(8)
                .maximumLength(128)
                // Check for uppercase letter
                .withValidator(function(value: unknown, path) {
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
                })
                // Check for number
                .withValidator(function(value: unknown, path) {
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
                })
                // Check for special character
                .withValidator(function(value: unknown, path) {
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
                })
        );
    }

    /*
     * Validator - uniqueness (Asynchronous)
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
        return this.withValidator(async function(value: unknown, path) {
            const stringValue = value as string;
            const parameters = { value: stringValue };

            // Skip validation if skip function returns true
            if(skipFunction && skipFunction(stringValue)) {
                return { valid: true, errors: [], successes: [] };
            }

            let outcome: UniquenessOutcomeType;
            try {
                outcome = await checkFunction(stringValue);
            }
            catch(error) {
                // A check that couldn't be asked, a server out of reach, reads as a failed check the form can show,
                // and the reason goes to the console for whoever looks; a bug in the check goes on up.
                rethrowIfBug(error);
                StandardError.writeLine(`The uniqueness check could not be asked: ${errorMessage(error)}`);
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
        }, true);
    }

    // Validator - notEmpty
    // Ensures string is not empty (has at least one character).
    notEmpty(messages?: ValidatorMessageOverridesArgumentType<'value'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        return this.withValidator(function(value: unknown, path) {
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
    }
}
