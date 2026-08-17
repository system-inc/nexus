/**
 * What a caller sends to a GraphQL endpoint.
 *
 * Runtime-neutral: no client, no framework, no fetch. Both repositories build
 * these, so the definition lives on the floor they share rather than being
 * declared once on each side and drifting.
 */

/**
 * A GraphQL query, as a string or anything that prints as one.
 *
 * The second half of that union is what lets a generated document object, a
 * tagged template result, or a plain string all be passed without a caller
 * converting first. Everything downstream stringifies it.
 */
export type GraphQlDocumentType = string | { toString(): string };
