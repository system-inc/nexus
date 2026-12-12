/*
 * The date arithmetic Base's subscription billing writes by hand with Date's own setters, each copied as it is written,
 * beside the same answer built from UtcTimeMath. UtcTimeMath.test.ts holds every pair to agreeing on every moment it
 * sweeps, in this process and in children whose machine zone isn't `UTC`, which is why the pairs live here: a child
 * imports this file by its path and answers the same sweep.
 *
 * Each site answers a number, so a sweep's answers compare as plain arrays: a moment in milliseconds since the epoch, a
 * count of days, or 1 and 0 for yes and no. This file imports nothing that reaches Node, so a child needs no
 * environment entered to load it.
 */

// Dependencies - Nexus
import {
    addUtcDays,
    addUtcMonths,
    addUtcYears,
    atUtcTimeOfDay,
    differenceInUtcDays,
    endOfUtcDay,
    endOfUtcMonth,
    getLastDayOfUtcMonth,
    isSameUtcDay,
    startOfUtcDay,
    subtractUtcDays,
    subtractUtcMonths,
    subtractUtcYears,
} from '@nexus/source/time/UtcTimeMath';

// The hour of the day, `UTC`, every subscription bills at.
const billingHour = 13;
// How far ahead the next billing date is set, in days, before a weekend moves it back.
const nextBillingDays = 26;
const preBillingNotificationDays = 3;
const paymentMethodExpiringNotificationDays = 30;
const millisecondsInDay = 24 * 60 * 60 * 1000;

export interface UtcBillingSiteInterface {
    // What the site computes, as a test names it.
    readonly name: string;
    // Whether the hand-written code reads the machine's local calendar, so it agrees only where the zone is `UTC`.
    readonly readsLocalZone: boolean;
    // The hand-written code, as the site writes it.
    readonly handWritten: (moment: Date) => number;
    // The same answer from UtcTimeMath.
    readonly reproduced: (moment: Date) => number;
}

// The card that expires in the month moment falls in, offset by monthOffset months, as the processor reports one: a
// four digit year and a month from 1 to 12.
function cardExpiringNear(moment: Date, monthOffset: number): { year: number; month: number } {
    const month = moment.getUTCMonth() + monthOffset;
    return {
        year: moment.getUTCFullYear() + Math.floor(month / 12),
        month: (((month % 12) + 12) % 12) + 1,
    };
}

// When a card stops working, as the subscription records it: the last day of its month at the billing hour, local.
function cardExpiryHandWritten(card: { year: number; month: number }): Date {
    return new Date(card.year, card.month, 0, billingHour, 0, 0, 0);
}

function cardExpiryReproduced(card: { year: number; month: number }): Date {
    return atUtcTimeOfDay(endOfUtcMonth(new Date(Date.UTC(card.year, card.month - 1, 1))), billingHour);
}

// The days left before expiration, as the subscription counts them: local midnights apart, rounded.
function daysLeftHandWritten(now: Date, expirationDate: Date): number {
    const normalizedNow = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const normalizedExp = new Date(expirationDate.getFullYear(), expirationDate.getMonth(), expirationDate.getDate());
    const diffTime = normalizedExp.getTime() - normalizedNow.getTime();
    return Math.round(diffTime / millisecondsInDay);
}

export const UtcBillingSites: readonly UtcBillingSiteInterface[] = [
    {
        name: 'tomorrow, the earliest a resumed or delayed subscription may bill',
        readsLocalZone: false,
        handWritten: function(moment) {
            const tomorrow = new Date(moment);
            tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
            return tomorrow.getTime();
        },
        reproduced: function(moment) {
            return addUtcDays(moment, 1).getTime();
        },
    },
    {
        name: 'a chosen billing date set to the billing hour',
        readsLocalZone: false,
        handWritten: function(moment) {
            const nextBillingAt = new Date(moment);
            nextBillingAt.setUTCHours(billingHour, 0, 0, 0);
            return nextBillingAt.getTime();
        },
        reproduced: function(moment) {
            return atUtcTimeOfDay(moment, billingHour).getTime();
        },
    },
    {
        name: 'the next billing date, 26 days on, moved back off a weekend, at the billing hour',
        readsLocalZone: false,
        handWritten: function(moment) {
            // The site sets its argument's own fields; a copy keeps the sweep's moment as it was.
            const nextBillingAt = new Date(moment);
            nextBillingAt.setUTCDate(nextBillingAt.getUTCDate() + nextBillingDays);
            if(nextBillingAt.getUTCDay() === 0) {
                nextBillingAt.setUTCDate(nextBillingAt.getUTCDate() - 2);
            }
            else if(nextBillingAt.getUTCDay() === 6) {
                nextBillingAt.setUTCDate(nextBillingAt.getUTCDate() - 1);
            }
            nextBillingAt.setUTCHours(billingHour, 0, 0, 0);
            return nextBillingAt.getTime();
        },
        reproduced: function(moment) {
            const landed = addUtcDays(moment, nextBillingDays);
            const weekday = landed.getUTCDay();
            const weekdayBefore =
                weekday === 0 ? subtractUtcDays(landed, 2) : weekday === 6 ? subtractUtcDays(landed, 1) : landed;
            return atUtcTimeOfDay(weekdayBefore, billingHour).getTime();
        },
    },
    {
        name: 'the billing date a pre-billing notice is sent for, 3 days on at the billing hour',
        readsLocalZone: false,
        handWritten: function(moment) {
            const threeDaysFromNow = new Date(moment);
            threeDaysFromNow.setUTCDate(threeDaysFromNow.getUTCDate() + preBillingNotificationDays);
            threeDaysFromNow.setUTCHours(billingHour, 0, 0, 0);
            return threeDaysFromNow.getTime();
        },
        reproduced: function(moment) {
            return atUtcTimeOfDay(addUtcDays(moment, preBillingNotificationDays), billingHour).getTime();
        },
    },
    {
        name: 'the expiry a payment method notice is sent for, 30 days on at the billing hour',
        readsLocalZone: false,
        handWritten: function(moment) {
            const thirtyDaysFromNow = new Date(moment);
            thirtyDaysFromNow.setUTCDate(thirtyDaysFromNow.getUTCDate() + paymentMethodExpiringNotificationDays);
            thirtyDaysFromNow.setUTCHours(billingHour, 0, 0, 0);
            return thirtyDaysFromNow.getTime();
        },
        reproduced: function(moment) {
            return atUtcTimeOfDay(addUtcDays(moment, paymentMethodExpiringNotificationDays), billingHour).getTime();
        },
    },
    {
        name: 'a gift subscription first billing date, today at the billing hour unless within 5 minutes of it',
        readsLocalZone: false,
        handWritten: function(moment) {
            const todayOnePmUtc = new Date(moment);
            todayOnePmUtc.setUTCHours(billingHour, 0, 0, 0);
            const cutoffInMilliseconds = todayOnePmUtc.getTime() - 5 * 60 * 1000;
            let scheduledDate: Date;
            if(moment.getTime() < cutoffInMilliseconds) {
                scheduledDate = todayOnePmUtc;
            }
            else {
                scheduledDate = new Date(todayOnePmUtc);
                scheduledDate.setUTCDate(scheduledDate.getUTCDate() + 1);
            }
            return scheduledDate.getTime();
        },
        reproduced: function(moment) {
            const todayAtBillingHour = atUtcTimeOfDay(moment, billingHour);
            const cutoff = atUtcTimeOfDay(moment, billingHour - 1, 55);
            return (moment < cutoff ? todayAtBillingHour : addUtcDays(todayAtBillingHour, 1)).getTime();
        },
    },
    {
        name: 'the date a survey is sent, 7 days on',
        readsLocalZone: false,
        handWritten: function(moment) {
            const postSurveyDate = new Date(moment);
            postSurveyDate.setUTCDate(postSurveyDate.getUTCDate() + 7);
            return postSurveyDate.getTime();
        },
        reproduced: function(moment) {
            return addUtcDays(moment, 7).getTime();
        },
    },
    {
        name: 'whether a billing date 11 hours on is today',
        readsLocalZone: false,
        handWritten: function(moment) {
            const nextBillingDate = new Date(moment.getTime() + 11 * 60 * 60 * 1000);
            const isNextBillingDateToday =
                nextBillingDate.getUTCDate() === moment.getUTCDate() &&
                nextBillingDate.getUTCMonth() === moment.getUTCMonth() &&
                nextBillingDate.getUTCFullYear() === moment.getUTCFullYear();
            return isNextBillingDateToday ? 1 : 0;
        },
        reproduced: function(moment) {
            return isSameUtcDay(new Date(moment.getTime() + 11 * 60 * 60 * 1000), moment) ? 1 : 0;
        },
    },
    {
        name: 'when a card expiring this month stops working, its last day at the billing hour',
        readsLocalZone: true,
        handWritten: function(moment) {
            return cardExpiryHandWritten(cardExpiringNear(moment, 0)).getTime();
        },
        reproduced: function(moment) {
            return cardExpiryReproduced(cardExpiringNear(moment, 0)).getTime();
        },
    },
    {
        name: 'the days left on a card expiring next month',
        readsLocalZone: true,
        handWritten: function(moment) {
            return daysLeftHandWritten(moment, cardExpiryHandWritten(cardExpiringNear(moment, 1)));
        },
        reproduced: function(moment) {
            return differenceInUtcDays(cardExpiryReproduced(cardExpiringNear(moment, 1)), moment);
        },
    },
    {
        name: 'the days since a card expired last month, negative',
        readsLocalZone: true,
        handWritten: function(moment) {
            return daysLeftHandWritten(moment, cardExpiryHandWritten(cardExpiringNear(moment, -1)));
        },
        reproduced: function(moment) {
            return differenceInUtcDays(cardExpiryReproduced(cardExpiringNear(moment, -1)), moment);
        },
    },
    // A daily report's period starts, which roll over rather than land on a month's last day.
    {
        name: 'the start of a reporting period one month back',
        readsLocalZone: false,
        handWritten: function(moment) {
            const periodStart = new Date(moment);
            periodStart.setUTCMonth(periodStart.getUTCMonth() - 1);
            return periodStart.getTime();
        },
        reproduced: function(moment) {
            return subtractUtcMonths(moment, 1, { whenDayIsMissing: 'RollOver' }).getTime();
        },
    },
    {
        name: 'the start of a reporting period one quarter back',
        readsLocalZone: false,
        handWritten: function(moment) {
            const periodStart = new Date(moment);
            periodStart.setUTCMonth(periodStart.getUTCMonth() - 1 * 3);
            return periodStart.getTime();
        },
        reproduced: function(moment) {
            return subtractUtcMonths(moment, 3, { whenDayIsMissing: 'RollOver' }).getTime();
        },
    },
    {
        name: 'the start of a reporting period one year back',
        readsLocalZone: false,
        handWritten: function(moment) {
            const periodStart = new Date(moment);
            periodStart.setUTCFullYear(periodStart.getUTCFullYear() - 1);
            return periodStart.getTime();
        },
        reproduced: function(moment) {
            return subtractUtcYears(moment, 1, { whenDayIsMissing: 'RollOver' }).getTime();
        },
    },
];

// The times of day, `UTC`, each swept day is visited at: its first millisecond, either side of the gift cutoff at
// 12:55, the billing hour, and its last millisecond.
const sweptTimesOfDay: readonly (readonly [number, number, number, number])[] = [
    [0, 0, 0, 0],
    [12, 54, 59, 999],
    [12, 55, 0, 0],
    [13, 0, 0, 0],
    [23, 59, 59, 999],
];

// Every `UTC` day from January 1 of firstYear to December 31 of lastYear, at each swept time of day.
export function sweptMoments(firstYear: number, lastYear: number): Date[] {
    const moments: Date[] = [];
    for(
        let dayStart = Date.UTC(firstYear, 0, 1);
        dayStart < Date.UTC(lastYear + 1, 0, 1);
        dayStart += millisecondsInDay
    ) {
        for(const [hours, minutes, seconds, milliseconds] of sweptTimesOfDay) {
            moments.push(new Date(dayStart + ((hours * 60 + minutes) * 60 + seconds) * 1000 + milliseconds));
        }
    }
    return moments;
}

// What each UtcTimeMath function no billing site uses answers over moments, by the call's description.
export function utcTimeMathAnswers(moments: readonly Date[]): Record<string, number[]> {
    const calls: Record<string, (moment: Date) => number> = {
        'addUtcMonths 1': function(moment) {
            return addUtcMonths(moment, 1).getTime();
        },
        'addUtcMonths -1': function(moment) {
            return addUtcMonths(moment, -1).getTime();
        },
        'addUtcMonths 13 rolling over': function(moment) {
            return addUtcMonths(moment, 13, { whenDayIsMissing: 'RollOver' }).getTime();
        },
        'addUtcYears 1': function(moment) {
            return addUtcYears(moment, 1).getTime();
        },
        startOfUtcDay: function(moment) {
            return startOfUtcDay(moment).getTime();
        },
        endOfUtcDay: function(moment) {
            return endOfUtcDay(moment).getTime();
        },
        getLastDayOfUtcMonth: function(moment) {
            return getLastDayOfUtcMonth(moment);
        },
    };
    const answers: Record<string, number[]> = {};
    for(const [description, call] of Object.entries(calls)) {
        answers[description] = moments.map(call);
    }
    return answers;
}

// What one process answers over the moments swept from firstYear to lastYear, as a child prints it for its parent.
export interface UtcAnswersInZoneInterface {
    // The machine zone's offset from `UTC` in minutes, as getTimezoneOffset reads it, mid January and mid July.
    readonly offsetsInMinutes: readonly number[];
    // Each site's reproduced answers, by the site's name.
    readonly reproduced: Record<string, number[]>;
    // The hand-written answers of each site that reads no local calendar, by the site's name.
    readonly handWrittenReadingNoLocalZone: Record<string, number[]>;
    // The names of the sites reading the local calendar whose hand-written answer differs from the reproduced one.
    readonly localSitesThatDisagree: string[];
    // What utcTimeMathAnswers answers.
    readonly functions: Record<string, number[]>;
}

export function utcAnswersInZone(firstYear: number, lastYear: number): UtcAnswersInZoneInterface {
    const moments = sweptMoments(firstYear, lastYear);
    const reproduced: Record<string, number[]> = {};
    const handWrittenReadingNoLocalZone: Record<string, number[]> = {};
    const localSitesThatDisagree: string[] = [];
    for(const site of UtcBillingSites) {
        const siteReproduced = moments.map(site.reproduced);
        const siteHandWritten = moments.map(site.handWritten);
        reproduced[site.name] = siteReproduced;
        if(!site.readsLocalZone) {
            handWrittenReadingNoLocalZone[site.name] = siteHandWritten;
        }
        else if(
            siteHandWritten.some(function(answer, index) {
                return answer !== siteReproduced[index];
            })
        ) {
            localSitesThatDisagree.push(site.name);
        }
    }
    return {
        offsetsInMinutes: [
            new Date(Date.UTC(firstYear, 0, 15)).getTimezoneOffset(),
            new Date(Date.UTC(firstYear, 6, 15)).getTimezoneOffset(),
        ],
        reproduced,
        handWrittenReadingNoLocalZone,
        localSitesThatDisagree,
        functions: utcTimeMathAnswers(moments),
    };
}
