// Dependencies - Nexus
import { BaseSchema, type OptionalSchema, type SchemaOutputType } from '@nexus/source/validation/BaseSchema';
import { type GuardType, isObjectRecord } from '@nexus/source/validation/Guard';
import type { SchemaValidationResultInterface } from '@nexus/source/validation/Schema';
import { SchemaParseError } from '@nexus/source/validation/SchemaParseError';

// Type - ObjectShape
// Shape definition for object schemas - a record of field names to their schemas
export type ObjectShapeType = Record<string, BaseSchema<unknown>>;

// One object type rather than the intersection of two, so a hover or an error shows the fields themselves
type FlattenedObjectType<ObjectType> = { [Key in keyof ObjectType]: ObjectType[Key] };

/*
 * The object a shape of schemas describes: a key whose schema admits undefined (an `.optional()` one, or
 * `Schema.unknown()`) is an optional key (`key?:`), because a JSON object says "absent" by leaving the key out,
 * and every other key is required. Its keys are the
 * shape's keys, so generic code over any shape names them as `keyof Shape`, which the compiler can follow,
 * rather than through this type's key remapping, which it cannot.
 */
export type ObjectSchemaOutputType<Shape extends ObjectShapeType> = FlattenedObjectType<
    {
        [Key in keyof Shape as undefined extends SchemaOutputType<Shape[Key]> ? never : Key]: SchemaOutputType<
            Shape[Key]
        >;
    } & {
        [Key in keyof Shape as undefined extends SchemaOutputType<Shape[Key]> ? Key : never]?: SchemaOutputType<
            Shape[Key]
        >;
    }
>;

// The shape `partial()` returns: every field's schema made optional
export type PartialObjectShapeType<Shape extends ObjectShapeType> = {
    [Key in keyof Shape]: OptionalSchema<Shape[Key]>;
};

// Class - ObjectSchema
// Schema for validating objects with per-property validation
export class ObjectSchema<T extends ObjectShapeType> extends BaseSchema<
    ObjectSchemaOutputType<T>,
    ObjectSchemaOutputType<T>
> {
    public shape: T;
    // Whether keys the shape does not list are refused (see exact). Off by default.
    protected isExact = false;

    constructor(shape: T) {
        super();
        this.shape = shape;
    }

    // The keys of value this shape does not list, in their order. Only own properties count, as in checkStructure.
    private unexpectedKeys(value: Record<string, unknown>): string[] {
        return Object.keys(value).filter((key) => !Object.hasOwn(this.shape, key));
    }

    parse(value: unknown): ObjectSchemaOutputType<T> {
        if(typeof value !== 'object' || value === null || Array.isArray(value)) {
            throw new SchemaParseError('Not an object');
        }
        return value as ObjectSchemaOutputType<T>;
    }

    readonly typeName = 'object';

    /*
     * An object whose every listed property passes its schema's check, an absent key read as undefined.
     * Properties the shape does not list are allowed and left out of the type, the way an API response
     * carries fields a caller never reads, unless the schema is exact. Only own properties are read, so a
     * key such as `constructor` is never satisfied by `Object.prototype`. The fields and their guards are
     * listed once, as the guard is made, so a check walks a plain list and allocates nothing for a value
     * that passes.
     */
    protected override structureGuard(): GuardType<ObjectSchemaOutputType<T>> {
        const fields = Object.entries(this.shape).map(function([key, fieldSchema]) {
            return { key, check: fieldSchema.check };
        });
        return (value: unknown): value is ObjectSchemaOutputType<T> => {
            if(!isObjectRecord(value)) {
                return false;
            }
            if(this.isExact && this.unexpectedKeys(value).length > 0) {
                return false;
            }
            for(const field of fields) {
                if(!field.check(Object.hasOwn(value, field.key) ? value[field.key] : undefined)) {
                    return false;
                }
            }
            return true;
        };
    }

    // Override validate to handle per-property validation
    override async validate(
        value: unknown,
        path: string[] = [],
    ): Promise<SchemaValidationResultInterface<ObjectSchemaOutputType<T>>> {
        const result: SchemaValidationResultInterface<ObjectSchemaOutputType<T>> = {
            valid: true,
            value: {} as ObjectSchemaOutputType<T>,
            errors: [],
            successes: [],
        };

        // Type check
        try {
            result.value = this.parse(value);
        }
        catch(error) {
            if(!(error instanceof SchemaParseError)) {
                throw error;
            }
            const receivedType = typeof value;
            result.valid = false;
            result.errors.push({
                path,
                identifier: 'invalidType',
                parameters: { typeName: 'object', receivedType },
            });
            return result;
        }

        /*
         * An exact schema is checked, not validated. Naming a stray key in validate's errors needs an
         * identifier with copy in every locale, and the wire bodies exact() is for are checked, never
         * rendered. Throwing keeps validate from quietly accepting a key exact() refuses.
         */
        if(this.isExact) {
            throw new Error('An exact object schema is checked with check(), not validated with validate()');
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
                return { key, propertyResult: await schema.validate(valueObject[key], [...path, key]) };
            }),
        );
        for(const validatedProperty of validatedProperties) {
            outputObject[validatedProperty.key] = validatedProperty.propertyResult.value;
        }

        // Run object-level validators if any were added, on the validated output, concurrently, for the
        // same reasons as BaseSchema.validate.
        const validatorResults = await Promise.all(
            this.validators.map((schemaValidator) => Promise.resolve(schemaValidator.validator(outputObject, path))),
        );

        // Merge the property results and then the validator results, each in order, so errors and
        // successes are listed exactly as the one-at-a-time loops listed them.
        result.value = outputObject as ObjectSchemaOutputType<T>;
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
    getDefaults(): Partial<ObjectSchemaOutputType<T>> {
        const defaults: Record<string, unknown> = {};

        for(const [key, fieldSchema] of Object.entries(this.shape)) {
            const defaultValue = fieldSchema.getDefault();
            if(defaultValue !== undefined) {
                defaults[key] = defaultValue;
            }
        }

        return defaults as Partial<ObjectSchemaOutputType<T>>;
    }

    // Method - merge
    // Returns a new ObjectSchema with the additional fields merged on top (overrides existing fields)
    // Accepts either an ObjectSchema or an ObjectShape directly
    merge<U extends ObjectShapeType>(schemaOrShape: ObjectSchema<U> | U): ObjectSchema<T & U> {
        const additionalShape = schemaOrShape instanceof ObjectSchema ? schemaOrShape.shape : schemaOrShape;
        return new ObjectSchema({ ...this.shape, ...additionalShape } as T & U);
    }

    /*
     * Method - exact
     * A copy whose check refuses an object holding any key the shape does not list. For a message whose
     * fields are a contract both sides keep, such as a body another service marshals, where a stray key
     * means the two sides disagree and should not pass quietly. It is for check only: validate on an exact
     * schema throws (see validate). merge and partial build new schemas, so call exact last.
     */
    exact(): this {
        const next = this.copy();
        next.isExact = true;
        return next;
    }

    /*
     * Method - partial
     * A new object schema whose every field is optional, for a shape where any key may be absent, such as a
     * vendor's error envelope. Says it once instead of on every field.
     */
    partial(): ObjectSchema<PartialObjectShapeType<T>> {
        const partialShape: ObjectShapeType = {};
        for(const [key, fieldSchema] of Object.entries(this.shape)) {
            partialShape[key] = fieldSchema.optional();
        }
        // Built key by key from this shape with each field made optional, which is what the type says
        return new ObjectSchema(partialShape as PartialObjectShapeType<T>);
    }
}
