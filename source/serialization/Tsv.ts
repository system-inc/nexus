/*
 * TSV serialization.
 *
 * Pure string work with no table, DOM, or framework dependency, so it runs the same from a server, a
 * script, or a worker. TSV has no quoting mechanism, which makes escaping lossy in a way CSV's is
 * not, so the rule lives here once rather than being re-derived by each caller.
 */

// Dependencies - Nexus
import { asString } from '@nexus/source/text/String';

// Escape a single cell value for TSV. Tabs and newlines are structural in TSV
// (field and row delimiters) with no quoting mechanism, so collapse them to
// spaces rather than corrupting the grid.
function encodeCell(value: unknown): string {
    return asString(value).replace(/[\t\r\n]/g, ' ');
}

/**
 * TSV: Tsv.encodeCell writes one cell, as Csv.encodeCell does for CSV.
 *
 * @example
 * const line = columns.map(Tsv.encodeCell).join('\t');
 */
export const Tsv = {
    encodeCell,
};
