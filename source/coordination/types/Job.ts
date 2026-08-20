// Dependencies - Nexus
import type { JsonObjectInterface } from '@nexus/source/structured-text/json/types/JsonTypes';

/**
 * The states a piece of deferred work moves through.
 *
 * Named for the work rather than for the queue that happened to need it first. Nothing here knows
 * about a queue, a worker, or a runtime: these are the five words anyone describing an asynchronous
 * job reaches for, which is why they belong somewhere every project can read them. A dashboard
 * rendering a job's state wants exactly this vocabulary, and if it cannot import one it will write
 * its own.
 *
 * That is not hypothetical. `ScheduledExecutableStatusKind` in base spells the same successful
 * outcome `Completed` where this one spells it `Success`, which is one idea with two words already.
 * A shared name is what stops a third from appearing.
 */
export const JobStatusKind = {
    Pending: 'Pending',
    Processing: 'Processing',
    Success: 'Success',
    Failed: 'Failed',
    Cancelled: 'Cancelled',
} as const;
export type JobStatusKindType = (typeof JobStatusKind)[keyof typeof JobStatusKind];

/**
 * Whether a job has reached a state it will not leave.
 *
 * Stands beside the vocabulary rather than merged onto it, since a namespace merges with an enum
 * and not with a const.
 *
 * @example
 * isFinalJobStatus(JobStatusKind.Success) // Returns true
 * isFinalJobStatus(JobStatusKind.Processing) // Returns false
 */
export function isFinalJobStatus(status: JobStatusKindType): boolean {
    return status === JobStatusKind.Success || status === JobStatusKind.Failed || status === JobStatusKind.Cancelled;
}

/**
 * A reference to an entity by its type and identifier.
 *
 * Extends `JsonObjectInterface` because it is written into json payloads, which is also why it
 * carries no methods: it has to survive a round trip through `JSON.stringify` unchanged.
 *
 * @example
 * const reference: EntityReferenceInterface = { type: 'CommerceOrder', id: '01H...' };
 */
export interface EntityReferenceInterface extends JsonObjectInterface {
    type: string;
    id: string;
}
