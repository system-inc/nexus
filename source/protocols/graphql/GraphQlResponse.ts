// Dependencies - Nexus
import type { GraphQlErrorInterface } from '@nexus/source/protocols/graphql/GraphQlError';
import type { GuardType } from '@nexus/source/validation/Guard';
import { Schema } from '@nexus/source/validation/schema/Schema';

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

const graphQlErrorSchema = Schema.object({
    message: Schema.string(),
    path: Schema.array(Schema.union(Schema.string(), Schema.number())).optional(),
    extensions: Schema.record(Schema.unknown()).optional(),
});

const graphQlResponseSchema = Schema.object({
    errors: Schema.array(graphQlErrorSchema).optional(),
    error: graphQlErrorSchema.optional(),
});

// Each schema's check annotated with the interface callers name, so the compiler holds the two together
const graphQlErrorGuard: GuardType<GraphQlErrorInterface> = graphQlErrorSchema.check;
const graphQlResponseGuard: GuardType<GraphQlResponseInterface> = graphQlResponseSchema.check;

// Checks one error entry: a message, and the path and extensions a reader may reach for.
export function isGraphQlError(value: unknown): value is GraphQlErrorInterface {
    return graphQlErrorGuard(value);
}

/*
 * Checks a parsed body for the envelope: an object whose error entries, where present, are errors.
 * `data` is left `unknown`, for the caller holding the operation's document to read.
 */
export function isGraphQlResponse(value: unknown): value is GraphQlResponseInterface {
    return graphQlResponseGuard(value);
}

// Whether a response carried an error, or no data at all.
export function hasGraphQlErrors(response: GraphQlResponseInterface): boolean {
    return Boolean(response.errors) || Boolean(response.error) || !response.data;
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
