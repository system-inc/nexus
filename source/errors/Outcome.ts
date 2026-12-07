/*
 * Taking a result that must have succeeded. Nexus's calls answer a result in Adamic's host shape,
 * `{ outcome: 'Success', ... }` or `{ outcome: 'Failure', message, ... }`, rather than throwing, so a caller that can go
 * on after a failure branches on it. A caller that can't, where a failure means the program stops as it would have when
 * the call threw, writes requireSuccessOutcome(File.readText(path)).text: the success with its fields, or an
 * OutcomeFailureError carrying the failure and its message, one call wide.
 *
 * An OutcomeFailureError is no defect (see Defect.ts): the world said no, the disk or a server or a program, and the
 * code was right to ask. A boundary that must take everything handles it as any failure.
 */

// A result in Adamic's host shape, as nexus's calls answer: a success, or a failure saying why in its message.
export type OutcomeResultShapeType =
    { readonly outcome: 'Success' } | { readonly outcome: 'Failure'; readonly message: string };

// A failed result, with whatever fields of its own its call gives it: a failure kind, a path, a code.
export type OutcomeFailureShapeType = Extract<OutcomeResultShapeType, { readonly outcome: 'Failure' }>;

// What requireSuccessOutcome throws for a failure: the failure's own message, and the failure itself to read its fields.
export class OutcomeFailureError extends Error {
    readonly failure: OutcomeFailureShapeType;

    constructor(failure: OutcomeFailureShapeType) {
        super(failure.message);
        this.name = 'OutcomeFailureError';
        this.failure = failure;
    }
}

// Throws the failure as an OutcomeFailureError, and narrows a result that passes to its success.
function throwUnlessSucceeded<Result extends OutcomeResultShapeType>(
    result: Result,
): asserts result is Extract<Result, { readonly outcome: 'Success' }> {
    const shaped: OutcomeResultShapeType = result;
    if(shaped.outcome === 'Failure') {
        throw new OutcomeFailureError(shaped);
    }
}

/**
 * The success a result must be, with its fields typed, or an OutcomeFailureError for a failure, so a program that
 * can't go on after one stops with what went wrong.
 *
 * @example
 * const configuration = requireSuccessOutcome(File.readText(configurationPath)).text;
 */
export function requireSuccessOutcome<Result extends OutcomeResultShapeType>(
    result: Result,
): Extract<Result, { readonly outcome: 'Success' }> {
    throwUnlessSucceeded(result);
    return result;
}
