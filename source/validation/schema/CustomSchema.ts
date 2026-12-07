// Dependencies - Nexus
import type { GuardType } from '@nexus/source/validation/Guard';
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import { SchemaParseError } from '@nexus/source/validation/schema/SchemaParseError';

/*
 * Class - CustomSchema
 * Schema for a value only a guard of its own can recognize, such as a SQLite blob (`instanceof Uint8Array`):
 * `Schema.custom(isSqliteBlob)`. Its type is the guard's, so it composes into object and array schemas like
 * any other.
 */
export class CustomSchema<TValue> extends BaseSchema<TValue> {
    constructor(
        readonly guard: GuardType<TValue>,
        readonly typeName = 'custom',
    ) {
        super();
    }

    parse(value: unknown): TValue {
        if(!this.guard(value)) {
            throw new SchemaParseError(`Not a ${this.typeName}`);
        }
        return value;
    }
}
