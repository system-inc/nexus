/*
 * CSV, per RFC 4180: rows encoded as text, and text decoded back into rows.
 *
 * Pure string work with no table, DOM, or framework dependency, so it runs the same from a server, a
 * script, or a worker. Callers that hold column definitions rather than plain rows layer their own
 * mapping on top of these primitives.
 */

// Dependencies - Nexus
import { asString } from '@nexus/source/text/String';

/*
 * Decode RFC 4180 CSV text into rows of cells, the inverse of encode. A quoted cell may hold
 * commas, doubled quotes, and newlines; an unquoted cell is taken verbatim. CRLF and LF both end a
 * row, a leading byte-order mark is dropped, and a trailing newline does not produce an empty last
 * row. Cells are never trimmed or coerced, because a spreadsheet a person filled in by hand is the
 * usual input and the caller is the one who knows which column holds a number.
 */
function decode(text: string): string[][] {
    const source = text.startsWith('\uFEFF') ? text.slice(1) : text;
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let inQuotes = false;
    for(let index = 0; index < source.length; index++) {
        const character = source[index];
        if(inQuotes) {
            if(character === '"') {
                // A doubled quote inside a quoted cell is one literal quote; a single one closes the cell
                if(source[index + 1] === '"') {
                    cell += '"';
                    index++;
                }
                else {
                    inQuotes = false;
                }
            }
            else {
                cell += character;
            }
            continue;
        }
        if(character === '"') {
            inQuotes = true;
        }
        else if(character === ',') {
            row.push(cell);
            cell = '';
        }
        else if(character === '\n' || character === '\r') {
            // CRLF is one row break, not two
            if(character === '\r' && source[index + 1] === '\n') index++;
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        }
        else {
            cell += character;
        }
    }
    // The last row has no newline after it when the file does not end in one
    if(cell !== '' || row.length > 0) {
        row.push(cell);
        rows.push(row);
    }
    return rows;
}

// Escape a single cell value for CSV per RFC 4180: wrap in double quotes and
// double any internal quotes. Newlines are preserved inside the quoted value,
// which RFC 4180 allows.
function encodeCell(value: unknown): string {
    if(value === null || value === undefined) return '';
    return `"${asString(value).replaceAll('"', '""')}"`;
}

// Encode a list of row objects as RFC 4180 CSV. Column order is taken
// from `visibleColumnIds` when provided, otherwise from the first row's keys.
// Returns an empty string when there's nothing to export.
function encode(rows: readonly Record<string, unknown>[], visibleColumnIds?: readonly string[]): string {
    if(rows.length === 0) return '';
    const columnIds = visibleColumnIds ?? Object.keys(rows[0] ?? {});
    if(columnIds.length === 0) return '';

    const header = columnIds.map(encodeCell).join(',');
    const lines = rows.map(function(row) {
        return columnIds
            .map(function(columnId) {
                return encodeCell(row[columnId]);
            })
            .join(',');
    });

    return [header, ...lines].join('\n');
}

/**
 * CSV, per `RFC` 4180: Csv.decode reads text into rows of cells, Csv.encode writes row objects, and Csv.encodeCell
 * writes one cell.
 *
 * @example
 * const rows = Csv.decode(text);
 * const line = columns.map(Csv.encodeCell).join(',');
 */
export const Csv = {
    decode,
    encode,
    encodeCell,
};
