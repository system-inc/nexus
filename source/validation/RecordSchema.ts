// Dependencies - Nexus
import { BaseSchema, type SchemaOutputType } from '@nexus/source/validation/BaseSchema';
import { isObjectRecord } from '@nexus/source/validation/Guard';
import { SchemaParseError } from '@nexus/source/validation/SchemaParseError';

/*
 * Class - RecordSchema
 * Schema for an object used as a map, whose keys are not known ahead and whose every value passes one schema:
 * `Schema.record(Schema.number())` is a `Record<string, number>`.
 */
export class RecordSchema<TValueSchema extends BaseSchema<unknown>> extends BaseSchema<
    Record<string, SchemaOutputType<TValueSchema>>
> {
    public readonly valueSchema: TValueSchema;

    constructor(valueSchema: TValueSchema) {
        super();
        this.valueSchema = valueSchema;
    }

    parse(value: unknown): Record<string, SchemaOutputType<TValueSchema>> {
        if(!this.checkStructure(value)) {
            throw new SchemaParseError('Not a record of the expected values');
        }
        // Every own value passed the value schema's check, so each is its output
        return value as Record<string, SchemaOutputType<TValueSchema>>;
    }

    readonly typeName = 'record';

    protected override checkStructure(value: unknown): boolean {
        if(!isObjectRecord(value)) {
            return false;
        }
        return Object.values(value).every((propertyValue) => this.valueSchema.check(propertyValue));
    }
}
