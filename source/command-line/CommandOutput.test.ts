// Dependencies - Nexus
import {
    commandLineInterfaceBar,
    commandLineInterfaceBox,
    commandLineInterfaceColumnChart,
    commandLineInterfaceDividerText,
    commandLineInterfaceJsonText,
    commandLineInterfacePadVisible,
    commandLineInterfaceSectionText,
    commandLineInterfaceSubsectionText,
    commandLineInterfaceTable,
} from '@nexus/source/command-line/CommandOutput';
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

Test.group('the headings and JSON as text', function() {
    Test.case('renders a section inside rules, with a blank line above and, once written, below', function() {
        const rule = '═'.repeat(42);
        Assert.equal(commandLineInterfaceSectionText('Totals'), `\n${rule}\n  Totals\n${rule}\n`);
    });

    Test.case('renders a divider after a blank line', function() {
        Assert.equal(commandLineInterfaceDividerText(), `\n${'='.repeat(22)}`);
    });

    Test.case('renders a subsection with its count when it has one', function() {
        Assert.equal(commandLineInterfaceSubsectionText('Accounts'), '--- Accounts ---');
        Assert.equal(commandLineInterfaceSubsectionText('Accounts', 12), '--- Accounts (12) ---');
    });

    Test.case('renders a value as JSON indented by two spaces', function() {
        Assert.equal(commandLineInterfaceJsonText({ port: 3, up: true }), '{\n  "port": 3,\n  "up": true\n}');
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

Test.group('commandLineInterfaceBar', function() {
    Test.table(
        'draws the value in eighths of a column',
        [
            { name: 'three quarters of the width', value: 3, maximum: 4, expected: '████▌' },
            { name: 'the whole width', value: 4, maximum: 4, expected: '██████' },
            { name: 'past the maximum, stopping at the width', value: 9, maximum: 4, expected: '██████' },
            { name: 'a sliver too small to round to an eighth', value: 0.001, maximum: 4, expected: '▏' },
            { name: 'zero', value: 0, maximum: 4, expected: '' },
            { name: 'a negative value', value: -2, maximum: 4, expected: '' },
            { name: 'a value that is not a number', value: Number.NaN, maximum: 4, expected: '' },
            { name: 'a maximum of zero', value: 2, maximum: 0, expected: '' },
        ],
        function(testContext, row) {
            Assert.equal(commandLineInterfaceBar(row.value, row.maximum, 6), row.expected);
        },
    );

    Test.case('fills the columns past the bar with the track, so every bar is the full width', function() {
        Assert.equal(commandLineInterfaceBar(1, 4, 6, { track: '·' }), '█▌····');
        Assert.equal(commandLineInterfaceBar(0, 4, 6, { track: '·' }), '······');
        Assert.equal(commandLineInterfaceBar(4, 4, 6, { track: '·' }), '██████');
    });

    Test.case('refuses a track that is not one column wide', function() {
        Assert.throws(
            function() {
                commandLineInterfaceBar(1, 4, 6, { track: '--' });
            },
            { name: 'RangeError', message: "a bar's track is one column wide, not '--'" },
        );
    });

    Test.case('refuses a width that is not a whole number', function() {
        Assert.throws(
            function() {
                commandLineInterfaceBar(1, 4, 2.5);
            },
            { name: 'RangeError', message: 'the bar width is a whole number from 0, not 2.5' },
        );
    });
});

Test.group('commandLineInterfaceColumnChart', function() {
    Test.case('draws columns from zero in eighths, the maximum and zero on the axis, and labels beneath', function() {
        const chart = commandLineInterfaceColumnChart(
            [
                { label: 'M', value: 4 },
                { label: 'T', value: 0 },
                { label: 'W', value: 12 },
                { label: 'T', value: 9 },
            ],
            { height: 2 },
        );
        Assert.equal(chart.split('\n'), ['12 │  █▄', '   │▅ ██', ' 0 └────', '    M W']);
    });

    Test.case('labels every point whose label fits beside its neighbour', function() {
        const chart = commandLineInterfaceColumnChart(
            [
                { label: 'a', value: 1 },
                { label: 'b', value: 2 },
            ],
            { height: 1, columnWidth: 2 },
        );
        Assert.equal(chart.split('\n').at(-1), '   a b');
    });

    Test.case('thins labels to every other point at an even rhythm, leaving off one past the right edge', function() {
        const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        const chart = commandLineInterfaceColumnChart(
            days.map(function(day, index) {
                return { label: day, value: index + 1 };
            }),
            { height: 1, columnWidth: 2 },
        );
        Assert.equal(chart.split('\n').at(-1), '   Mon Wed Fri');
    });

    Test.case('draws at least an eighth for a value far below the maximum, so it never reads as none', function() {
        const chart = commandLineInterfaceColumnChart(
            [
                { label: '', value: 1000 },
                { label: '', value: 1 },
            ],
            { height: 1 },
        );
        Assert.equal(chart.split('\n')[0], '1000 │█▁');
    });

    Test.case('widens each column to the column width', function() {
        const chart = commandLineInterfaceColumnChart([{ label: '', value: 1 }], { height: 1, columnWidth: 3 });
        Assert.equal(chart.split('\n'), ['1 │███', '0 └───']);
    });

    Test.case('writes the axis with the given format, and draws nothing above zero for points at zero', function() {
        const chart = commandLineInterfaceColumnChart(
            [
                { label: '', value: 0 },
                { label: '', value: Number.POSITIVE_INFINITY },
            ],
            {
                height: 1,
                formatValue: function(value) {
                    return `${String(value)}ms`;
                },
            },
        );
        Assert.equal(chart.split('\n'), ['0ms │', '0ms └──']);
    });

    Test.case('rounds an axis value to two decimals by default', function() {
        const chart = commandLineInterfaceColumnChart([{ label: '', value: 0.12345 }], { height: 1 });
        Assert.equal(chart.split('\n')[0], '0.12 │█');
    });

    Test.case('draws nothing for no points', function() {
        Assert.equal(commandLineInterfaceColumnChart([]), '');
    });

    Test.case('refuses a height below one', function() {
        Assert.throws(
            function() {
                commandLineInterfaceColumnChart([{ label: 'a', value: 1 }], { height: 0 });
            },
            { name: 'RangeError', message: 'the chart height is a whole number from 1, not 0' },
        );
    });
});

Test.group('commandLineInterfaceBox', function() {
    Test.case('draws lines in a rounded box with the title set into its top border', function() {
        Assert.equal(commandLineInterfaceBox(['12 open', '40 closed'], { title: 'Totals' }).split('\n'), [
            '╭─ Totals ──╮',
            '│ 12 open   │',
            '│ 40 closed │',
            '╰───────────╯',
        ]);
    });

    Test.table(
        'sets the title at the end it is aligned to',
        [
            { name: 'left', titleAlignment: 'Left', expected: '╭─ T ────╮' },
            { name: 'center', titleAlignment: 'Center', expected: '╭── T ───╮' },
            { name: 'right', titleAlignment: 'Right', expected: '╭──── T ─╮' },
        ] as const,
        function(testContext, row) {
            const box = commandLineInterfaceBox('x', { title: 'T', titleAlignment: row.titleAlignment, width: 10 });
            Assert.equal(box.split('\n')[0], row.expected);
        },
    );

    Test.table(
        'draws with each border',
        [
            { name: 'solid', border: 'Solid', expected: ['┌───┐', '│ x │', '└───┘'] },
            { name: 'double', border: 'Double', expected: ['╔═══╗', '║ x ║', '╚═══╝'] },
            { name: 'bold', border: 'Bold', expected: ['┏━━━┓', '┃ x ┃', '┗━━━┛'] },
            { name: 'classic', border: 'Classic', expected: ['+---+', '| x |', '+---+'] },
        ] as const,
        function(testContext, row) {
            Assert.equal(commandLineInterfaceBox('x', { border: row.border }).split('\n'), [...row.expected]);
        },
    );

    Test.case('splits text into lines and aligns colored and wide lines on what the terminal draws', function() {
        const box = commandLineInterfaceBox(`${TerminalColor.red('ok')}\n漢字`, { padding: 0 });
        Assert.equal(terminalPlainText(box).split('\n'), ['╭────╮', '│ok  │', '│漢字│', '╰────╯']);
    });

    Test.case('widens to the width asked for, and past it for content that would not fit', function() {
        Assert.equal(commandLineInterfaceBox('x', { width: 9 }).split('\n')[1], '│ x     │');
        Assert.equal(commandLineInterfaceBox('a long line', { width: 4 }).split('\n')[1], '│ a long line │');
    });

    Test.case('widens for a title longer than the content, keeping border on both sides of it', function() {
        Assert.equal(commandLineInterfaceBox('x', { title: 'A long title' }).split('\n'), [
            '╭─ A long title ─╮',
            '│ x              │',
            '╰────────────────╯',
        ]);
    });

    Test.case('refuses a negative padding', function() {
        Assert.throws(
            function() {
                commandLineInterfaceBox('x', { padding: -1 });
            },
            { name: 'RangeError', message: 'the box padding is a whole number from 0, not -1' },
        );
    });
});
