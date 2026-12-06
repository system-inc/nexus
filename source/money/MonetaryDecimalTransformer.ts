// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { MonetaryDecimal } from '@nexus/source/money/MonetaryDecimal';

/*
 * Marshals a MonetaryDecimal to and from a database column.
 *
 * An ORM hands a transformer whatever the row or the entity holds, checked against nothing, so both
 * directions take `unknown` and check it: a raw value that is not a number, a numeric string or a
 * bigint, or an entity value that is not a MonetaryDecimal, fails loudly here instead of reading in
 * as a wrong amount or writing "[object Object]".
 */
export class MonetaryDecimalTransformer {
    // Used to marshal MonetaryDecimal when writing to the database. This will guarantee the write in cent
    to(decimal: unknown): string | null {
        if(decimal === undefined || decimal === null) {
            return null;
        }
        Assert.instanceOf(decimal, MonetaryDecimal, 'MonetaryDecimalTransformer writes only a MonetaryDecimal');
        return decimal.toString();
    }
    // Used to unmarshal MonetaryDecimal when reading from the database.
    from(decimal: unknown): MonetaryDecimal | null {
        if(decimal === undefined || decimal === null) {
            return null;
        }
        Assert.true(
            typeof decimal === 'string' || typeof decimal === 'number' || typeof decimal === 'bigint',
            'MonetaryDecimalTransformer reads only a number, a numeric string or a bigint',
        );
        return new MonetaryDecimal(decimal);
    }
}
