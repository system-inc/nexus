// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { convertRowsToCsv, parseCsv } from '@nexus/source/structured-text/tables/Csv';
import { Test } from '@nexus/source/testing/Test';

Test.group('parseCsv', function() {
    Test.case('splits plain cells and rows', function() {
        Assert.equal(parseCsv('a,b\n1,2\n'), [
            ['a', 'b'],
            ['1', '2'],
        ]);
    });

    Test.case('keeps commas, doubled quotes, and newlines inside a quoted cell', function() {
        Assert.equal(parseCsv('"Office, Home","He said ""hi""","two\nlines"'), [
            ['Office, Home', 'He said "hi"', 'two\nlines'],
        ]);
    });

    Test.case('treats CRLF as one row break and drops a byte-order mark', function() {
        Assert.equal(parseCsv('﻿a,b\r\n1,2'), [
            ['a', 'b'],
            ['1', '2'],
        ]);
    });

    Test.case('keeps empty cells, including a trailing one', function() {
        Assert.equal(parseCsv('a,,c,\n'), [['a', '', 'c', '']]);
    });

    Test.case('round-trips what convertRowsToCsv writes', function() {
        const rows = [{ Merchant: 'SQ *Cafe, "Main"', Amount: '-12.50' }];
        Assert.equal(parseCsv(convertRowsToCsv(rows)), [
            ['Merchant', 'Amount'],
            ['SQ *Cafe, "Main"', '-12.50'],
        ]);
    });
});
