// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { queryDateFromString } from '@nexus/source/time/QueryDate';

Test.group('queryDateFromString', function() {
    Test.case('passes a date through unchanged', function() {
        Assert.equal(queryDateFromString('2026-10-03'), '2026-10-03');
    });

    Test.case('refuses a quote that would end the string it lands in', function() {
        Assert.throws(
            function() {
                queryDateFromString("2026-10-03' OR '1'='1");
            },
            { message: /Query date must be YYYY-MM-DD, got: "2026-10-03' OR '1'='1"/u },
        );
    });

    Test.case('refuses anything but digit groups split by dashes', function() {
        for(const value of ['', '2026/10/03', '2026-10', '2026-10-03 00:00:00', ' 2026-10-03', 'today']) {
            Assert.throws(
                function() {
                    queryDateFromString(value);
                },
                { message: /Query date must be YYYY-MM-DD/u },
            );
        }
    });
});
