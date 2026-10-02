// Dependencies - Nexus
import { isShoutedToken, maskCodeAndCommands } from '@nexus/source/text/Shouting';

describe('isShoutedToken', function() {
    // The five acronyms cohere's Go port learned on 2026-10-01 (a4c636e). The two engines read one
    // list, so a name missing here is a finding ESLint makes and cohere does not.
    it('reads the acronyms cohere learned as names', function() {
        for(const acronym of ['ARP', 'CAF', 'CDATA', 'FHIR', 'TUI']) {
            expect(isShoutedToken(acronym)).toBe(false);
        }
    });

    // The control: an ordinary raised word is still shouting, so the case above can fail.
    it('still reads a raised word as shouting', function() {
        expect(isShoutedToken('NEVER')).toBe(true);
    });
});

describe('maskCodeAndCommands', function() {
    // A quoted all-caps phrase names a literal (an SQL clause, a status), so it is masked like code.
    it('masks a quoted all-caps phrase, spaces and all', function() {
        expect(maskCodeAndCommands("use 'RENAME COLUMN' here")).not.toContain('RENAME');
    });

    // The same words unquoted are still visible to the shouting check.
    it('leaves bare capitals visible', function() {
        expect(maskCodeAndCommands('RENAME COLUMN here')).toContain('RENAME');
    });

    // An apostrophe in prose must not pair with a later quote and hide the shouting between them.
    it('does not pair prose apostrophes across words', function() {
        expect(maskCodeAndCommands("the caller's job and you must NOT do it'")).toContain('NOT');
    });
});
