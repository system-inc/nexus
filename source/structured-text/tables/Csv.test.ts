// Dependencies - Nexus
import { convertRowsToCsv, parseCsv } from '@nexus/source/structured-text/tables/Csv';

describe('parseCsv', function() {
    it('splits plain cells and rows', function() {
        expect(parseCsv('a,b\n1,2\n')).toEqual([
            ['a', 'b'],
            ['1', '2'],
        ]);
    });

    it('keeps commas, doubled quotes, and newlines inside a quoted cell', function() {
        expect(parseCsv('"Office, Home","He said ""hi""","two\nlines"')).toEqual([
            ['Office, Home', 'He said "hi"', 'two\nlines'],
        ]);
    });

    it('treats CRLF as one row break and drops a byte-order mark', function() {
        expect(parseCsv('﻿a,b\r\n1,2')).toEqual([
            ['a', 'b'],
            ['1', '2'],
        ]);
    });

    it('keeps empty cells, including a trailing one', function() {
        expect(parseCsv('a,,c,\n')).toEqual([['a', '', 'c', '']]);
    });

    it('round-trips what convertRowsToCsv writes', function() {
        const rows = [{ Merchant: 'SQ *Cafe, "Main"', Amount: '-12.50' }];
        expect(parseCsv(convertRowsToCsv(rows))).toEqual([
            ['Merchant', 'Amount'],
            ['SQ *Cafe, "Main"', '-12.50'],
        ]);
    });
});
