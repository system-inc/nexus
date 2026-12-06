// How the report writes a Failure's lines: held to a Failure's bounds.

// Dependencies - Nexus
import { LinesBound, TextBound } from '@nexus/source/steward/report/StewardReportShape';
import { shortenToCodePoints } from '@nexus/source/text/String';

// Holds a tool's lines to a Failure's bounds, as the writer does: its last lines, since they say most about a
// failure, at most 30, each at most 400 characters. Past 30, the first line kept says how many came before and from
// how many, and a longer line keeps its start and says it was cut.
export function failureLines(lines: readonly string[]): string[] {
    let kept: readonly string[] = lines;
    if(lines.length > LinesBound) {
        const last = lines.slice(lines.length - (LinesBound - 1));
        const marker = `[the first ${String(lines.length - last.length)} lines cut, from ${String(lines.length)}]`;
        kept = [marker, ...last];
    }
    return kept.map((line) => shortenToCodePoints(line, TextBound));
}
