// Dependencies - Nexus
import { MonetaryDecimal } from '@nexus/source/money/MonetaryDecimal';

export class MonetaryDecimalTransformer {
    // Used to marshal MonetaryDecimal when writing to the database. This will guarantee the write in cent
    to(decimal?: MonetaryDecimal): string | null {
        return decimal?.toString() ?? null;
    }
    // Used to unmarshal MonetaryDecimal when reading from the database.
    from(decimal?: string | null): MonetaryDecimal | null {
        return decimal === undefined || decimal === null ? null : new MonetaryDecimal(decimal);
    }
}
