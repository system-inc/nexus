/**
 * One error entry in a GraphQL response.
 *
 * Runtime-neutral and dependency-free, which is the point: it sat inside the
 * error class file before this, with a comment explaining it was there "so that
 * this file stays free of upward dependencies". The worry was real and the fix
 * was wrong. It put a GraphQL type inside the error class to avoid creating a
 * directory, and a file named for one subject holding a type from another is
 * how a codebase stops being findable. There was nothing upward about it.
 */
export interface GraphQlErrorInterface {
    message: string;
    path?: (string | number)[];

    /**
     * `baseError` is where a Base API puts the structured error it raised, so a
     * caller can recover the identifier and status rather than parsing
     * `message`.
     *
     * Typed `unknown` rather than as the error data shape, and narrowed by
     * `isBaseErrorData` at the point of use. That keeps this file free of any
     * dependency on the error vocabulary, and it is honest: a GraphQL response
     * can arrive from something that is not ours, in which case there is no
     * structured error in there at all.
     */
    extensions?: {
        baseError?: unknown;
        [key: string]: unknown;
    };
}
