// Dependencies - Nexus
import { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';

/*
 * Class - UnknownSchema
 * Schema that accepts any value and types it `unknown`, for a field the code carries without reading, such as
 * a vendor's opaque metadata. The value still has to be narrowed before anything reads into it.
 */
export class UnknownSchema extends BaseSchema<unknown> {
    // Absent and null are values `unknown` admits too, so neither needs a modifier
    constructor() {
        super();
        this.isOptionalValue = true;
        this.isNullableValue = true;
    }

    parse(value: unknown): unknown {
        return value;
    }

    readonly typeName = 'unknown';
}
