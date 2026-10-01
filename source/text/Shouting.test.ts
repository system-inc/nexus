// Dependencies - Nexus
import { maskCodeAndCommands } from '@nexus/source/text/Shouting';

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
