// Dependencies - Nexus
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import type { GuardLiteralType } from '@nexus/source/validation/Guard';
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import { SchemaParseError } from '@nexus/source/validation/schema/SchemaParseError';

/*
 * Class - LiteralSchema
 * Schema for a value that is exactly one of a fixed set: `Schema.literal('Posted', 'Pending')`. Its type is the
 * union of those values, taken from the values themselves, so the list and the type are one declaration and a
 * value added to one is added to the other.
 */
export class LiteralSchema<const TValues extends readonly GuardLiteralType[]> extends BaseSchema<TValues[number]> {
    constructor(public readonly values: TValues) {
        super();
    }

    parse(value: unknown): TValues[number] {
        if(!this.checkStructure(value)) {
            throw new SchemaParseError(
                `Not one of ${this.values.map((allowedValue) => encodeJson(allowedValue)).join(', ')}`,
            );
        }
        // It equals one of the values, so it is that value's type
        return value as TValues[number];
    }

    readonly typeName = 'literal';

    protected override checkStructure(value: unknown): boolean {
        return this.values.some((allowedValue) => allowedValue === value);
    }
}
