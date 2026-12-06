// Takes a lay from an explain report the way contract/Report.md's Taking a lay says, so a runner lays a box only from
// what the base's own steward declared, never from the code under judgment describing itself to its judge.

// Dependencies - Nexus
import type { LayInterface } from '@nexus/source/steward/report/StewardReportObjects';
import { readFile } from '@nexus/source/steward/report/StewardReportReader';

// Why a lay isn't taken, one of Report.md's Taking a lay table, in the table's order.
export type LayReasonType = 'ReportUnread' | 'LayFromCandidate';

// What taking a lay answers: the lay, None when the declaration holds none, or Refused with the first reason that
// holds.
export type LayAnswerType =
    | { readonly answer: 'Taken'; readonly lay: LayInterface }
    | { readonly answer: 'None' }
    | { readonly answer: 'Refused'; readonly reason: LayReasonType };

/**
 * Takes the lay from report, an explain report as `--report <path>` writes it, for a job placed for base, the commit
 * the runner is placing it for. The report is read as Reading says, handed no exit. A report that reads as none,
 * isn't an Explain, or whose outcome isn't Passed is ReportUnread, since an explain that didn't pass, such as one cut
 * off before its End, isn't trusted to describe anything. One whose Begin doesn't name base as the commit its
 * steward was built from is LayFromCandidate, checked before the declaration is read for a lay, since a steward not
 * built from the base isn't trusted to say what a box needs, nor that it needs nothing.
 */
export function takeLay(report: Uint8Array, base: string): LayAnswerType {
    const result = readFile(report, {});
    const begin = result.answer === 'Read' && result.outcome === 'Passed' ? result.objects[0]?.object : undefined;
    if(begin?.type !== 'Begin' || begin.command !== 'Explain') {
        return { answer: 'Refused', reason: 'ReportUnread' };
    }
    if(begin.builtFrom !== base) {
        return { answer: 'Refused', reason: 'LayFromCandidate' };
    }
    const declaration = result.objects.find(function(read) {
        return read.object.type === 'Declaration';
    })?.object;
    if(declaration?.type !== 'Declaration' || declaration.lay === undefined) {
        return { answer: 'None' };
    }
    return { answer: 'Taken', lay: declaration.lay };
}
