// Dependencies - Nexus
import { BaseSchema } from '@nexus/source/validation/BaseSchema';
import type { GuardType } from '@nexus/source/validation/Guard';
import { SchemaParseError } from '@nexus/source/validation/SchemaParseError';

/*
 * Class - CustomSchema
 * Schema for a value only a guard of its own can recognize, such as a SQLite blob (`instanceof Uint8Array`):
 * `Schema.custom(isSqliteBlob)`. Its type is the guard's, so it composes into object and array schemas like
 * any other.
 */
export class CustomSchema<TValue> extends BaseSchema<TValue> {
    readonly guard: GuardType<TValue>;
    readonly typeName: string;

    constructor(guard: GuardType<TValue>, typeName = 'custom') {
        super();
        this.guard = guard;
        this.typeName = typeName;
    }

    parse(value: unknown): TValue {
        if(!this.guard(value)) {
            throw new SchemaParseError(`Not a ${this.typeName}`);
        }
        return value;
    }
}
