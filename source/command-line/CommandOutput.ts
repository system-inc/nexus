/*
 * CommandOutput: what a command prints, as opposed to what it parses.
 *
 * Sibling to CommandArguments, which handles the input half. Splitting them keeps each file about
 * one direction of the same boundary: arguments come in through that one, rendered text goes out
 * through this one.
 *
 * Everything here renders for a terminal, which is why it lives under command-line rather than in
 * utilities/. A browser never draws a box divider, so a general-purpose utilities folder would be
 * claiming a reach this code does not have.
 *
 * Rendering and writing are apart. Each piece renders to text and writes nothing, so a caller
 * gathers it where it needs to and a test reads it. The headings and the JSON also come as writers
 * (`commandLineInterfaceSection` beside `commandLineInterfaceSectionText`), which print what their
 * renderer answers to the console and are the only code here that writes.
 *
 * Names carry the full `commandLineInterface` prefix, matching the `commandArgument*` convention
 * next door. Verbose on purpose: a bare `section(title)` imported into a four-thousand-line CLI says
 * nothing about where it came from or what surface it writes to, and these are read far more often
 * than they are typed.
 */

// Dependencies - Nexus
import { TerminalColor, terminalVisibleLength } from '@nexus/source/command-line/TerminalColor';
import { encodeJson } from '@nexus/source/serialization/Json';
import { StandardOutput } from '@nexus/source/system/standard-streams/StandardOutput';
import { timeFromNow } from '@nexus/source/time/FormatTime';

// The space between table columns.
const tableColumnGap = '  ';

// The blocks a sparkline draws with, lowest to highest.
const sparklineBlockCharacters = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

// A trend has to move this far, in percent, before it is called a direction rather than flat.
const trendSignificancePercent = 20;

// How many samples each side of a trend comparison uses, and so the minimum series length.
const trendWindowSize = 3;

// The blocks a horizontal bar ends with, by how many eighths of a column its last cell fills: none through seven.
const barEighthCharacters = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉'];

// The lines a box can be drawn with.
export type CommandLineInterfaceBoxBorderType = 'Solid' | 'Rounded' | 'Double' | 'Bold' | 'Classic';

// The corners and edges each box border draws with.
interface BoxBorderCharactersInterface {
    readonly topLeft: string;
    readonly topRight: string;
    readonly bottomLeft: string;
    readonly bottomRight: string;
    readonly horizontal: string;
    readonly vertical: string;
}

const boxBorderCharacters: Readonly<Record<CommandLineInterfaceBoxBorderType, BoxBorderCharactersInterface>> = {
    Solid: { topLeft: '┌', topRight: '┐', bottomLeft: '└', bottomRight: '┘', horizontal: '─', vertical: '│' },
    Rounded: { topLeft: '╭', topRight: '╮', bottomLeft: '╰', bottomRight: '╯', horizontal: '─', vertical: '│' },
    Double: { topLeft: '╔', topRight: '╗', bottomLeft: '╚', bottomRight: '╝', horizontal: '═', vertical: '║' },
    Bold: { topLeft: '┏', topRight: '┓', bottomLeft: '┗', bottomRight: '┛', horizontal: '━', vertical: '┃' },
    Classic: { topLeft: '+', topRight: '+', bottomLeft: '+', bottomRight: '+', horizontal: '-', vertical: '|' },
};

/**
 * A major heading inside horizontal rules, with a blank line above and below. The loudest divider a
 * command has; use it for the top of a report, not for every group inside one.
 */
export function commandLineInterfaceSectionText(title: string): string {
    return `\n${'═'.repeat(42)}\n  ${title}\n${'═'.repeat(42)}\n`;
}

// Writes a section heading to the console.
export function commandLineInterfaceSection(title: string): void {
    StandardOutput.writeLine(commandLineInterfaceSectionText(title));
}

// A plain horizontal rule after a blank line, for separating blocks that do not each need a title.
export function commandLineInterfaceDividerText(): string {
    return `\n${'='.repeat(22)}`;
}

// Writes a divider to the console.
export function commandLineInterfaceDivider(): void {
    StandardOutput.writeLine(commandLineInterfaceDividerText());
}

/**
 * A minor heading, optionally carrying how many rows follow. The count is part of the heading rather
 * than a separate line because "Accounts (12)" answers "is this list complete" at a glance, which is
 * the question a reader actually has when a section looks short.
 */
export function commandLineInterfaceSubsectionText(title: string, count?: number): string {
    return `--- ${count === undefined ? title : `${title} (${count})`} ---`;
}

// Writes a subsection heading to the console.
export function commandLineInterfaceSubsection(title: string, count?: number): void {
    StandardOutput.writeLine(commandLineInterfaceSubsectionText(title, count));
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
export function commandLineInterfaceJsonText(value: unknown): string {
    return encodeJson(value, null, 2);
}

// Writes a value's JSON to the console.
export function commandLineInterfaceJson(value: unknown): void {
    StandardOutput.writeLine(commandLineInterfaceJsonText(value));
}

// How long ago a moment was, compact ("3h"), or empty when there is no moment to measure
export function commandLineInterfaceAge(date: Date | null): string {
    return date ? timeFromNow(date.getTime(), true) : '';
}

// Refuses a size that isn't a whole number at least the minimum, naming the size, so a caller's arithmetic slip is
// told at the call rather than drawn as a broken shape.
function requireWholeNumber(name: string, value: number, minimum: number): void {
    if(!Number.isInteger(value) || value < minimum) {
        throw new RangeError(`${name} is a whole number from ${String(minimum)}, not ${String(value)}`);
    }
}

// How a horizontal bar may be drawn differently from the default.
export interface CommandLineInterfaceBarOptionsInterface {
    // One character filling the columns past the bar's end, so bars of different lengths show the same scale. Absent
    // leaves them empty and the bar no wider than itself.
    readonly track?: string;
}

/**
 * A value as a horizontal bar of block characters, `maximum` filling all `width` columns: `████▍`.
 *
 * The bar ends in eighths of a column, so values close together still draw apart. Any value above zero draws at least
 * an eighth, so a small value never reads as none; a value of zero or less, one that isn't finite, or a maximum of
 * zero or less draws no bar. A value past the maximum fills the width and stops there.
 *
 * @example
 * commandLineInterfaceBar(3, 4, 6) // Returns "████▌"
 * commandLineInterfaceBar(1, 4, 6, { track: '·' }) // Returns "█▌····"
 */
export function commandLineInterfaceBar(
    value: number,
    maximum: number,
    width: number,
    options: CommandLineInterfaceBarOptionsInterface = {},
): string {
    requireWholeNumber('the bar width', width, 0);
    if(options.track !== undefined && terminalVisibleLength(options.track) !== 1) {
        throw new RangeError(`a bar's track is one column wide, not '${options.track}'`);
    }
    const isDrawn = Number.isFinite(value) && Number.isFinite(maximum) && value > 0 && maximum > 0 && width > 0;
    const eighths = isDrawn ? Math.min(width * 8, Math.max(1, Math.round((value / maximum) * width * 8))) : 0;
    const bar = '█'.repeat(Math.floor(eighths / 8)) + (barEighthCharacters[eighths % 8] ?? '');
    if(options.track === undefined) {
        return bar;
    }
    return bar + options.track.repeat(width - Math.ceil(eighths / 8));
}

// One column of a column chart: the value its height draws and the label under it.
export interface CommandLineInterfaceColumnChartPointInterface {
    readonly label: string;
    readonly value: number;
}

// How a column chart may be drawn differently from the default.
export interface CommandLineInterfaceColumnChartOptionsInterface {
    // How many rows the tallest column takes. Absent is 8.
    readonly height?: number;
    // How many columns of the terminal each point takes. Absent is 1.
    readonly columnWidth?: number;
    // How the axis writes the maximum and zero. Absent writes a whole number as it is and any other to two decimals.
    readonly formatValue?: (value: number) => string;
}

// A value on the chart's axis: whole numbers as they are, others rounded to two decimals with trailing zeros dropped.
function formatAxisValue(value: number): string {
    return String(Math.round(value * 100) / 100);
}

/*
 * The labels under a column chart, one at every stride-th point from the first. The stride is the smallest power of two
 * that leaves each label the room of its widest neighbour and a space, so labels fall at an even rhythm instead of
 * crowding, and one that would run past the chart's right edge is left off.
 */
function columnChartLabelLine(
    points: readonly CommandLineInterfaceColumnChartPointInterface[],
    columnWidth: number,
): string {
    const labelWidth = Math.max(
        0,
        ...points.map(function(point) {
            return terminalVisibleLength(point.label);
        }),
    );
    if(labelWidth === 0) {
        return '';
    }
    let stride = 1;
    while(stride * columnWidth < labelWidth + 1 && stride < points.length) {
        stride *= 2;
    }
    const chartWidth = points.length * columnWidth;
    let line = '';
    for(let index = 0; index < points.length; index += stride) {
        const label = points[index]?.label ?? '';
        const position = index * columnWidth;
        if(label !== '' && position + terminalVisibleLength(label) <= chartWidth) {
            line = `${commandLineInterfacePadVisible(line, position)}${label}`;
        }
    }
    return line;
}

/**
 * Values as a chart of columns rising from an axis, with the maximum labeled at the top and zero at the axis, and the
 * points' labels under it, returned as one block for the caller to print. Four points, 4, 0, 12 and 9, two rows high:
 *
 * ```
 * 12 │  █▄
 *    │▅ ██
 *  0 └────
 *     M W
 * ```
 *
 * Columns rise from zero rather than from the smallest value, so their heights compare as the values do, and fill in
 * eighths of a row, so values close together still draw apart. Any value above zero draws at least an eighth; a value
 * of zero or less, or one that isn't finite, draws no column. No points draw nothing.
 */
export function commandLineInterfaceColumnChart(
    points: readonly CommandLineInterfaceColumnChartPointInterface[],
    options: CommandLineInterfaceColumnChartOptionsInterface = {},
): string {
    const height = options.height ?? 8;
    const columnWidth = options.columnWidth ?? 1;
    requireWholeNumber('the chart height', height, 1);
    requireWholeNumber('the column width', columnWidth, 1);
    if(points.length === 0) {
        return '';
    }

    const values = points.map(function(point) {
        return Number.isFinite(point.value) && point.value > 0 ? point.value : 0;
    });
    const maximum = Math.max(...values);
    const formatValue = options.formatValue ?? formatAxisValue;
    const maximumLabel = formatValue(maximum);
    const zeroLabel = formatValue(0);
    const axisLabelWidth = Math.max(terminalVisibleLength(maximumLabel), terminalVisibleLength(zeroLabel));
    const eighths = values.map(function(value) {
        return value === 0 ? 0 : Math.max(1, Math.round((value / maximum) * height * 8));
    });

    const lines: string[] = [];
    for(let row = height - 1; row >= 0; row--) {
        const cells = eighths
            .map(function(columnEighths) {
                const filled = columnEighths - row * 8;
                const block = filled >= 8 ? '█' : filled <= 0 ? ' ' : (sparklineBlockCharacters[filled - 1] ?? '█');
                return block.repeat(columnWidth);
            })
            .join('');
        const label = row === height - 1 ? maximumLabel : '';
        lines.push(`${commandLineInterfacePadVisible(label, axisLabelWidth, 'Right')} │${cells}`.trimEnd());
    }
    lines.push(
        `${commandLineInterfacePadVisible(zeroLabel, axisLabelWidth, 'Right')} └${'─'.repeat(points.length * columnWidth)}`,
    );
    const labelLine = columnChartLabelLine(points, columnWidth);
    if(labelLine !== '') {
        lines.push(`${' '.repeat(axisLabelWidth + 2)}${labelLine}`);
    }
    return lines.join('\n');
}

// How a box may be drawn differently from the default.
export interface CommandLineInterfaceBoxOptionsInterface {
    // Written into the top border. Absent or empty, the top border is unbroken.
    readonly title?: string;
    // Which end of the top border the title sits at. Absent is Left.
    readonly titleAlignment?: 'Left' | 'Center' | 'Right';
    // Absent is Rounded.
    readonly border?: CommandLineInterfaceBoxBorderType;
    // Spaces between each side border and the content. Absent is 1.
    readonly padding?: number;
    // The narrowest the box may be, borders included. Content or a title wider than it widens the box, never cut.
    readonly width?: number;
}

/**
 * Text in a bordered box with an optional title set into its top border, returned as one block for the caller to
 * print. Two lines titled Totals, at a width of 17:
 *
 * ```
 * ╭─ Totals ──────╮
 * │ 12 open       │
 * │ 40 closed     │
 * ╰───────────────╯
 * ```
 *
 * Content is given as lines, or as text that is split into lines, and widths count what a terminal draws, so lines
 * can carry color. The box is as wide as its widest line and its title need, or the width asked for if that is wider.
 */
export function commandLineInterfaceBox(
    content: string | readonly string[],
    options: CommandLineInterfaceBoxOptionsInterface = {},
): string {
    const padding = options.padding ?? 1;
    requireWholeNumber('the box padding', padding, 0);
    if(options.width !== undefined) {
        requireWholeNumber('the box width', options.width, 0);
    }
    const lines = typeof content === 'string' ? content.split('\n') : content;
    const border = boxBorderCharacters[options.border ?? 'Rounded'];
    const titled = options.title === undefined || options.title === '' ? '' : ` ${options.title} `;
    const titledWidth = terminalVisibleLength(titled);

    const contentWidth = Math.max(0, ...lines.map(terminalVisibleLength));
    // The title keeps at least one stretch of border on each side, so it reads as set into the border.
    const innerWidth = Math.max(
        contentWidth + padding * 2,
        titled === '' ? 0 : titledWidth + 2,
        (options.width ?? 0) - 2,
    );

    const borderRun = innerWidth - titledWidth;
    const leadingRun =
        titled === ''
            ? borderRun
            : options.titleAlignment === 'Center'
              ? Math.floor(borderRun / 2)
              : options.titleAlignment === 'Right'
                ? borderRun - 1
                : 1;
    const top = `${border.topLeft}${border.horizontal.repeat(leadingRun)}${titled}${border.horizontal.repeat(borderRun - leadingRun)}${border.topRight}`;
    const sideGap = ' '.repeat(padding);
    const middle = lines.map(function(line) {
        return `${border.vertical}${sideGap}${commandLineInterfacePadVisible(line, innerWidth - padding * 2)}${sideGap}${border.vertical}`;
    });
    const bottom = `${border.bottomLeft}${border.horizontal.repeat(innerWidth)}${border.bottomRight}`;
    return [top, ...middle, bottom].join('\n');
}
