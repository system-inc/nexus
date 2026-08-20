// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the metrics module reports, and the one it can raise.
 *
 * The daily metrics pipeline runs on a schedule, so almost everything here is
 * reported rather than answered: a provider that fails leaves the report short
 * and there is no caller to tell. The one raisable identifier is a provider
 * that cannot answer what database to read from, which is a wiring fault
 * reached while the container is resolving.
 */
export const MetricsModuleErrors = {
    // Reported only. The daily metrics run answers to a cron, not a caller.

    /**
     * A cron fired with no schedule configuration matching its expression.
     *
     * The run is skipped and reported as a clean no-op, so a schedule that
     * was renamed or removed looks identical to one that had nothing to do.
     * `cronExpression` is the whole diagnosis.
     */
    DailyMetricsScheduleConfigurationNotFound: {
        data: typeOnly<{
            cronExpression: string | null;
        }>(),
    },

    /**
     * A metrics run did not complete.
     *
     * The job is marked failed with the error's own message, so this row
     * carries the stack the job row cannot.
     */
    DailyMetricsProcessingFailed: {},

    /**
     * One provider's metrics could not be collected.
     *
     * The run continues with the other providers, so the report ships
     * looking whole while one section is silently missing. `providerName`
     * is what varies.
     */
    DailyMetricsProviderFailed: { data: typeOnly<{ providerName: string }>() },

    // The daily metrics email did not reach its recipient.
    DailyMetricsEmailFailed: {},

    // Raisable.

    /**
     * The module was registered without naming the database metrics reads from.
     *
     * 500, because no request causes this and none can avoid it: the provider
     * is resolving `dailyMetricsConfiguration.databaseSettings.binding` and the
     * registration never set one, so every daily metrics read is down until the
     * wiring changes. This used to fall back to the worker's single owned
     * database, which stayed correct only while there was exactly one.
     *
     * Not folded into the boot-time validation in `onCreate`: that runs while
     * the worker is being described, and this runs when the container resolves
     * the provider, which is later and has a caller.
     */
    DailyMetricsDatabaseIdentifierMissing: { statusCode: 500 },

    /*
     * Boot-time declaration failures below.
     *
     * These carry 500 rather than no status. `onCreate` runs while the worker is
     * being described and nothing catches what it throws, so the throw kills
     * initialization: the worker never serves a request, and every request that
     * would have reached it fails. That is a fault by the same test every other
     * boundary applies, and the status is what puts it on the board.
     *
     * They are declared rather than bare because this runs on Cloudflare. Bare,
     * the row grouped by an interpolated cron expression, so one broken schedule
     * minted one identity per value.
     */

    /**
     * A daily-metrics schedule named a cron the parser rejects.
     *
     * The expression is data because it is the fix: a schedule is unreachable
     * until it is corrected, and the name says which one to look at.
     */
    DailyMetricsScheduleCronInvalid: {
        statusCode: 500,
        data: typeOnly<{ scheduleName: string; cronExpression: string }>(),
    },

    /**
     * Two daily-metrics schedules named the same cron.
     *
     * Each schedule has to be distinguishable by when it runs, so a duplicate is
     * a declaration that contradicts itself rather than a value out of range.
     */
    DailyMetricsScheduleCronDuplicate: {
        statusCode: 500,
        data: typeOnly<{ cronExpression: string }>(),
    },

    /**
     * A daily-metrics schedule asked for a stride below the floor.
     *
     * Under thirty minutes, or any stride in seconds, the report costs more than
     * the window it describes. The name and the requested stride are what a
     * reader needs to widen it.
     */
    DailyMetricsSchedulePeriodTooShort: {
        statusCode: 500,
        data: typeOnly<{ scheduleName: string; stride: string; value: number }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
