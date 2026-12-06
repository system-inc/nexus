// Takes an install from an explain report the way contract/Report.md's Taking an install says, so a runner fills a box
// only from what the base's own steward declared, never from the code under judgment describing itself to its judge.

// Dependencies - Nexus
import type { InstallInterface } from '@nexus/source/steward/report/StewardReportObjects';
import { readFile } from '@nexus/source/steward/report/StewardReportReader';

// Why an install isn't taken, one of Report.md's Taking an install table, in the table's order.
export type InstallReasonType = 'ReportUnread' | 'InstallFromCandidate';

// What taking an install answers: the install, None when the declaration holds none, or Refused with the first reason that
// holds.
export type InstallAnswerType =
    | { readonly answer: 'Taken'; readonly install: InstallInterface }
    | { readonly answer: 'None' }
    | { readonly answer: 'Refused'; readonly reason: InstallReasonType };

/**
 * Takes the install from report, an explain report as `--report <path>` writes it, for a job placed for base, the commit
 * the runner is placing it for. The report is read as Reading says, handed no exit. A report that reads as none,
 * isn't an Explain, or whose outcome isn't Passed is ReportUnread, since an explain that didn't pass, such as one cut
 * off before its End, isn't trusted to describe anything. One whose Begin doesn't name base as the commit its
 * steward was built from is InstallFromCandidate, checked before the declaration is read for an install, since a steward not
 * built from the base isn't trusted to say what a box needs, nor that it needs nothing.
 */
export function takeInstall(report: Uint8Array, base: string): InstallAnswerType {
    const result = readFile(report, {});
    const begin = result.answer === 'Read' && result.outcome === 'Passed' ? result.objects[0]?.object : undefined;
    if(begin?.type !== 'Begin' || begin.command !== 'Explain') {
        return { answer: 'Refused', reason: 'ReportUnread' };
    }
    if(begin.builtFrom !== base) {
        return { answer: 'Refused', reason: 'InstallFromCandidate' };
    }
    const declaration = result.objects.find(function(read) {
        return read.object.type === 'Declaration';
    })?.object;
    if(declaration?.type !== 'Declaration' || declaration.install === undefined) {
        return { answer: 'None' };
    }
    return { answer: 'Taken', install: declaration.install };
}
