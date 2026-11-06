// Type - SummaryStatisticsInterface
// The standard "describe this dataset" bundle
export interface SummaryStatisticsInterface {
    count: number;
    sum: number;
    minimum: number;
    maximum: number;
    range: number;
    average: number;
    median: number;
    // Tied values share the same frequency by definition, so the frequency lives once.
    // Empty `values` + zero `frequency` = no mode (either no data, or no value appears more
    // than once — by convention "every value once" doesn't qualify).
    mode: { values: number[]; frequency: number };
    standardDeviation: number;
    // Human-readable bucketing of how spread out the data is, derived from the
    // standard-deviation-to-mean ratio. UI layers display this as-is.
    standardDeviationMessage: string;
    // Common percentile cuts: 5, 25 (Q1), 50 (median), 75 (Q3), 95.
    percentiles: Map<number, number>;
}

/*
 * Function - percentile
 * Returns the value at `fraction` of the way through `values` (0 = min, 0.5 = median,
 * 1 = max). Defaults to `'FloorIndex'` — fast, no rounding, returns one of the actual values
 * from the dataset (the one at `Math.floor(length * fraction)` after sorting). Pass
 * `'Interpolated'` for linear interpolation between adjacent samples, rounded to an integer
 * (matches `numpy.percentile` / `scipy.stats.scoreatpercentile`) — better for charts where
 * you want a smooth answer instead of a stepped one. Pass `'NearestRank'` for the textbook
 * nearest-rank rule, the smallest value with at least `fraction` of the dataset at or below it
 * (`sorted[ceil(length * fraction) - 1]`): p50 of 1..10 is 5 and p90 is 9, where `'FloorIndex'`
 * gives 6 and 10. Returns 0 for an empty dataset.
 */
export function percentile(
    values: readonly number[],
    fraction: number,
    mode: 'FloorIndex' | 'Interpolated' | 'NearestRank' = 'FloorIndex',
): number {
    if(values.length === 0) return 0;

    const sorted = [...values].sort(function(left, right) {
        return left - right;
    });

    if(mode === 'FloorIndex') {
        const index = Math.min(sorted.length - 1, Math.floor(sorted.length * fraction));
        return sorted[index] ?? 0;
    }

    if(mode === 'NearestRank') {
        const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
        return sorted[index] ?? 0;
    }

    const position = (sorted.length - 1) * fraction;
    const baseIndex = Math.floor(position);
    const fractionalPart = position - baseIndex;
    const baseValue = sorted[baseIndex] ?? 0;
    if(baseIndex >= sorted.length - 1) {
        return Math.round(baseValue);
    }
    const nextValue = sorted[baseIndex + 1] ?? 0;
    return Math.round(baseValue + fractionalPart * (nextValue - baseValue));
}

/*
 * Function - median
 * The middle value of `values`: the middle element for an odd count, the average of the two middles
 * for an even one. Null for an empty dataset, since no middle exists (calculateSummaryStatistics
 * reports 0 there, for its all-numbers bundle). Sorts a copy; input is not mutated.
 */
export function median(values: readonly number[]): number | null {
    if(values.length === 0) return null;
    const sorted = values.toSorted(function(left, right) {
        return left - right;
    });
    const middle = Math.floor(sorted.length / 2);
    const upperMiddle = sorted[middle] ?? 0;
    return sorted.length % 2 === 1 ? upperMiddle : ((sorted[middle - 1] ?? 0) + upperMiddle) / 2;
}

// Compute the mode set. Returns every value tied at maximum frequency, ascending. Empty
// when no value repeats — by statistical convention, "every value once" has no mode.
function calculateMode(values: readonly number[]): SummaryStatisticsInterface['mode'] {
    if(values.length === 0) return { values: [], frequency: 0 };

    const frequencyMap = new Map<number, number>();
    for(const value of values) {
        frequencyMap.set(value, (frequencyMap.get(value) ?? 0) + 1);
    }

    let maximumFrequency = 0;
    for(const frequency of frequencyMap.values()) {
        if(frequency > maximumFrequency) maximumFrequency = frequency;
    }

    // No value repeated → no mode.
    if(maximumFrequency === 1) return { values: [], frequency: 0 };

    const modeValues: number[] = [];
    for(const [value, frequency] of frequencyMap) {
        if(frequency === maximumFrequency) modeValues.push(value);
    }
    modeValues.sort(function(left, right) {
        return left - right;
    });

    return { values: modeValues, frequency: maximumFrequency };
}

// Bucket the standard-deviation-to-mean ratio into a human-readable spread label. Pure
// presentation strings live here so consumers don't each redo the bucketing logic.
function describeSpread(standardDeviation: number, average: number): string {
    if(average === 0) return 'No Spread';
    const ratio = standardDeviation / average;
    if(ratio < 0.05) return 'High Precision, Minimal Spread';
    if(ratio < 0.2) return 'Consistent Data, Limited Spread';
    if(ratio < 0.3) return 'Balanced Spread, Moderate Variation';
    if(ratio < 0.5) return 'Diverse Values, Noticeable Spread';
    return 'Wide Range, High Variability';
}

// Function - calculateSummaryStatistics
// Computes the standard descriptive-statistics bundle for a numeric dataset. Sorts a copy
// internally; input is not mutated. Returns sensible zeros for an empty dataset.
export function calculateSummaryStatistics(values: readonly number[]): SummaryStatisticsInterface {
    const sorted = [...values].sort(function(left, right) {
        return left - right;
    });
    const count = sorted.length;

    if(count === 0) {
        return {
            count: 0,
            sum: 0,
            minimum: 0,
            maximum: 0,
            range: 0,
            average: 0,
            median: 0,
            mode: { values: [], frequency: 0 },
            standardDeviation: 0,
            standardDeviationMessage: 'No Data',
            percentiles: new Map(),
        };
    }

    const sum = sorted.reduce(function(accumulator, current) {
        return accumulator + current;
    }, 0);
    const minimum = sorted[0] ?? 0;
    const maximum = sorted[count - 1] ?? 0;
    const range = maximum - minimum;
    const average = Math.round((sum / count) * 100) / 100;

    // Variance via squared deviations from the mean, rounded to two decimals on the stddev.
    const variance =
        sorted.reduce(function(accumulator, current) {
            return accumulator + (current - average) ** 2;
        }, 0) / count;
    const standardDeviation = Math.round(Math.sqrt(variance) * 100) / 100;

    // Interpolated percentiles for the chart-friendly summary — smooth answers between
    // observations rather than stepped lookups.
    const percentiles = new Map<number, number>();
    for(const fraction of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        percentiles.set(fraction * 100, percentile(sorted, fraction, 'Interpolated'));
    }

    return {
        count,
        sum,
        minimum,
        maximum,
        range,
        average,
        // Count is at least 1 here, so a middle exists.
        median: median(sorted) ?? 0,
        mode: calculateMode(sorted),
        standardDeviation,
        standardDeviationMessage: describeSpread(standardDeviation, average),
        percentiles,
    };
}
