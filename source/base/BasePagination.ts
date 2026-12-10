// Dependencies - Nexus
import type { JsonType } from '@nexus/source/serialization/json/types/JsonTypes';

/*
 * How a caller asks Base for a page of records: how many, starting where, in what order, filtered how.
 *
 * The page sizes are promises Base's API makes rather than storage details: a client asking for 500 items gets
 * clamped to `BaseMaximumPageSize`, and that clamp is part of the contract the client codes against. The names below
 * are the ones Base's module schemas use, with Base in front: `PaginationInput`, `OrderByInput`, `OrderByDirectionKind`
 * and `ColumnFilterConditionOperatorKind`.
 *
 * Every optional field also admits null, because these are nullable on the wire and a client may send an explicit
 * null where it could have left the field out. A type of `T | undefined` would tell the reader that null cannot
 * arrive, and a `!== undefined` check would let it through.
 */

export const BaseDefaultPageSize = 10;
export const BaseMaximumPageSize = 100;

export interface BasePaginationInputInterface {
    itemsPerPage: number;
    itemIndex?: number | null;
    filters?: BaseColumnFilterInputInterface[] | null;
    orderBy?: BaseOrderByInputInterface[] | null;
}

export const BaseOrderByDirectionKind = {
    Ascending: 'Ascending',
    Descending: 'Descending',
} as const;
export type BaseOrderByDirectionKindType = (typeof BaseOrderByDirectionKind)[keyof typeof BaseOrderByDirectionKind];

export interface BaseOrderByInputInterface {
    key: string;
    direction?: BaseOrderByDirectionKindType | null;
}

export const BaseColumnFilterConditionOperatorKind = {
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
export type BaseColumnFilterConditionOperatorKindType =
    (typeof BaseColumnFilterConditionOperatorKind)[keyof typeof BaseColumnFilterConditionOperatorKind];

export interface BaseColumnFilterInputInterface {
    operator: BaseColumnFilterConditionOperatorKindType;
    column: string;
    value: JsonType;
}
