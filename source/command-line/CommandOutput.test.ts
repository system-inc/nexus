// Dependencies - Nexus
import { commandLineInterfacePadVisible, commandLineInterfaceTable } from '@nexus/source/command-line/CommandOutput';
import { TerminalColor, terminalPlainText, terminalVisibleLength } from '@nexus/source/command-line/TerminalColor';

describe('terminalVisibleLength', function() {
    it('discounts color sequences, which take no columns', function() {
        expect(terminalVisibleLength(TerminalColor.dim('forwarding'))).toBe(10);
    });

    it('measures plain text as its length', function() {
        expect(terminalVisibleLength('port 3')).toBe(6);
    });
});

describe('terminalPlainText', function() {
    it('removes every color and keeps the text', function() {
        expect(terminalPlainText(`${TerminalColor.yellow('⊘')} ${TerminalColor.red('discarding')}`)).toBe(
            '⊘ discarding',
        );
    });
});

describe('commandLineInterfacePadVisible', function() {
    it('pads a colored value to the same visible width as a plain one', function() {
        const colored = commandLineInterfacePadVisible(TerminalColor.green('up'), 6);
        expect(terminalVisibleLength(colored)).toBe(6);
        expect(terminalPlainText(colored)).toBe('up    ');
    });

    it('pads before the text for the Right alignment', function() {
        expect(commandLineInterfacePadVisible('42', 5, 'Right')).toBe('   42');
    });

    it('never truncates text already past the width', function() {
        expect(commandLineInterfacePadVisible('forwarding', 4)).toBe('forwarding');
    });
});

describe('commandLineInterfaceTable', function() {
    const rows = [
        { port: 3, state: TerminalColor.yellow('discarding'), name: 'Storage - Living TV - Sonos' },
        { port: 25, state: 'forwarding', name: 'Storage - Professional 48 Switch' },
    ];

    it('aligns colored and plain cells on their visible width', function() {
        const table = commandLineInterfaceTable(rows, [
            { title: 'Port', value: (row) => String(row.port), alignment: 'Right' },
            { title: 'STP', value: (row) => row.state },
            { title: 'Connected', value: (row) => row.name },
        ]);
        expect(terminalPlainText(table).split('\n')).toEqual([
            'Port  STP         Connected',
            '   3  discarding  Storage - Living TV - Sonos',
            '  25  forwarding  Storage - Professional 48 Switch',
        ]);
    });

    it('leaves no trailing spaces when the last column is short', function() {
        const table = commandLineInterfaceTable(rows, [
            { title: 'Name', value: (row) => row.name },
            { title: 'Port', value: (row) => String(row.port) },
        ]);
        for(const line of terminalPlainText(table).split('\n')) {
            expect(line).toBe(line.trimEnd());
        }
    });
});
