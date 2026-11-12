// Dependencies - Nexus
import {
    commandArgumentChoice,
    commandArgumentFlags,
    optionalStringFlag,
    requiredStringFlag,
    stringFlag,
    unknownCommandArgumentFlag,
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

describe('optionalStringFlag', function() {
    it('reads a flag given a value, in either form', function() {
        expect(optionalStringFlag(commandArgumentFlags(['--cpc', '2.50']), 'cpc')).toBe('2.50');
        expect(optionalStringFlag(commandArgumentFlags(['--cpc=2.50']), 'cpc')).toBe('2.50');
    });

    it('returns undefined when the flag is left out', function() {
        expect(optionalStringFlag(commandArgumentFlags(['--status', 'ENABLED']), 'cpc')).toBeUndefined();
    });

    it('refuses a bare flag rather than reading it as true or as absent', function() {
        expect(function() {
            optionalStringFlag(commandArgumentFlags(['--cpc']), 'cpc');
        }).toThrow('--cpc was given without a value, pass --cpc <value>');
        expect(function() {
            optionalStringFlag(commandArgumentFlags(['--cpc', '--status', 'ENABLED']), 'cpc');
        }).toThrow('--cpc was given without a value, pass --cpc <value>');
    });

    it('refuses an empty flag the same way', function() {
        expect(function() {
            optionalStringFlag(commandArgumentFlags(['--cpc=']), 'cpc');
        }).toThrow('--cpc was given without a value, pass --cpc <value>');
    });

    it('reads a flag named like an object prototype member as left out', function() {
        expect(optionalStringFlag(commandArgumentFlags([]), 'constructor')).toBeUndefined();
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

describe('unknownCommandArgumentFlag', function() {
    const knownFlags = ['--json', '--task'];

    it('answers null when every flag is known, a word that is no flag passed over', function() {
        expect(unknownCommandArgumentFlag(['proof', '--task', 'b8hgwg6', '--json'], knownFlags)).toBeNull();
        expect(unknownCommandArgumentFlag([], knownFlags)).toBeNull();
    });

    it('matches a --flag=value by its flag', function() {
        expect(unknownCommandArgumentFlag(['--task=b8hgwg6'], knownFlags)).toBeNull();
        expect(unknownCommandArgumentFlag(['--stat=Queued'], knownFlags)).toBe('--stat');
    });

    it('answers the first unknown flag, whether first or later', function() {
        expect(unknownCommandArgumentFlag(['--stat', 'Queued', '--json'], knownFlags)).toBe('--stat');
        expect(unknownCommandArgumentFlag(['--json', '--task', 'x', '--folow', '--quite'], knownFlags)).toBe('--folow');
    });

    it('reads nothing after a bare --, which is body', function() {
        expect(unknownCommandArgumentFlag(['--json', '--', 'go', 'test', '--count=1'], knownFlags)).toBeNull();
        expect(unknownCommandArgumentFlag(['--stat', '--', '--json'], knownFlags)).toBe('--stat');
    });
});
