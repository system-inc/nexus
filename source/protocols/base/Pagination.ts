/*
 * How many records a page holds, and the most a caller may ask for.
 *
 * These are promises the API makes rather than storage details: a client asking for 500 items gets
 * clamped to `MaximumPageSize`, and that clamp is part of the contract the client codes against.
 */

export const DefaultPageSize = 10;
export const MaximumPageSize = 100;
