// Holds the conversions between money and its minor units to whole numbers, since an amount sent to a payment or ads
// API in micros or cents must be an integer, and floating point arithmetic leaves dust a raw multiplication keeps.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { microsFromMoney, moneyFromMicros } from '@nexus/source/money/Money';
import { Test } from '@nexus/source/testing/Test';

Test.group('microsFromMoney', function() {
    Test.table(
        'turns dollars into whole micros, with the floating point dust a raw multiplication keeps rounded away',
        [
            { name: 'ten cents', dollars: 0.1, micros: 100_000 },
            { name: 'twenty-nine cents', dollars: 0.29, micros: 290_000 },
            { name: 'nineteen ninety-nine', dollars: 19.99, micros: 19_990_000 },
            // 2.01 times a million is 2009999.9999999998 in floating point, and 4.03 is 4030000.0000000005
            { name: 'two dollars and one cent', dollars: 2.01, micros: 2_010_000 },
            { name: 'four dollars and three cents', dollars: 4.03, micros: 4_030_000 },
            { name: 'a whole dollar amount', dollars: 3, micros: 3_000_000 },
            { name: 'a refund', dollars: -0.29, micros: -290_000 },
        ],
        function(testContext, row) {
            Assert.equal(microsFromMoney(row.dollars), row.micros);
            Assert.true(Number.isInteger(microsFromMoney(row.dollars)));
        },
    );

    Test.case('reads an amount given as text', function() {
        Assert.equal(microsFromMoney('19.99'), 19_990_000);
    });

    Test.case('refuses an amount that is not a finite number', function() {
        Assert.throws(
            function() {
                return microsFromMoney(Number.NaN);
            },
            { message: /non-finite amount/u },
        );
        Assert.throws(
            function() {
                return microsFromMoney('ten');
            },
            { message: /non-finite amount/u },
        );
    });

    Test.case('is undone by moneyFromMicros', function() {
        Assert.equal(moneyFromMicros(microsFromMoney(19.99)), 19.99);
    });
});
