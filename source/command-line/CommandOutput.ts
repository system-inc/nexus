/*
 * CommandOutput — what a command prints, as opposed to what it parses.
 *
 * Sibling to CommandArguments, which handles the input half. Splitting them keeps each file about
 * one direction of the same boundary: arguments come in through that one, rendered text goes out
 * through this one.
 *
 * Everything here writes to or renders for a terminal, which is why it lives under
 * command-line rather than in utilities/. A browser never draws a box divider, so a
 * general-purpose utilities folder would be claiming a reach this code does not have.
 *
 * Names carry the full `commandLineInterface` prefix, matching the `commandArgument*` convention
 * next door. Verbose on purpose: a bare `section(title)` imported into a four-thousand-line CLI says
 * nothing about where it came from or what surface it writes to, and these are read far more often
 * than they are typed.
 */

// Dependencies - Nexus
import { TerminalColor, terminalVisibleLength } from '@nexus/source/command-line/TerminalColor';
import { timeFromNow } from '@nexus/source/time/FormatTime';

// The space between table columns.
const tableColumnGap = '  ';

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

    const sanitizedValues = values.map(function(value) {
        return Number.isFinite(value) ? value : 0;
    });
    const maximum = Math.max(...sanitizedValues);
    const minimum = Math.min(...sanitizedValues);
    const range = maximum - minimum || 1;

    return sanitizedValues
        .map(function(value) {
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

    const sanitizedValues = values.map(function(value) {
        return Number.isFinite(value) ? value : 0;
    });
    const recentWindow = sanitizedValues.slice(-trendWindowSize);
    const olderWindow = sanitizedValues.slice(-requiredSampleCount, -trendWindowSize);

    const mean = function(window: number[]): number {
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

/**
 * Text padded with spaces to a visible width, so a colored cell lines up with a plain one. Padding
 * counts what a person sees, not the color sequences, which is the whole difference from
 * `padEnd`. Text already at or past the width comes back unchanged, never truncated.
 */
export function commandLineInterfacePadVisible(
    text: string,
    width: number,
    alignment: 'Left' | 'Right' = 'Left',
): string {
    const padding = ' '.repeat(Math.max(0, width - terminalVisibleLength(text)));
    return alignment === 'Right' ? padding + text : text + padding;
}

// One column of a table: its heading, how to render a row's cell, and which edge it hugs.
export interface CommandLineInterfaceTableColumnInterface<RowType> {
    title: string;
    value: (row: RowType) => string;
    alignment?: 'Left' | 'Right';
}

/**
 * Rows as aligned columns under a dim heading line, returned as one block for the caller to print.
 *
 * Widths are measured on visible characters, so cells can carry color freely. A left-aligned last
 * column is never padded, so a long trailing value does not leave invisible spaces on every line
 * and trailing whitespace never reaches the terminal. Returned rather than printed, so a caller can
 * write it where it needs to and a test can read it.
 */
export function commandLineInterfaceTable<RowType>(
    rows: RowType[],
    columns: CommandLineInterfaceTableColumnInterface<RowType>[],
): string {
    const cells = rows.map((row) => columns.map((column) => column.value(row)));
    const widths = columns.map((column, columnIndex) =>
        Math.max(
            terminalVisibleLength(column.title),
            ...cells.map((rowCells) => terminalVisibleLength(rowCells[columnIndex] ?? '')),
        ),
    );

    const renderLine = function(values: string[]): string {
        return values
            .map(function(value, columnIndex) {
                const alignment = columns[columnIndex]?.alignment ?? 'Left';
                const isLastColumn = columnIndex === values.length - 1;
                if(isLastColumn && alignment === 'Left') return value;
                return commandLineInterfacePadVisible(value, widths[columnIndex] ?? 0, alignment);
            })
            .join(tableColumnGap)
            .trimEnd();
    };

    return [TerminalColor.dim(renderLine(columns.map((column) => column.title))), ...cells.map(renderLine)].join('\n');
}

// A value as indented JSON on its own lines, for a command's `--json` output
export function commandLineInterfaceJson(value: unknown): void {
    console.log(JSON.stringify(value, null, 2));
}

// How long ago a moment was, compact ("3h"), or empty when there is no moment to measure
export function commandLineInterfaceAge(date: Date | null): string {
    return date ? timeFromNow(date.getTime(), true) : '';
}
