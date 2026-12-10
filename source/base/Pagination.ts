// Dependencies - Nexus
import type { JsonType } from '@nexus/source/serialization/json/types/JsonTypes';

/*
 * How a caller asks Base for a page of records: how many, starting where, in what order, filtered how.
 *
 * The page sizes are promises Base's API makes rather than storage details: a client asking for 500 items gets
 * clamped to `MaximumPageSize`, and that clamp is part of the contract the client codes against. The names below
 * are the ones Base's module schemas use: `PaginationInput`, `OrderByInput`, `OrderByDirectionKind` and
 * `ColumnFilterConditionOperatorKind`.
 *
 * Every optional field also admits null, because these are nullable on the wire and a client may send an explicit
 * null where it could have left the field out. A type of `T | undefined` would tell the reader that null cannot
 * arrive, and a `!== undefined` check would let it through.
 */

export const DefaultPageSize = 10;
export const MaximumPageSize = 100;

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
