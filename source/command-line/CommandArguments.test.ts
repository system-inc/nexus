// Dependencies - Nexus
import { commandArgumentFlags, requiredStringFlag, stringFlag } from '@nexus/source/command-line/CommandArguments';

describe('stringFlag', function() {
    it('reads a flag given a value', function() {
        expect(stringFlag(commandArgumentFlags(['--name=ahra']), 'name', 'fallback')).toBe('ahra');
        expect(stringFlag(commandArgumentFlags(['--name', 'ahra']), 'name', 'fallback')).toBe('ahra');
    });

    it('falls back when the flag is missing', function() {
        expect(stringFlag(commandArgumentFlags([]), 'name', 'fallback')).toBe('fallback');
        expect(stringFlag(commandArgumentFlags([]), 'name')).toBeUndefined();
    });

    it('falls back when the flag is given empty, since an empty flag is no flag', function() {
        expect(stringFlag(commandArgumentFlags(['--name=']), 'name', 'fallback')).toBe('fallback');
        expect(stringFlag(commandArgumentFlags(['--name=']), 'name')).toBeUndefined();
    });

    it('agrees with requiredStringFlag, which refuses an empty flag', function() {
        expect(function() {
            requiredStringFlag(commandArgumentFlags(['--name=']), 'name');
        }).toThrow('Missing required --name <value>');
    });
});
