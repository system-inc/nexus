/*
 * Checks the TimeZone capability: the test environment's UTC outside every run, the zone a run hands in within it, and
 * what each world's adapter answers, the fixed one refusing a zone the host doesn't know. Then what is built over a
 * zone name, each at a moment of its own so a season or the machine's zone never moves the answer: the offset, the
 * abbreviation, the calendar date, the names a person reads, and the picker's menu items.
 */

// Dependencies - Nexus
import { TestTimeZone } from '@nexus/source/environment/environments/TestEnvironment';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { runWithClock } from '@nexus/source/time/Clock';
import { runWithTimeZone, TimeZone } from '@nexus/source/time/TimeZone';
import { TimeZoneCloudflareWorkerAdapter } from '@nexus/source/time/time-zone/TimeZoneCloudflareWorkerAdapter';
import { timeZoneFixedAdapter } from '@nexus/source/time/time-zone/TimeZoneFixedAdapter';
import { TimeZoneNativeAdapter } from '@nexus/source/time/time-zone/TimeZoneNativeAdapter';
import { TimeZoneWebBrowserAdapter } from '@nexus/source/time/time-zone/TimeZoneWebBrowserAdapter';

// A winter moment and a summer one, so daylight saving's two answers are each checked.
const winter = new Date('2025-01-15T12:00:00Z');
const summer = new Date('2025-07-15T12:00:00Z');

Test.group('TimeZone', function() {
    Test.case("answers the test environment's UTC outside every run", function() {
        Assert.equal(TimeZone.current(), TestTimeZone);
    });

    Test.case('answers the zone the work was handed, through its awaits, and UTC again after', async function() {
        const answered = await runWithTimeZone(timeZoneFixedAdapter('Asia/Tokyo'), async function() {
            await Promise.resolve();
            const outer = TimeZone.current();
            const inner = runWithTimeZone(timeZoneFixedAdapter('America/Denver'), function() {
                return TimeZone.current();
            });
            return { outer, inner };
        });

        Assert.equal(answered, { outer: 'Asia/Tokyo', inner: 'America/Denver' });
        Assert.equal(TimeZone.current(), 'UTC');
    });

    Test.group('adapters', function() {
        Test.case("the native and WebBrowser adapters answer the host's zone, which a test pins to UTC", function() {
            Assert.equal(TimeZoneNativeAdapter.current(), 'UTC');
            Assert.equal(TimeZoneWebBrowserAdapter.current(), 'UTC');
        });

        Test.case("a Cloudflare Worker's answers UTC", function() {
            Assert.equal(TimeZoneCloudflareWorkerAdapter.current(), 'UTC');
        });

        Test.case('a fixed one answers the zone it was made with', function() {
            Assert.equal(timeZoneFixedAdapter('Asia/Tokyo').current(), 'Asia/Tokyo');
            Assert.equal(timeZoneFixedAdapter('UTC').current(), 'UTC');
        });

        Test.case("a fixed one refuses a zone the host doesn't know, where it is made", function() {
            Assert.throws(
                function() {
                    timeZoneFixedAdapter('Mars/Olympus_Mons');
                },
                { message: /^"Mars\/Olympus_Mons" isn't a time zone this host knows/u },
            );
        });
    });

    Test.case('knows the zones Intl knows', function() {
        Assert.true(TimeZone.isKnown('America/Denver'));
        Assert.true(TimeZone.isKnown('UTC'));
        Assert.false(TimeZone.isKnown('Mars/Olympus_Mons'));
        Assert.false(TimeZone.isKnown(''));
    });

    Test.case('answers the offset at a moment, in minutes and as a label', function() {
        Assert.equal(TimeZone.offsetInMinutes('America/New_York', winter), -300);
        Assert.equal(TimeZone.offsetInMinutes('America/New_York', summer), -240);
        Assert.equal(TimeZone.offsetInMinutes('Asia/Kolkata', winter), 330);
        Assert.equal(TimeZone.offsetInMinutes('UTC', winter), 0);
        Assert.equal(TimeZone.offsetLabel('America/New_York', winter), 'UTC-5');
        Assert.equal(TimeZone.offsetLabel('America/New_York', summer), 'UTC-4');
        Assert.equal(TimeZone.offsetLabel('Asia/Kolkata', winter), 'UTC+5:30');
        Assert.equal(TimeZone.offsetLabel('America/St_Johns', winter), 'UTC-3:30');
        Assert.equal(TimeZone.offsetLabel('UTC', winter), 'UTC+0');
    });

    Test.case("reads the zone in effect and the clock's now when handed neither", function(testContext) {
        testContext.clock.startAt(summer.getTime());
        const answered = runWithClock(testContext.clock, function() {
            return runWithTimeZone(timeZoneFixedAdapter('America/Denver'), function() {
                return {
                    offset: TimeZone.offsetLabel(),
                    abbreviation: TimeZone.abbreviation(),
                    calendarDate: TimeZone.calendarDate(summer),
                };
            });
        });
        Assert.equal(answered, {
            offset: 'UTC-6',
            abbreviation: 'MDT',
            calendarDate: { year: 2025, month: 7, day: 15 },
        });
    });

    Test.case('answers the abbreviation at a moment, or the name where Intl has none', function() {
        Assert.equal(TimeZone.abbreviation('America/Denver', winter), 'MST');
        Assert.equal(TimeZone.abbreviation('America/Denver', summer), 'MDT');
        Assert.equal(TimeZone.abbreviation('UTC', winter), 'UTC');
    });

    Test.case('answers the calendar date a moment falls on in each zone', function() {
        // 03:00 UTC on the 15th is still the evening of the 14th in Denver and already midday of the 15th in Tokyo.
        const moment = new Date('2025-01-15T03:00:00Z');
        Assert.equal(TimeZone.calendarDate(moment, 'UTC'), { year: 2025, month: 1, day: 15 });
        Assert.equal(TimeZone.calendarDate(moment, 'America/Denver'), { year: 2025, month: 1, day: 14 });
        Assert.equal(TimeZone.calendarDate(moment, 'Asia/Tokyo'), { year: 2025, month: 1, day: 15 });
        // The last moment of a year in Tokyo is the first of the next.
        Assert.equal(TimeZone.calendarDate(new Date('2025-12-31T15:00:00Z'), 'Asia/Tokyo'), {
            year: 2026,
            month: 1,
            day: 1,
        });
    });

    Test.case('answers the wall-clock time a moment shows in each zone', function() {
        const moment = new Date('2025-01-15T03:04:05.006Z');
        Assert.equal(TimeZone.wallClock(moment, 'UTC'), {
            year: 2025,
            month: 1,
            day: 15,
            hours: 3,
            minutes: 4,
            seconds: 5,
            milliseconds: 6,
        });
        Assert.equal(TimeZone.wallClock(moment, 'America/Denver'), {
            year: 2025,
            month: 1,
            day: 14,
            hours: 20,
            minutes: 4,
            seconds: 5,
            milliseconds: 6,
        });
        Assert.equal(TimeZone.wallClock(moment, 'Asia/Kolkata').hours, 8);
        Assert.equal(TimeZone.wallClock(moment, 'Asia/Kolkata').minutes, 34);
        Assert.throws(
            function() {
                TimeZone.wallClock(new Date(Number.NaN), 'UTC');
            },
            { name: 'RangeError', message: /takes a valid Date/u },
        );
    });

    Test.case('answers the moment a wall-clock time shows, back where wallClock read it', function() {
        const moment = new Date('2025-07-15T21:30:00.000Z');
        for(const timeZone of ['UTC', 'America/Denver', 'Asia/Kolkata', 'Australia/Lord_Howe', 'Pacific/Kiritimati']) {
            Assert.equal(
                TimeZone.momentFromWallClock(TimeZone.wallClock(moment, timeZone), timeZone),
                moment,
                timeZone,
            );
        }
    });

    Test.case('moves a wall-clock time daylight saving skips forward, and takes a repeated one early', function() {
        const wall = { year: 2026, month: 3, day: 8, hours: 2, minutes: 30, seconds: 0, milliseconds: 0 };
        // Denver skips 02:00 to 03:00 MST on March 8 2026, so 02:30 is read as 03:30 MDT.
        Assert.equal(TimeZone.momentFromWallClock(wall, 'America/Denver').toISOString(), '2026-03-08T09:30:00.000Z');
        // Denver repeats 01:00 to 02:00 on November 1 2026, so 01:30 is the first, in MDT.
        Assert.equal(
            TimeZone.momentFromWallClock({ ...wall, month: 11, day: 1, hours: 1 }, 'America/Denver').toISOString(),
            '2026-11-01T07:30:00.000Z',
        );
        // A year below 100 stays itself.
        Assert.equal(TimeZone.momentFromWallClock({ ...wall, year: 4 }, 'UTC').getUTCFullYear(), 4);
    });

    Test.case('names a zone as a person reads it', function() {
        Assert.equal(TimeZone.cityName('America/New_York'), 'New York');
        Assert.equal(TimeZone.cityName('UTC'), 'UTC');
        Assert.equal(TimeZone.cityName('America/'), 'America/');
        Assert.equal(TimeZone.label('America/New_York'), 'America / New York');
        Assert.equal(TimeZone.label('Asia/Ho_Chi_Minh'), 'Asia / Ho Chi Minh');
        Assert.equal(TimeZone.localizedName('UTC', 'ja'), 'UTC');
        Assert.equal(TimeZone.localizedName('Asia/Tokyo', 'ja', winter), '日本標準時');
        Assert.equal(TimeZone.localizedName('America/Denver', 'en', winter), 'Mountain Standard Time');
        Assert.equal(TimeZone.localizedPath('Asia/Tokyo', 'en'), 'Asia / Tokyo');
        Assert.equal(TimeZone.localizedPath('America/Argentina/Buenos_Aires', 'en'), 'Americas / Buenos Aires');
        Assert.equal(TimeZone.localizedPath('UTC', 'en'), 'UTC');
    });

    Test.case("lists every zone for a picker, UTC among them, by today's offset", function(testContext) {
        testContext.clock.startAt(winter.getTime());
        const items = runWithClock(testContext.clock, function() {
            return TimeZone.menuItems('en');
        });

        Assert.true(items.length > 300);
        Assert.contains(items, { value: 'UTC', children: 'UTC+0 · UTC' });
        Assert.contains(items, { value: 'Asia/Tokyo', children: 'UTC+9 · Japan Standard Time (Asia / Tokyo)' });
        const offsets = items.map(function(item) {
            return TimeZone.offsetInMinutes(item.value, winter);
        });
        Assert.equal(
            offsets,
            [...offsets].sort(function(left, right) {
                return left - right;
            }),
        );
    });
});
