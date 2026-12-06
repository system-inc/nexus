// Dependencies - Nexus
import { commandLineInterfacePadVisible, commandLineInterfaceTable } from '@nexus/source/command-line/CommandOutput';
import { TerminalColor, terminalPlainText, terminalVisibleLength } from '@nexus/source/command-line/TerminalColor';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('terminalVisibleLength', function() {
    Test.case('discounts color sequences, which take no columns', function() {
        Assert.equal(terminalVisibleLength(TerminalColor.dim('forwarding')), 10);
    });

    Test.case('measures plain text as its length', function() {
        Assert.equal(terminalVisibleLength('port 3'), 6);
    });
});

Test.group('terminalPlainText', function() {
    Test.case('removes every color and keeps the text', function() {
        Assert.equal(
            terminalPlainText(`${TerminalColor.yellow('⊘')} ${TerminalColor.red('discarding')}`),
            '⊘ discarding',
        );
    });
});

Test.group('commandLineInterfacePadVisible', function() {
    Test.case('pads a colored value to the same visible width as a plain one', function() {
        const colored = commandLineInterfacePadVisible(TerminalColor.green('up'), 6);
        Assert.equal(terminalVisibleLength(colored), 6);
        Assert.equal(terminalPlainText(colored), 'up    ');
    });

    Test.case('pads before the text for the Right alignment', function() {
        Assert.equal(commandLineInterfacePadVisible('42', 5, 'Right'), '   42');
    });

    Test.case('never truncates text already past the width', function() {
        Assert.equal(commandLineInterfacePadVisible('forwarding', 4), 'forwarding');
    });
});

const rows = [
    { port: 3, state: TerminalColor.yellow('discarding'), name: 'Storage - Living TV - Sonos' },
    { port: 25, state: 'forwarding', name: 'Storage - Professional 48 Switch' },
];

Test.group('commandLineInterfaceTable', function() {
    Test.case('aligns colored and plain cells on their visible width', function() {
        const table = commandLineInterfaceTable(rows, [
            { title: 'Port', value: (row) => String(row.port), alignment: 'Right' },
            { title: 'STP', value: (row) => row.state },
            { title: 'Connected', value: (row) => row.name },
        ]);
        Assert.equal(terminalPlainText(table).split('\n'), [
            'Port  STP         Connected',
            '   3  discarding  Storage - Living TV - Sonos',
            '  25  forwarding  Storage - Professional 48 Switch',
        ]);
    });

    Test.case('leaves no trailing spaces when the last column is short', function() {
        const table = commandLineInterfaceTable(rows, [
            { title: 'Name', value: (row) => row.name },
            { title: 'Port', value: (row) => String(row.port) },
        ]);
        for(const line of terminalPlainText(table).split('\n')) {
            Assert.equal(line, line.trimEnd());
        }
    });
});
