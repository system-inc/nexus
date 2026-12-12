// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { builtinImportsReachedFrom, builtinImportText } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { decodeToml, type TomlTableInterface } from '@nexus/source/serialization/Toml';
import { TomlLocalDateTime } from '@nexus/source/serialization/TomlLocalDateTime';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// The root table of a document that must decode, so a case reads as the text and the value it means.
function decoded(text: string): TomlTableInterface {
    const decodeOutcome = decodeToml(text);
    if(decodeOutcome.outcome === 'Failure') {
        Assert.fail(`expected the text to decode, and it failed at ${decodeOutcome.message}`);
    }
    return decodeOutcome.value;
}

/*
 * Samples in the shapes of the wrangler.toml files a Cloudflare Worker deploys from, not their contents, which live in
 * a private repository while nexus is public: comments above tables and between array values, dotted keys and dotted
 * headers, arrays of inline tables over several lines, an inline table holding an array over several lines, trailing
 * whitespace, and arrays of tables. Each golden was checked against the smol-toml package's reading of its sample.
 */
Test.table(
    'decodes each wrangler sample to its golden',
    [
        { name: 'a worker with services, queues and routes', sample: 'WranglerWorkerSample' },
        { name: 'a worker that hosts a container', sample: 'WranglerContainerSample' },
        { name: 'a worker with migrations and rules', sample: 'WranglerMigrationsSample' },
    ],
    function(testContext, row) {
        testContext.golden(row.sample, decoded(testContext.readTestFile(`${row.sample}.toml`)));
    },
);

Test.group('tables', function() {
    Test.case('reads keys and values into the root table, whatever whitespace stands around them', function() {
        Assert.equal(decoded('title = "TOML Example"\n  indented\t=\t1\nempty=""\n'), {
            title: 'TOML Example',
            indented: 1,
            empty: '',
        });
    });

    Test.case('reads an empty document, and one of only comments and blank lines, as an empty table', function() {
        Assert.equal(decoded(''), {});
        Assert.equal(decoded('# nothing here\n\n   \n# still nothing'), {});
    });

    Test.case('reads bare, quoted and dotted keys, with whitespace around the dots', function() {
        Assert.equal(
            decoded(
                [
                    'bare_key-1 = 1',
                    '"quoted key" = 2',
                    '\'literal "key"\' = 3',
                    '"" = 4',
                    'site."google.com" = true',
                    'fruit . color = "yellow"',
                    '3.14159 = "pi"',
                ].join('\n'),
            ),
            {
                'bare_key-1': 1,
                'quoted key': 2,
                'literal "key"': 3,
                '': 4,
                site: { 'google.com': true },
                fruit: { color: 'yellow' },
                3: { 14159: 'pi' },
            },
        );
    });

    Test.case('reads headers, dotted headers, and a header for a table made implicitly earlier', function() {
        Assert.equal(decoded('[a.b.c]\nd = 1\n[ a . e ]\nf = 2\n[a]\ng = 3\n'), {
            a: { b: { c: { d: 1 } }, e: { f: 2 }, g: 3 },
        });
    });

    Test.case('lets a header define a table under one that dotted keys made', function() {
        Assert.equal(
            decoded('[fruit]\napple.color = "red"\napple.taste.sweet = true\n[fruit.apple.texture]\nsmooth = true\n'),
            {
                fruit: { apple: { color: 'red', taste: { sweet: true }, texture: { smooth: true } } },
            },
        );
    });

    Test.case('reads arrays of tables, with a sub-table and a nested array going into the last element', function() {
        Assert.equal(
            decoded(
                [
                    '[[fruits]]',
                    'name = "apple"',
                    '[fruits.physical]',
                    'color = "red"',
                    '[[fruits.varieties]]',
                    'name = "red delicious"',
                    '[[fruits.varieties]]',
                    'name = "granny smith"',
                    '[[fruits]]',
                    'name = "banana"',
                    '[[fruits.varieties]]',
                    'name = "plantain"',
                ].join('\n'),
            ),
            {
                fruits: [
                    {
                        name: 'apple',
                        physical: { color: 'red' },
                        varieties: [{ name: 'red delicious' }, { name: 'granny smith' }],
                    },
                    { name: 'banana', varieties: [{ name: 'plantain' }] },
                ],
            },
        );
    });

    Test.case('reads inline tables, empty and with dotted keys inside', function() {
        Assert.equal(
            decoded('name = { first = "Tom", last = "Preston-Werner" }\nnone = {}\nanimal = { type.name = "pug" }'),
            {
                name: { first: 'Tom', last: 'Preston-Werner' },
                none: {},
                animal: { type: { name: 'pug' } },
            },
        );
    });

    Test.case('keeps a key named __proto__ as a key like any other', function() {
        const table = decoded('__proto__ = 1\n[constructor]\nprototype = 2');
        Assert.true(Object.hasOwn(table, '__proto__'));
        Assert.equal(Object.getPrototypeOf(table), Object.prototype);
        Assert.equal(Object.keys(table), ['__proto__', 'constructor']);
    });

    Test.case('keeps keys in the order the text holds them', function() {
        Assert.equal(Object.keys(decoded('zebra = 1\napple = 2\n[middle]\n')), ['zebra', 'apple', 'middle']);
    });

    Test.case('reads line feeds and carriage return line feeds alike, and skips a byte-order mark', function() {
        Assert.equal(decoded('\uFEFFa = 1\r\n[b]\r\nc = """\r\none\r\ntwo"""\r\n'), { a: 1, b: { c: 'one\ntwo' } });
    });
});

Test.group('strings', function() {
    Test.case('reads every escape a basic string has', function() {
        Assert.equal(
            decoded(String.raw`text = "tab\t quote\" backslash\\ b\b f\f n\n r\r é\u00E9 snake\U0001F40D"`).text,
            'tab\t quote" backslash\\ b\b f\f n\n r\r éé snake🐍',
        );
    });

    Test.case('takes a literal string exactly as written', function() {
        Assert.equal(
            decoded(String.raw`path = 'C:\Users\nodejs\templates'`).path,
            String.raw`C:\Users\nodejs\templates`,
        );
    });

    Test.case('drops the line break after the opening quotes of a multi-line string', function() {
        Assert.equal(decoded('text = """\nRoses are red\nViolets are blue"""').text, 'Roses are red\nViolets are blue');
        Assert.equal(decoded("text = '''\nfirst\n   second\n'''").text, 'first\n   second\n');
    });

    Test.case('joins lines at a backslash that ends one, dropping the whitespace after it', function() {
        Assert.equal(
            decoded('text = """\nThe quick brown \\\n\n\n    fox jumps over \\  \n    the lazy dog."""').text,
            'The quick brown fox jumps over the lazy dog.',
        );
    });

    Test.case('keeps one or two quotes just before the closing ones', function() {
        Assert.equal(
            decoded('text = """Here are two quotation marks: "". Simple enough."""').text,
            'Here are two quotation marks: "". Simple enough.',
        );
        Assert.equal(
            decoded('text = """"This," she said, "is just a pointless statement.""""').text,
            '"This," she said, "is just a pointless statement."',
        );
        Assert.equal(decoded("text = '''Here are fifteen apostrophes: '''''").text, "Here are fifteen apostrophes: ''");
    });

    Test.case('keeps a tab inside a string, the one control character that needs no escape', function() {
        Assert.equal(decoded('text = "a\tb"').text, 'a\tb');
    });
});

Test.group('numbers and booleans', function() {
    Test.case('reads integers in every base, with underscores and signs', function() {
        Assert.equal(
            decoded(
                'a = +99\nb = 42\nc = 0\nd = -17\ne = 1_000\nf = 5_349_221\ng = 0xDEADBEEF\nh = 0xdead_beef\ni = 0o755\nj = 0b11010110\nk = -0',
            ),
            {
                a: 99,
                b: 42,
                c: 0,
                d: -17,
                e: 1000,
                f: 5349221,
                g: 0xdeadbeef,
                h: 0xdeadbeef,
                i: 0o755,
                j: 0b11010110,
                k: 0,
            },
        );
    });

    Test.case('reads an integer past what a number holds exactly as a bigint', function() {
        Assert.equal(
            decoded(
                'largest = 9_223_372_036_854_775_807\nsmallest = -9223372036854775808\nsafe = 9007199254740991\nunsafe = 9007199254740992',
            ),
            {
                largest: 9223372036854775807n,
                smallest: -9223372036854775808n,
                safe: 9007199254740991,
                unsafe: 9007199254740992n,
            },
        );
    });

    Test.case('reads floats with fractions, exponents and underscores', function() {
        Assert.equal(
            decoded(
                'a = +1.0\nb = 3.1415\nc = -0.01\nd = 5e+22\ne = 1e06\nf = -2E-2\ng = 6.626e-34\nh = 224_617.445_991_228',
            ),
            { a: 1, b: 3.1415, c: -0.01, d: 5e22, e: 1e6, f: -0.02, g: 6.626e-34, h: 224617.445991228 },
        );
    });

    Test.case('reads infinity, not a number, and a negative zero float', function() {
        const table = decoded('a = inf\nb = +inf\nc = -inf\nd = nan\ne = -nan\nf = -0.0');
        Assert.equal([table.a, table.b, table.c], [Infinity, Infinity, -Infinity]);
        Assert.true(Number.isNaN(table.d) && Number.isNaN(table.e));
        Assert.true(Object.is(table.f, -0));
    });

    Test.case('reads booleans', function() {
        Assert.equal(decoded('yes = true\nno = false'), { yes: true, no: false });
    });
});

Test.group('date-times', function() {
    Test.case('reads an offset date-time as the instant it names', function() {
        const table = decoded(
            'utc = 1979-05-27T07:32:00Z\nwest = 1979-05-27T00:32:00-07:00\nfraction = 1979-05-27T00:32:00.999999-07:00\nspace = 1979-05-27 07:32:00z',
        );
        Assert.equal(table, {
            utc: new Date('1979-05-27T07:32:00.000Z'),
            west: new Date('1979-05-27T07:32:00.000Z'),
            fraction: new Date('1979-05-27T07:32:00.999Z'),
            space: new Date('1979-05-27T07:32:00.000Z'),
        });
    });

    Test.case('reads a year before 100 as itself, not as one in the 1900s', function() {
        Assert.equal(decoded('early = 0099-01-01T00:00:00Z').early, new Date('0099-01-01T00:00:00.000Z'));
    });

    Test.case('reads local date-times, dates and times as their kind and text, with the delimiter made T', function() {
        Assert.equal(
            decoded(
                'a = 1979-05-27T07:32:00\nb = 1979-05-27 00:32:00.999999\nc = 1979-05-27\nd = 07:32:00\ne = 00:32:00.5',
            ),
            {
                a: new TomlLocalDateTime('LocalDateTime', '1979-05-27T07:32:00'),
                b: new TomlLocalDateTime('LocalDateTime', '1979-05-27T00:32:00.999999'),
                c: new TomlLocalDateTime('LocalDate', '1979-05-27'),
                d: new TomlLocalDateTime('LocalTime', '07:32:00'),
                e: new TomlLocalDateTime('LocalTime', '00:32:00.5'),
            },
        );
    });

    Test.case('encodes a local date-time to JSON as its text', function() {
        Assert.equal(JSON.stringify(decoded('day = 2024-02-29')), '{"day":"2024-02-29"}');
    });
});

Test.group('arrays', function() {
    Test.case('reads arrays of mixed types, nested, over several lines with comments and a trailing comma', function() {
        Assert.equal(
            decoded('values = [\n  1, # one\n  "two",\n  [3.0, { four = 4 }],\n  # a comment line\n]\nempty = [ ]'),
            {
                values: [1, 'two', [3, { four: 4 }]],
                empty: [],
            },
        );
    });
});

/*
 * Text that breaks the specification, each answering a failure at the line and column where reading stopped. The
 * cases follow the specification's own examples of what is invalid.
 */
Test.table(
    'refuses invalid text, naming the line and column',
    [
        { name: 'a key with no value', text: 'key = # INVALID', line: 1, column: 7 },
        {
            name: 'a key and value with no line break between them',
            text: 'first = "Tom" last = "Preston-Werner"',
            line: 1,
            column: 15,
        },
        { name: 'a key with no =', text: 'a = 1\nkey "value"', line: 2, column: 5 },
        { name: 'a bare key with a character it cannot hold', text: 'ключ = 1', line: 1, column: 1 },
        { name: 'an empty bare key', text: '= "no key name"', line: 1, column: 1 },
        { name: 'a key defined twice', text: 'name = "Tom"\nname = "Pradyun"', line: 2, column: 1 },
        {
            name: 'a bare and a quoted key that are the same',
            text: 'spelling = "favorite"\n"spelling" = "favourite"',
            line: 2,
            column: 1,
        },
        {
            name: 'a key over a value made a table',
            text: 'fruit.apple = 1\nfruit.apple.smooth = true',
            line: 2,
            column: 1,
        },
        {
            name: 'a table defined twice',
            text: '[fruit]\napple = "red"\n\n[fruit]\norange = "orange"',
            line: 4,
            column: 1,
        },
        {
            name: 'a header for a table a key made',
            text: '[fruit]\napple = "red"\n\n[fruit.apple]\ntexture = "smooth"',
            line: 4,
            column: 1,
        },
        {
            name: 'a header for a table dotted keys made',
            text: '[fruit]\napple.color = "red"\n[fruit.apple]',
            line: 3,
            column: 1,
        },
        {
            name: 'dotted keys adding to a table a header defined',
            text: '[a.b.c]\nz = 9\n[a]\nb.c.t = 1',
            line: 4,
            column: 1,
        },
        {
            name: 'a header adding to an inline table',
            text: 'type = { name = "Nail" }\n[type.edible]',
            line: 2,
            column: 1,
        },
        {
            name: 'a dotted key adding to an inline table',
            text: 'type = { name = "Nail" }\ntype.edible = false',
            line: 2,
            column: 1,
        },
        { name: 'an array of tables over a static array', text: 'fruits = []\n\n[[fruits]]', line: 3, column: 1 },
        {
            name: 'a table header over an array of tables',
            text: '[[fruits]]\nname = "apple"\n[fruits]',
            line: 3,
            column: 1,
        },
        { name: 'an inline table over several lines', text: 'point = { x = 1,\ny = 2 }', line: 1, column: 17 },
        { name: 'an inline table with a trailing comma', text: 'point = { x = 1, }', line: 1, column: 18 },
        { name: 'an array missing a comma', text: 'list = [1 2]', line: 1, column: 11 },
        { name: 'an array that never closes', text: 'list = [1, 2', line: 1, column: 13 },
        { name: 'an unquoted string', text: 'name = Tom', line: 1, column: 8 },
        { name: 'a string that runs past its line', text: 'text = "one\ntwo"', line: 1, column: 12 },
        { name: 'an escape TOML does not have', text: 'text = "\\x41"', line: 1, column: 9 },
        { name: 'a surrogate as an escape', text: 'text = "\\uD800"', line: 1, column: 9 },
        { name: 'a raw control character in a string', text: 'text = "a\u0001b"', line: 1, column: 10 },
        { name: 'three quotes inside a multi-line string', text: 'text = """a""""""', line: 1, column: 12 },
        { name: 'a multi-line string as a key', text: '"""key""" = 1', line: 1, column: 1 },
        { name: 'an integer with a leading zero', text: 'number = 012', line: 1, column: 10 },
        { name: 'an underscore not between digits', text: 'number = 1__000', line: 1, column: 10 },
        { name: 'a sign on a hexadecimal integer', text: 'number = +0xFF', line: 1, column: 10 },
        { name: 'an integer past 64 bits', text: 'number = 9223372036854775808', line: 1, column: 10 },
        { name: 'a float with no digit before its point', text: 'number = .7', line: 1, column: 10 },
        { name: 'a float with no digit after its point', text: 'number = 7.', line: 1, column: 10 },
        { name: 'a date no calendar has', text: 'day = 2023-02-29', line: 1, column: 7 },
        { name: 'a time no clock has', text: 'time = 24:00:00', line: 1, column: 8 },
        { name: 'a time with no seconds', text: 'time = 07:32', line: 1, column: 8 },
        { name: 'a control character in a comment', text: '# a\u007f comment', line: 1, column: 4 },
        { name: 'a lone carriage return', text: 'a = 1\rb = 2', line: 1, column: 6 },
        { name: 'a header that never closes', text: '[table', line: 1, column: 7 },
        { name: 'an array of tables header with a space between its brackets', text: '[[table] ]', line: 1, column: 8 },
        { name: 'a column counted in characters past an emoji', text: 'emoji = "😀" junk', line: 1, column: 13 },
    ],
    function(testContext, row) {
        const decodeOutcome = decodeToml(row.text);
        Assert.equal(decodeOutcome.outcome, 'Failure');
        if(decodeOutcome.outcome === 'Failure') {
            Assert.equal(
                { failure: decodeOutcome.failure, line: decodeOutcome.line, column: decodeOutcome.column },
                { failure: 'InvalidToml', line: row.line, column: row.column },
                decodeOutcome.message,
            );
            Assert.contains(decodeOutcome.message, `line ${row.line}, column ${row.column}: `);
        }
    },
);

Test.case('refuses arrays nested deeper than it reads, rather than overflowing the stack', function() {
    const decodeOutcome = decodeToml(`deep = ${'['.repeat(100_000)}`);
    Assert.equal(decodeOutcome.outcome, 'Failure');
    if(decodeOutcome.outcome === 'Failure') {
        Assert.contains(decodeOutcome.message, 'nest deeper than');
    }
});

Test.case('loads no module built into Node, so a Worker lacking Node compatibility loads it', function() {
    Assert.empty(
        builtinImportsReachedFrom(nexusRoot, 'source/serialization/Toml.ts').map(builtinImportText),
        'Toml.ts decodes wrangler.toml inside a Worker, so nothing it loads may load a module built into Node',
    );
});
