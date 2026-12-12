// Holds readStatementText to what a statement's SQL asks to be bound, passing over what is quoted or commented out.

// Dependencies - Nexus
import { readStatementText } from '@nexus/source/databases/database-sqlite/DatabaseSqliteStatementText';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('readStatementText', function() {
    Test.case('names each named parameter once, without its prefix, in the order first written', function() {
        Assert.equal(readStatementText('SELECT @a, :b, $c, @a FROM t WHERE x = @b').namedParameters, ['a', 'b', 'c']);
    });

    Test.case('counts each bare ? and takes a ?NNN as its own number, as SQLite numbers them', function() {
        Assert.equal(readStatementText('INSERT INTO t VALUES (?, ?, ?)').positionalCount, 3);
        Assert.equal(readStatementText('SELECT ?2, ?1').positionalCount, 2);
        Assert.equal(readStatementText('SELECT ?3, ?').positionalCount, 4);
        Assert.equal(readStatementText('SELECT @a, ?').positionalCount, 1);
        Assert.equal(readStatementText('SELECT 1').positionalCount, 0);
    });

    Test.case('numbers the parameters as SQLite does, saying what binds each number', function() {
        Assert.equal(readStatementText('SELECT ?, ?').parameterSlots, [
            { kind: 'Positional', position: 1 },
            { kind: 'Positional', position: 2 },
        ]);
        Assert.equal(readStatementText('SELECT * FROM t WHERE a = $a AND b > ? AND c = @c AND d = $a').parameterSlots, [
            { kind: 'Named', name: 'a' },
            { kind: 'Positional', position: 1 },
            { kind: 'Named', name: 'c' },
        ]);
        Assert.equal(readStatementText('SELECT ?3, ?').parameterSlots, [
            { kind: 'Unbound' },
            { kind: 'Unbound' },
            { kind: 'Positional', position: 3 },
            { kind: 'Positional', position: 4 },
        ]);
        Assert.equal(readStatementText('SELECT ?2, ?1').parameterSlots, [
            { kind: 'Positional', position: 1 },
            { kind: 'Positional', position: 2 },
        ]);
        Assert.equal(readStatementText('SELECT 1').parameterSlots, []);
    });

    Test.case('gives a name a number for each prefix it is written with, as SQLite names it', function() {
        const text = readStatementText('SELECT @id, :id, @id');

        Assert.equal(text.namedParameters, ['id']);
        Assert.equal(text.parameterSlots, [
            { kind: 'Named', name: 'id' },
            { kind: 'Named', name: 'id' },
        ]);
    });

    Test.case('passes over what is quoted or commented out', function() {
        const text = readStatementText(
            `SELECT '?', 'it''s @not', "@column", \`?\`, [@x] -- @comment ?\n FROM t /* :hidden ? */ WHERE a = @a`,
        );

        Assert.equal(text.namedParameters, ['a']);
        Assert.equal(text.positionalCount, 0);
        Assert.equal(text.parameterSlots, [{ kind: 'Named', name: 'a' }]);
        Assert.false(text.holdsMoreThanOneStatement);
    });

    Test.case(
        'says when a second statement follows the first, and not for a trailing semicolon or comment',
        function() {
            Assert.true(readStatementText('SELECT 1; SELECT 2').holdsMoreThanOneStatement);
            Assert.true(readStatementText("DELETE FROM t; INSERT INTO t VALUES ('x')").holdsMoreThanOneStatement);
            Assert.false(readStatementText('SELECT 1;').holdsMoreThanOneStatement);
            Assert.false(readStatementText('SELECT 1; -- done\n').holdsMoreThanOneStatement);
            Assert.false(readStatementText("SELECT ';' AS semicolon").holdsMoreThanOneStatement);
        },
    );

    Test.case("reads a trigger's body as the one statement that creates it", function() {
        const text = readStatementText(
            'CREATE TRIGGER t_touch AFTER UPDATE ON t BEGIN UPDATE t SET touched = 1 WHERE id = new.id; END;',
        );

        Assert.false(text.holdsMoreThanOneStatement);
    });
});
