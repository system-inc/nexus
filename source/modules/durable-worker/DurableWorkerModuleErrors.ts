// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the durable worker module reports, and the ones it can raise.
 *
 * A durable object that schedules tasks, drains them on an alarm, and pushes
 * task events to the sockets subscribed to them. Most of what goes wrong here
 * is reported rather than answered: the alarm loop has no caller waiting on it,
 * so a drain that breaks is a row and nothing else. The identifiers that do
 * carry a status are the ones reached through RPC, where a caller asked for a
 * task by name and something has to answer.
 */
export const DurableWorkerModuleErrors = {
    // Reported only. These are the alarm loop and the subscriber fan-out, where
    // no caller is waiting and there is nothing to answer with.

    /**
     * A lifecycle transition had no entry in the in-memory task map.
     *
     * The scheduler and the manager disagree about what is running, so the
     * execution row for that task never reaches its terminal state and the
     * subscriber waiting on it never hears. `lifecyclePhase` is which
     * transition was attempted, which is the only thing that varies across
     * the five call sites and what tells a shutdown race apart from a
     * genuinely lost task.
     */
    DurableWorkerTaskExecutionNotFound: {
        data: typeOnly<{
            executionId: string;
            lifecyclePhase: string;
        }>(),
    },

    /**
     * The alarm's drain loop threw outside any one task.
     *
     * A task that fails on its own is already an execution row on the way
     * out of `runTask`; what reaches this catch escaped the loop itself -
     * a scheduler write, a repository call - so nothing else marks it, and
     * the loop keeps spinning against whatever broke.
     */
    DurableWorkerTaskDrainFailed: {
        data: typeOnly<{
            durableObjectId: string;
        }>(),
    },

    /**
     * Clearing a finished task out of the scheduler's queue failed.
     *
     * The execution is marked done, but the queue row survives, so the
     * next alarm picks the same work up again. This is the shape that
     * produces duplicate side effects from a task that reported success.
     */
    DurableWorkerTaskCompletionFailed: {
        data: typeOnly<{
            executionId: string;
            taskId: string;
        }>(),
    },

    /**
     * A task exhausted its retries and will not be rescheduled.
     *
     * The end of the line for that work: nothing else picks it up, and the
     * only remaining evidence is a stored task left in a non-active state.
     */
    DurableWorkerTaskRetriesExpired: {
        data: typeOnly<{
            taskId: string;
            attemptCount: number;
        }>(),
    },

    /**
     * The subscriber namespace was never configured.
     *
     * Every task event is dropped on the floor, so a client that subscribed
     * waits forever with no error of its own. `attemptedOperation`
     * separates the provider lookup from the emit path.
     */
    DurableWorkerSubscriberNamespaceUnavailable: {
        data: typeOnly<{
            attemptedOperation: string;
        }>(),
    },

    /**
     * Delivering one queued event to its subscribers threw.
     *
     * The queue continues to the next event, so this failure is silent
     * from the caller's side.
     */
    DurableWorkerSubscriberEventFailed: {
        data: typeOnly<{
            taskId: string;
        }>(),
    },

    /**
     * A subscriber was dropped after three consecutive delivery failures.
     *
     * Deliberate: the socket is presumed dead. The device stops receiving
     * task events and is never told, so a client that is actually alive
     * goes quiet with no explanation.
     */
    DurableWorkerSubscriberRemoved: {
        data: typeOnly<{
            deviceId: string;
            taskIdentification: string | null;
        }>(),
    },

    /**
     * Reading the durable object's own SQLite schema failed.
     *
     * `schemaOperation` separates listing the tables, reading the applied
     * migration history, and parsing one `CREATE TABLE` statement. All
     * three serve the admin inspection surface, so they group.
     */
    DurableWorkerSchemaReadFailed: {
        data: typeOnly<{
            schemaOperation: string;
        }>(),
    },

    /**
     * Registering the subscribers named on a scheduled task failed.
     *
     * The task is still scheduled and will still run; the caller that
     * asked to be notified simply never will be.
     */
    DurableWorkerSubscriberRegistrationFailed: {
        data: typeOnly<{
            taskId: string;
        }>(),
    },

    /**
     * An admin status query against a durable worker did not answer.
     *
     * The error is rethrown to the caller; this row is what makes an
     * unreachable object visible on the board rather than only in one
     * administrator's browser.
     */
    DurableWorkerStatusQueryFailed: {
        data: typeOnly<{
            namespace: string;
        }>(),
    },

    // Raisable. These are reached through the scheduling RPC, where a caller
    // named a task and is waiting on an answer.

    /**
     * A task was scheduled under an identifier an active task already holds.
     *
     * 409 rather than 400: the request was well formed and the identifier is a
     * legitimate one, and what refused is that the name is taken right now. A
     * caller that waits for the running task to finish, or archives it, can
     * schedule the same thing again, which is what makes this a conflict and
     * not a bad request.
     *
     * The identifier itself is not carried. It is the caller's own string, so
     * putting it on the row would mint one identity per task name and bury the
     * fact that one identifier is colliding repeatedly.
     */
    DurableWorkerTaskIdentifierAlreadyExists: { statusCode: 409 },

    /**
     * No stored task matches the id or identifier the run request named.
     *
     * The lookup excludes archived tasks, so this is also what an id that once
     * existed and has since been archived reaches when nothing else
     * distinguishes it. `lookupKind` says which of the two the caller
     * addressed the task by, which is the only part that varies and the part
     * that tells a stale client id apart from a bad identifier string. The
     * value itself stays off the row for the same reason as above.
     */
    DurableWorkerTaskNotFound: {
        statusCode: 404,
        data: typeOnly<{ lookupKind: 'TaskId' | 'TaskIdentifier' }>(),
    },

    /**
     * The task named by a run request is archived, so it will not be run.
     *
     * 409 rather than 404: the row was found and the caller addressed a real
     * task, and what refused is its state. Distinct from
     * {@link DurableWorkerTaskNotFound} because the remedy differs: nothing the
     * caller changes about the request revives an archived task, so a client
     * stops retrying rather than correcting the identifier.
     */
    DurableWorkerTaskArchived: { statusCode: 409 },

    /**
     * An alarm arrived while the manager was already draining.
     *
     * 500, because nothing the caller sent is wrong: two alarms overlapped, or
     * a previous drain never returned the manager to Idle, and either is our
     * scheduling rather than the request. Letting the second run proceed would
     * overwrite the container and the deadline out from under the tasks in
     * flight, which is why this refuses rather than reporting. `state` is our
     * own enum, so it travels.
     */
    DurableWorkerTaskManagerStateInvalid: {
        statusCode: 500,
        data: typeOnly<{ state: string }>(),
    },

    /**
     * A task event could not be pushed to the socket it was addressed to.
     *
     * `reason` separates the two ways the emit path gives out before anything
     * is sent: the durable object behind a subscriber's device id could not be
     * resolved, or the runtime is not Cloudflare and has no socket transport at
     * all. Both are ours rather than the caller's, and both mean the
     * subscriber waits on an update that never arrives, which is why this
     * unwinds instead of returning quietly.
     */
    DurableWorkerSubscriberEmitFailed: {
        statusCode: 500,
        data: typeOnly<{ reason: 'DurableObjectNotFound' | 'PlatformUnsupported' }>(),
    },

    /**
     * An RPC method this orchestrator does not serve was invoked.
     *
     * Declared by the RPC interface and deliberately not implemented here. 501
     * rather than 500: the request is valid and another orchestrator answers
     * it, so what is absent is this implementation rather than anything broken.
     * Returning would resolve a promise that did nothing, which is the outcome
     * this exists to prevent.
     */
    DurableWorkerMethodNotImplemented: {
        statusCode: 501,
        data: typeOnly<{ method: 'provideData' }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
