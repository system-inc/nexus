// Dependencies - Nexus
import type { JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';

/*
 * The shapes a client sends to ask for a page of rows: how many, in what order, filtered how.
 *
 * Five files carried seven exports, and a caller building a query reaches for all of them at once.
 *
 * Every optional field also admits null, because these are nullable on the wire and a client may
 * send an explicit null where it could have left the field out. A type of `T | undefined` would
 * tell the reader that null cannot arrive, and a `!== undefined` check would let it through.
 */

export interface PaginationInputInterface {
    itemsPerPage: number;
    itemIndex?: number | null;
    filters?: ColumnFilterInputInterface[] | null;
    orderBy?: OrderByInputInterface[] | null;
}

export const OrderByDirectionKind = {
    Ascending: 'Ascending',
    Descending: 'Descending',
} as const;
export type OrderByDirectionKindType = (typeof OrderByDirectionKind)[keyof typeof OrderByDirectionKind];

export interface OrderByInputInterface {
    key: string;
    direction?: OrderByDirectionKindType | null;
}

export const ColumnFilterConditionOperatorKind = {
    Equal: 'Equal',
    NotEqual: 'NotEqual',
    GreaterThan: 'GreaterThan',
    GreaterThanOrEqual: 'GreaterThanOrEqual',
    LessThan: 'LessThan',
    LessThanOrEqual: 'LessThanOrEqual',
    Like: 'Like',
    NotLike: 'NotLike',
    In: 'In',
    NotIn: 'NotIn',
    IsNull: 'IsNull',
    IsNotNull: 'IsNotNull',
} as const;
export type ColumnFilterConditionOperatorKindType =
    (typeof ColumnFilterConditionOperatorKind)[keyof typeof ColumnFilterConditionOperatorKind];

export interface ColumnFilterInputInterface {
    operator: ColumnFilterConditionOperatorKindType;
    column: string;
    value: JsonType;
}
