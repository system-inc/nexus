// Dependencies - Nexus
import { queryDateFromString } from '@nexus/source/time/QueryDate';

describe('queryDateFromString', function() {
    it('passes a date through unchanged', function() {
        expect(queryDateFromString('2026-10-03')).toBe('2026-10-03');
    });

    it('refuses a quote that would end the string it lands in', function() {
        expect(function() {
            queryDateFromString("2026-10-03' OR '1'='1");
        }).toThrow("Query date must be YYYY-MM-DD, got: \"2026-10-03' OR '1'='1\"");
    });

    it('refuses anything but digit groups split by dashes', function() {
        for(const value of ['', '2026/10/03', '2026-10', '2026-10-03 00:00:00', ' 2026-10-03', 'today']) {
            expect(function() {
                queryDateFromString(value);
            }).toThrow('Query date must be YYYY-MM-DD');
        }
    });
});
