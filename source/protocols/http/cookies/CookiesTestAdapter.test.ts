// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { cookiesTestAdapter } from '@nexus/source/protocols/http/cookies/CookiesTestAdapter';
import { Test } from '@nexus/source/testing/Test';
import { runWithClock } from '@nexus/source/time/Clock';
import { ClockManualAdapter } from '@nexus/source/time/clock/ClockManualAdapter';

Test.group('cookiesTestAdapter', function() {
    Test.case('reads as the cookies it starts with, in a Cookie header, each value encoded', function() {
        const jar = cookiesTestAdapter({ theme: 'dark', note: 'a b' });
        Assert.equal(jar.text(), 'theme=dark; note=a%20b');
    });

    Test.case('reads as no cookies when it starts with none', function() {
        Assert.equal(cookiesTestAdapter().text(), '');
    });

    Test.case('stores a line by its name, replacing a cookie of the same name', function() {
        const jar = cookiesTestAdapter({ theme: 'light' });
        jar.store('theme=dark; Path=/; SameSite=Lax');
        jar.store('localeCode=fr; Max-Age=60');
        Assert.equal(jar.text(), 'theme=dark; localeCode=fr');
    });

    Test.case('drops a cookie whose line has a Max-Age of zero or less', function() {
        const jar = cookiesTestAdapter({ theme: 'dark', localeCode: 'fr' });
        jar.store('theme=; Max-Age=0; Path=/');
        jar.store('localeCode=; max-age=-1');
        Assert.equal(jar.text(), '');
    });

    Test.case(
        "drops a cookie whose line expires at or before the clock's now, unless a Max-Age says otherwise",
        function() {
            const clock = new ClockManualAdapter(Date.UTC(2026, 11, 10));
            runWithClock(clock, function() {
                const jar = cookiesTestAdapter({ past: '1', future: '1', kept: '1' });
                jar.store('past=1; Expires=Thu, 01 Jan 1970 00:00:00 GMT');
                jar.store('future=2; Expires=Fri, 01 Jan 2100 00:00:00 GMT');
                jar.store('kept=2; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=60');
                Assert.equal(jar.text(), 'future=2; kept=2');
            });
        },
    );

    Test.case('ignores a line that names no cookie, as a browser does', function() {
        const jar = cookiesTestAdapter({ theme: 'dark' });
        jar.store('no-equals-sign; Path=/');
        jar.store('=orphan');
        Assert.equal(jar.text(), 'theme=dark');
    });

    Test.case('leaves the cookies it started with as they were', function() {
        const cookies = { theme: 'dark' };
        cookiesTestAdapter(cookies).store('theme=light');
        Assert.equal(cookies, { theme: 'dark' });
    });
});
