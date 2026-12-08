// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { LineSplitter } from '@nexus/source/streams/LineSplitter';
import { Test } from '@nexus/source/testing/Test';

// Splits the chunks with the limit given and answers each line as text beside whether it was too long.
function splitLines(limit: number | undefined, chunks: readonly string[]): [string, boolean][] {
    const lines: [string, boolean][] = [];
    const splitter = new LineSplitter(limit, function(line, tooLong) {
        lines.push([bytesToUtf8(line), tooLong]);
    });
    for(const chunk of chunks) {
        splitter.push(utf8ToBytes(chunk));
    }
    splitter.finish();
    return lines;
}

Test.case('a line split across chunks comes out whole, without its newline', function() {
    Assert.equal(splitLines(undefined, ['fir', 'st\nsec', 'ond', '\n']), [
        ['first', false],
        ['second', false],
    ]);
});

Test.case('several lines in one chunk come out one at a time, an empty line among them', function() {
    Assert.equal(splitLines(undefined, ['one\n\nthree\n']), [
        ['one', false],
        ['', false],
        ['three', false],
    ]);
});

Test.case('a line over the limit keeps limit + 1 bytes and is flagged, and the next line is not', function() {
    Assert.equal(splitLines(4, ['abcd\nabcdefgh', 'ij\nxy\n']), [
        ['abcd', false],
        ['abcde', true],
        ['xy', false],
    ]);
});

Test.case('a line over the limit across many chunks still keeps limit + 1 bytes', function() {
    Assert.equal(splitLines(2, ['a', 'b', 'c', 'd', 'e', '\n']), [['abc', true]]);
});

Test.case('without a limit a long line comes out whole', function() {
    const long = 'x'.repeat(100000);
    Assert.equal(splitLines(undefined, [long.slice(0, 40000), long.slice(40000), '\n']), [[long, false]]);
});

Test.case('a last line without its newline comes out on finish', function() {
    Assert.equal(splitLines(undefined, ['one\ntw', 'o']), [
        ['one', false],
        ['two', false],
    ]);
});

Test.case('a source that ends right after a newline has no last line', function() {
    Assert.equal(splitLines(undefined, ['one\n']), [['one', false]]);
    Assert.equal(splitLines(undefined, []), []);
});

Test.case('a line is its own copy, unchanged when the chunk it came from is written over', function() {
    const lines: Uint8Array[] = [];
    const splitter = new LineSplitter(undefined, function(line) {
        lines.push(line);
    });
    const chunk = utf8ToBytes('ab');
    splitter.push(chunk);
    chunk.fill(0x7a);
    splitter.push(utf8ToBytes('\n'));
    const first = lines[0];
    Assert.true(first !== undefined);
    Assert.equal(bytesToUtf8(first), 'ab');
});
