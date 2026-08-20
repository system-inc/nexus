// Dependencies - Nexus
import type { JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';

/*
 * The shapes a client sends to ask for a page of rows: how many, in what order, filtered how.
 *
 * Five files carried seven exports, and a caller building a query reaches for all of them at once.
 */

export interface PaginationInputInterface {
    itemsPerPage: number;
    itemIndex?: number;
    filters?: ColumnFilterInputInterface[];
    orderBy?: OrderByInputInterface[];
}

export const OrderByDirectionKind = {
    Ascending: 'Ascending',
    Descending: 'Descending',
} as const;
export type OrderByDirectionKindType = (typeof OrderByDirectionKind)[keyof typeof OrderByDirectionKind];

export interface OrderByInputInterface {
    key: string;
    direction?: OrderByDirectionKindType;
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
