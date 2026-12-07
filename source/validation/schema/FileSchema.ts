// Dependencies - Nexus
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import { normalizeValidatorMessageOverrides } from '@nexus/source/validation/schema/NormalizeValidatorMessageOverrides';
import type { ValidatorMessageOverridesArgumentType } from '@nexus/source/validation/schema/Schema';
import { SchemaParseError } from '@nexus/source/validation/schema/SchemaParseError';

// Class - FileSchema
// Schema for validating File objects with MIME type and size constraints
export class FileSchema extends BaseSchema<File, File> {
    private mimeTypesValue?: string[];
    private maximumSizeInBytesValue?: number;
    private minimumSizeInBytesValue?: number;

    parse(value: unknown): File {
        if(!(value instanceof File)) {
            throw new SchemaParseError('Not a File.');
        }
        return value;
    }

    readonly typeName = 'file';

    // Getter - allowedMimeTypes
    // Returns the array of allowed MIME types if mimeType() was called
    get allowedMimeTypes(): string[] | undefined {
        return this.mimeTypesValue;
    }

    // Getter - allowedMaximumSizeInBytes
    // Returns the maximum file size in bytes if maximumSizeInBytes() was called
    get allowedMaximumSizeInBytes(): number | undefined {
        return this.maximumSizeInBytesValue;
    }

    // Getter - allowedMinimumSizeInBytes
    // Returns the minimum file size in bytes if minimumSizeInBytes() was called
    get allowedMinimumSizeInBytes(): number | undefined {
        return this.minimumSizeInBytesValue;
    }

    // Validator - mimeType
    // Ensures file MIME type is one of the allowed types. Templates may use
    // `{value}` (the file's MIME type), `{allowedTypes}`, and
    // `{allowedTypesText}` slots.
    mimeType(
        allowedTypes: string[],
        messages?: ValidatorMessageOverridesArgumentType<'value' | 'allowedTypes' | 'allowedTypesText'>,
    ): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        const next = this.withValidator(function(value: unknown, path) {
            const fileValue = value as File;
            const allowedTypesText = allowedTypes.join(', ');
            const parameters = { value: fileValue.type, allowedTypes, allowedTypesText };
            if(!allowedTypes.includes(fileValue.type)) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'mimeType', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'mimeType', message: overrides.successMessage, parameters }],
            };
        });
        // The bound is kept on the new schema, which the form's file input reads
        next.mimeTypesValue = allowedTypes;
        return next;
    }

    // Validator - maximumSizeInBytes
    // Ensures file size does not exceed the specified number of bytes.
    // Templates may use `{value}` (the file's size in bytes) and `{bytes}`
    // slots.
    maximumSizeInBytes(bytes: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'bytes'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        const next = this.withValidator(function(value: unknown, path) {
            const fileValue = value as File;
            const parameters = { value: fileValue.size, bytes };
            if(fileValue.size > bytes) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'maximumSizeInBytes', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'maximumSizeInBytes', message: overrides.successMessage, parameters }],
            };
        });
        // The bound is kept on the new schema, which the form's file input reads
        next.maximumSizeInBytesValue = bytes;
        return next;
    }

    // Validator - minimumSizeInBytes
    // Ensures file size is at least the specified number of bytes. Templates
    // may use `{value}` and `{bytes}` slots.
    minimumSizeInBytes(bytes: number, messages?: ValidatorMessageOverridesArgumentType<'value' | 'bytes'>): this {
        const overrides = normalizeValidatorMessageOverrides(messages);
        const next = this.withValidator(function(value: unknown, path) {
            const fileValue = value as File;
            const parameters = { value: fileValue.size, bytes };
            if(fileValue.size < bytes) {
                return {
                    valid: false,
                    errors: [{ path, identifier: 'minimumSizeInBytes', message: overrides.errorMessage, parameters }],
                    successes: [],
                };
            }
            return {
                valid: true,
                errors: [],
                successes: [{ path, identifier: 'minimumSizeInBytes', message: overrides.successMessage, parameters }],
            };
        });
        // The bound is kept on the new schema, which the form's file input reads
        next.minimumSizeInBytesValue = bytes;
        return next;
    }
}
