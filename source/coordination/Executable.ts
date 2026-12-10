/**
 * A unit of work something else runs: a scheduler, a queue's consumer, a durable worker. The runner calls execute with
 * whatever it hands every unit of its kind, a schedule's context, say, and awaits what it answers, so the unit may do
 * its work at once or asynchronously. Its arguments are the runner's to name, which is why they are a parameter.
 *
 * @example
 * type ScheduledExecutableInterface = ExecutableInterface<[ScheduledExecutableContextType]>;
 */
export interface ExecutableInterface<Arguments extends unknown[] = []> {
    // Does the unit's work, answering once it is done.
    execute: (...executeArguments: Arguments) => void | Promise<void>;
}
