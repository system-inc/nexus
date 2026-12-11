// Dependencies - Nexus
import { BaseSchema, type SchemaOutputType } from '@nexus/source/validation/BaseSchema';
import { SchemaParseError } from '@nexus/source/validation/SchemaParseError';

/*
 * Class - UnionSchema
 * Schema for a value that passes any one of several schemas: `Schema.union(Schema.number(), Schema.string())`.
 * Its type is the union of theirs. A value is accepted by the first member whose check it passes.
 */
export class UnionSchema<const TMembers extends readonly BaseSchema<unknown>[]> extends BaseSchema<
    SchemaOutputType<TMembers[number]>
> {
    public readonly members: TMembers;

    constructor(members: TMembers) {
        super();
        this.members = members;
    }

    parse(value: unknown): SchemaOutputType<TMembers[number]> {
        if(!this.checkStructure(value)) {
            throw new SchemaParseError(`Not any of ${this.members.map((member) => member.typeName).join(', ')}`);
        }
        // The member that passed narrows it to its own output, which is one arm of this union
        return value as SchemaOutputType<TMembers[number]>;
    }

    readonly typeName = 'union';

    protected override checkStructure(value: unknown): boolean {
        return this.members.some(function(member) {
            return member.check(value);
        });
    }
}
