/**
 * The states a scheduled executable moves through.
 *
 * A narrower vocabulary than `JobStatusKind` beside it, and deliberately so: a scheduled
 * executable is created by the scheduler at the moment it starts, so it is never Pending, and
 * nothing cancels one mid-flight, so it is never Cancelled. Three states rather than five is the
 * honest set.
 *
 * The overlap is where the care is needed. This spells the successful outcome `Completed` where
 * `JobStatusKind` spells it `Success`, which is one idea with two words. The values are not free
 * to change: `OrmScheduledExecutableEntity.status` is a MySQL `enum('Processing','Completed',
 * 'Failed')` across three tables with live rows behind it, so reconciling the spelling is a
 * migration rather than a rename.
 *
 * Kept next to the job vocabulary rather than on a shelf of its own so the difference is visible
 * to whoever reads either one. A reader meeting `Completed` here should be able to see `Success`
 * next door and know the two are the same outcome.
 */
export const ScheduledExecutableStatusKind = {
    Processing: 'Processing',
    Completed: 'Completed',
    Failed: 'Failed',
} as const;
export type ScheduledExecutableStatusKindType =
    (typeof ScheduledExecutableStatusKind)[keyof typeof ScheduledExecutableStatusKind];
