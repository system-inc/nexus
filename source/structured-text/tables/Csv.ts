/*
 * CSV serialization, per RFC 4180.
 *
 * Pure string work with no table, DOM, or framework dependency, so it runs the same from a server, a
 * script, or a worker. Callers that hold column definitions rather than plain rows layer their own
 * mapping on top of these primitives.
 */

// Escape a single cell value for CSV per RFC 4180: wrap in double quotes and
// double any internal quotes. Newlines are preserved inside the quoted value,
// which RFC 4180 allows.
export function escapeCsvValue(value: unknown): string {
    if(value === null || value === undefined) return '';
    const stringValue = typeof value === 'object' ? JSON.stringify(value) : String(value);
    return `"${stringValue.replaceAll('"', '""')}"`;
}

// Serialize a list of row objects to RFC 4180 CSV. Column order is taken
// from `visibleColumnIds` when provided, otherwise from the first row's keys.
// Returns an empty string when there's nothing to export.
export function convertRowsToCsv<TRow extends Record<string, unknown>>(
    rows: readonly TRow[],
    visibleColumnIds?: readonly string[],
): string {
    if(rows.length === 0) return '';
    const columnIds = visibleColumnIds ?? Object.keys(rows[0] ?? {});
    if(columnIds.length === 0) return '';

    const header = columnIds.map(escapeCsvValue).join(',');
    const lines = rows.map(function (row) {
        return columnIds
            .map(function (columnId) {
                return escapeCsvValue(row[columnId]);
            })
            .join(',');
    });

    return [header, ...lines].join('\n');
}
