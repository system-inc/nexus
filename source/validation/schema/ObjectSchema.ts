// Dependencies - Nexus
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import type { SchemaValidationResultInterface } from '@nexus/source/validation/schema/Schema';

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

    readonly typeName = 'object';

    // Override validate to handle per-property validation
    override async validate(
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

        /*
         * Validate every property defined in the shape concurrently. Each property's schema reads only
         * that property's raw input value, never another property's validated output (object-level
         * validators, which see the whole output, run after this), so the properties are independent.
         * The results are walked in shape order below, keeping errors, successes and the output's key
         * order as they were.
         */
        const validatedProperties = await Promise.all(
            Object.entries(this.shape).map(async function([key, schema]) {
                return { key: key, propertyResult: await schema.validate(valueObject[key], [...path, key]) };
            }),
        );
        for(const validatedProperty of validatedProperties) {
            outputObject[validatedProperty.key] = validatedProperty.propertyResult.value;
        }

        // Run object-level validators if any were added, on the validated output, concurrently, for the
        // same reasons as BaseSchema.validate.
        const validatorResults = await Promise.all(
            this.validators.map((validator) => Promise.resolve(validator(outputObject, path))),
        );

        // Merge the property results and then the validator results, each in order, so errors and
        // successes are listed exactly as the one-at-a-time loops listed them.
        result.value = outputObject as { [K in keyof T]: T[K] extends BaseSchema<unknown, infer O> ? O : never };
        for(const validatedProperty of validatedProperties) {
            if(!validatedProperty.propertyResult.valid) {
                result.valid = false;
            }

            result.errors.push(...validatedProperty.propertyResult.errors);
            result.successes.push(...validatedProperty.propertyResult.successes);
        }
        for(const validatorResult of validatorResults) {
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
