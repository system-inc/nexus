// Dependencies - Nexus
import type { GraphQlErrorInterface } from '@nexus/source/protocols/graphql/GraphQlError';

/**
 * What a GraphQL endpoint answers with, and how to read an error out of it.
 *
 * Runtime-neutral: no client, no framework, no fetch. Both repositories parse
 * these, so the definition is shared rather than declared once on each side and
 * drifting.
 */

/**
 * A GraphQL response body.
 *
 * `error` alongside `errors` is not a misreading of the specification: some
 * clients in front of this collapse a single-entry list, and a parser that only
 * knows about `errors` reports success on those.
 */
export interface GraphQlResponseInterface<Data = unknown> {
    data?: Data;
    errors?: GraphQlErrorInterface[];
    error?: GraphQlErrorInterface;
}

// Whether a response carried an error, or no data at all.
export function hasGraphQlErrors(response: GraphQlResponseInterface): boolean {
    return Boolean(response.errors || response.error || !response.data);
}

/**
 * The first error a response carried, or null.
 *
 * First rather than all of them: a caller deciding what to show a person needs
 * one thing to say, and the rest are on the row.
 */
export function firstGraphQlError(response: GraphQlResponseInterface): GraphQlErrorInterface | null {
    return response.errors?.[0] ?? response.error ?? null;
}
