// Dependencies - Types
import type { SchemaValidationResultInterface } from '@nexus/source/validation/schema/Schema';

// Dependencies - Local Components
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';

// Type - ObjectShape
// Shape definition for object schemas - a record of field names to their schemas
export type ObjectShapeType = Record<string, BaseSchema<unknown>>;

// Class - ObjectSchema
// Schema for validating objects with per-property validation
export class ObjectSchema<T extends ObjectShapeType> extends BaseSchema<
    { [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never },
    { [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never }
> {
    constructor(public shape: T) {
        super();
    }

    parse(value: unknown): { [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never } {
        if(typeof value !== 'object' || value === null || Array.isArray(value)) {
            throw new Error('Not an object');
        }
        return value as { [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never };
    }

    get typeName(): string {
        return 'object';
    }

    // Override validate to handle per-property validation
    async validate(
        value: unknown,
        path: string[] = [],
    ): Promise<
        SchemaValidationResultInterface<{ [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never }>
    > {
        const result: SchemaValidationResultInterface<{
            [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never;
        }> = {
            valid: true,
            value: {} as { [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never },
            errors: [],
            successes: [],
        };

        // Handle optional fields
        if(this.isOptionalValue && (value === undefined || value === null)) {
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
                parameters: { typeName: 'object', receivedType },
            });
            return result;
        }

        const valueObject = value as Record<string, unknown>;
        const outputObject: Record<string, unknown> = {};

        // Validate each property defined in the shape
        for(const [key, schema] of Object.entries(this.shape)) {
            const propertyValue = valueObject[key];
            const propertyResult = await schema.validate(propertyValue, [...path, key]);

            if(!propertyResult.valid) {
                result.valid = false;
            }

            result.errors.push(...propertyResult.errors);
            result.successes.push(...propertyResult.successes);

            outputObject[key] = propertyResult.value;
        }

        result.value = outputObject as { [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never };

        // Run object-level validators if any were added
        for(const validator of this.validators) {
            const validatorResult = await validator(result.value, path);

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

    // Method - getDefaults
    // Returns an object with default values for all fields in the schema
    getDefaults(): Partial<{ [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never }> {
        const defaults: Record<string, unknown> = {};

        for(const [key, fieldSchema] of Object.entries(this.shape)) {
            const defaultValue = fieldSchema.getDefault();
            if(defaultValue !== undefined) {
                defaults[key] = defaultValue;
            }
        }

        return defaults as Partial<{ [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never }>;
    }

    // Method - merge
    // Returns a new ObjectSchema with the additional fields merged on top (overrides existing fields)
    // Accepts either an ObjectSchema or an ObjectShape directly
    merge<U extends ObjectShapeType>(schemaOrShape: ObjectSchema<U> | U): ObjectSchema<T & U> {
        const additionalShape = schemaOrShape instanceof ObjectSchema ? schemaOrShape.shape : schemaOrShape;
        return new ObjectSchema({ ...this.shape, ...additionalShape } as T & U);
    }
}
