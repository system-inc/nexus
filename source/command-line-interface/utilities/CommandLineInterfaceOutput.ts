/*
 * CommandLineInterfaceOutput — what a command prints, as opposed to what it parses.
 *
 * Sibling to CommandLineInterfaceUtilities, which handles the input half. Splitting them keeps each
 * file about one direction of the same boundary: arguments come in through that one, rendered text
 * goes out through this one.
 *
 * Everything here writes to or renders for a terminal, which is why it lives under
 * command-line-interface rather than in utilities/. A browser never draws a box divider, so a
 * general-purpose utilities folder would be claiming a reach this code does not have.
 *
 * Names carry the full `commandLineInterface` prefix, matching the `commandArgument*` convention
 * next door. Verbose on purpose: a bare `section(title)` imported into a four-thousand-line CLI says
 * nothing about where it came from or what surface it writes to, and these are read far more often
 * than they are typed.
 */

// The blocks a sparkline draws with, lowest to highest.
const sparklineBlockCharacters = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

// A trend has to move this far, in percent, before it is called a direction rather than flat.
const trendSignificancePercent = 20;

// How many samples each side of a trend comparison uses, and so the minimum series length.
const trendWindowSize = 3;

/**
 * A major heading, printed inside horizontal rules. The loudest divider a command has; use it for
 * the top of a report, not for every group inside one.
 */
export function commandLineInterfaceSection(title: string): void {
    console.log(`\n${'═'.repeat(42)}`);
    console.log(`  ${title}`);
    console.log(`${'═'.repeat(42)}\n`);
}

// A plain horizontal rule, for separating blocks that do not each need a title.
export function commandLineInterfaceDivider(): void {
    console.log(`\n${'='.repeat(22)}`);
}

/**
 * A minor heading, optionally carrying how many rows follow. The count is part of the heading rather
 * than a separate line because "Accounts (12)" answers "is this list complete" at a glance, which is
 * the question a reader actually has when a section looks short.
 */
export function commandLineInterfaceSubsection(title: string, count?: number): void {
    console.log(`--- ${count === undefined ? title : `${title} (${count})`} ---`);
}

/**
 * A numeric series as a single line of block characters: `▁▄▂█▁`.
 *
 * Scales to the series' own range rather than to zero, so a set of values that are all large still
 * shows its shape instead of flattening into one bar. A flat series renders as the lowest block,
 * because the alternative (dividing by a zero range) has no meaningful answer and the flatness is
 * itself the information.
 *
 * Non-finite values are drawn as zero rather than dropped, so the line keeps one character per
 * sample and a gap stays visible as a low bar instead of silently shortening the chart.
 */
export function commandLineInterfaceSparkline(values: number[]): string {
    if(!values || values.length === 0) {
        return '';
    }

    const sanitizedValues = values.map(function (value) {
        return Number.isFinite(value) ? value : 0;
    });
    const maximum = Math.max(...sanitizedValues);
    const minimum = Math.min(...sanitizedValues);
    const range = maximum - minimum || 1;

    return sanitizedValues
        .map(function (value) {
            const blockIndex = Math.min(
                Math.floor(((value - minimum) / range) * (sparklineBlockCharacters.length - 1)),
                sparklineBlockCharacters.length - 1,
            );
            return sparklineBlockCharacters[blockIndex];
        })
        .join('');
}

/**
 * Which way a series is heading, as a label: `up +150%`, `down -40%`, `flat +3%`.
 *
 * Compares the mean of the last three samples against the three before them, rather than the first
 * and last values, so one spike does not read as a trend. A series shorter than six samples returns
 * nothing at all: there is no honest answer, and an empty string omits the column rather than
 * printing a confident zero.
 *
 * The same applies when the older window averages zero. Growth from nothing is undefined, not
 * infinite, so it renders as nothing rather than as a number that would be read as a measurement.
 */
export function commandLineInterfaceTrend(values: number[]): string {
    const requiredSampleCount = trendWindowSize * 2;
    if(!values || values.length < requiredSampleCount) {
        return '';
    }

    const sanitizedValues = values.map(function (value) {
        return Number.isFinite(value) ? value : 0;
    });
    const recentWindow = sanitizedValues.slice(-trendWindowSize);
    const olderWindow = sanitizedValues.slice(-requiredSampleCount, -trendWindowSize);

    const mean = function (window: number[]): number {
        return window.reduce((sum, value) => sum + value, 0) / window.length;
    };
    const recentMean = mean(recentWindow);
    const olderMean = mean(olderWindow);
    if(olderMean === 0) {
        return '';
    }

    const changePercent = ((recentMean - olderMean) / olderMean) * 100;
    if(changePercent > trendSignificancePercent) {
        return `up +${changePercent.toFixed(0)}%`;
    }
    if(changePercent < -trendSignificancePercent) {
        return `down ${changePercent.toFixed(0)}%`;
    }
    return `flat ${changePercent > 0 ? '+' : ''}${changePercent.toFixed(0)}%`;
}
