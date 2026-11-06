/*
 * The shape of a unit of work something else runs.
 *
 * Beside the job status vocabulary, because a caller holding one of these is handing work to a
 * scheduler rather than calling it directly.
 */

// Represents an abstract amount of work that can be executed.
export interface ExecutableInterface<T extends unknown[] = []> {
    // Performs the work of the executable.
    execute: (...executeArguments: T) => void | Promise<void>;
}
