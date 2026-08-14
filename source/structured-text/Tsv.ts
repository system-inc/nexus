/*
 * TSV serialization.
 *
 * Pure string work with no table, DOM, or framework dependency, so it runs the same from a server, a
 * script, or a worker. TSV has no quoting mechanism, which makes escaping lossy in a way CSV's is
 * not, so the rule lives here once rather than being re-derived by each caller.
 */

// Escape a single cell value for TSV. Tabs and newlines are structural in TSV
// (field and row delimiters) with no quoting mechanism, so collapse them to
// spaces rather than corrupting the grid.
export function escapeTsvValue(value: unknown): string {
    if(value === null || value === undefined) return '';
    const stringValue = typeof value === 'object' ? JSON.stringify(value) : String(value);
    return stringValue.replace(/[\t\r\n]/g, ' ');
}
