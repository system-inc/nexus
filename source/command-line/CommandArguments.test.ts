// Dependencies - Nexus
import {
    commandArgumentChoice,
    commandArgumentFlags,
    requiredStringFlag,
    stringFlag,
} from '@nexus/source/command-line/CommandArguments';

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

describe('commandArgumentChoice', function() {
    const qualities = ['Low', 'Medium', 'High'] as const;

    it('returns the valid value as listed, matching without regard to case', function() {
        expect(commandArgumentChoice('--quality', 'Medium', qualities, 'High')).toBe('Medium');
        expect(commandArgumentChoice('--quality', 'low', qualities, 'High')).toBe('Low');
    });

    it('takes the fallback when the value is absent or empty, and undefined when there is none', function() {
        expect(commandArgumentChoice('--quality', undefined, qualities, 'High')).toBe('High');
        expect(commandArgumentChoice('--quality', '', qualities, 'High')).toBe('High');
        expect(commandArgumentChoice('--quality', undefined, qualities)).toBeUndefined();
    });

    it('exits naming the valid values when the value is not one of them', function() {
        const exit = jest.spyOn(process, 'exit').mockImplementation(function(code) {
            throw new Error(`exit ${String(code)}`);
        });
        const error = jest.spyOn(console, 'error').mockReturnValue(undefined);
        expect(function() {
            commandArgumentChoice('--quality', 'Ultra', qualities, 'High');
        }).toThrow('exit 1');
        expect(error).toHaveBeenCalledWith('Unknown --quality Ultra. Valid values: Low, Medium, High');
        exit.mockRestore();
        error.mockRestore();
    });
});
