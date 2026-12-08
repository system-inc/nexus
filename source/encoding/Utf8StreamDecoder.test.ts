// Holds Utf8StreamDecoder to the text bytesToUtf8 reads from the same bytes whole, however they are split.

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Utf8StreamDecoder } from '@nexus/source/encoding/Utf8StreamDecoder';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// The byte order mark, by name, since written as itself it can't be seen.
const byteOrderMark = String.fromCodePoint(0xfeff);

// Decodes each piece in turn and the end, joined.
function decodePieces(decoder: Utf8StreamDecoder, pieces: readonly Uint8Array[]): string {
    return (
        pieces
            .map(function(piece) {
                return decoder.decode(piece);
            })
            .join('') + decoder.finish()
    );
}

Test.group('Utf8StreamDecoder', function() {
    Test.table(
        'carries a character split across pieces into the piece that completes it',
        [
            { name: 'two bytes, é', text: 'é', splitAt: 1 },
            { name: 'three bytes, ✓, split after one', text: '✓', splitAt: 1 },
            { name: 'three bytes, ✓, split after two', text: '✓', splitAt: 2 },
            { name: 'four bytes, an emoji, split after three', text: '🟢', splitAt: 3 },
        ],
        function(testContext, row) {
            const bytes = utf8ToBytes(`a${row.text}b`);
            const decoder = new Utf8StreamDecoder();
            Assert.equal(decoder.decode(bytes.subarray(0, 1 + row.splitAt)), 'a');
            Assert.equal(decoder.decode(bytes.subarray(1 + row.splitAt)), `${row.text}b`);
            Assert.equal(decoder.finish(), '');
        },
    );

    Test.case('carries a character across pieces of one byte each', function() {
        const bytes = utf8ToBytes('🟢✓é');
        const pieces = Array.from(bytes, function(byte) {
            return new Uint8Array([byte]);
        });
        Assert.equal(decodePieces(new Utf8StreamDecoder(), pieces), '🟢✓é');
    });

    Test.case('reads the same text as bytesToUtf8 reads whole, at every split the case draws', function(testContext) {
        const text = 'plain, naïve, 漢字, 🟢 and ✓ '.repeat(20);
        const bytes = new Uint8Array([...utf8ToBytes(text), 0xff, 0xe2, 0x9c]);
        for(let trial = 0; trial < 50; trial++) {
            const pieces: Uint8Array[] = [];
            let start = 0;
            while(start < bytes.length) {
                const end = Math.min(bytes.length, start + testContext.random.integerBetween(0, 7));
                pieces.push(bytes.subarray(start, end));
                start = end;
            }
            Assert.equal(decodePieces(new Utf8StreamDecoder(), pieces), bytesToUtf8(bytes));
        }
    });

    Test.case('ends a character cut off at the end as U+FFFD, as reading the whole would', function() {
        const decoder = new Utf8StreamDecoder();
        Assert.equal(decoder.decode(new Uint8Array([0x61, 0xe2, 0x9c])), 'a');
        Assert.equal(decoder.finish(), '�');
    });

    Test.case('replaces bytes that are not UTF-8 with U+FFFD, and goes on', function() {
        const decoder = new Utf8StreamDecoder();
        Assert.equal(decoder.decode(new Uint8Array([0x61, 0xff, 0x62])), 'a�b');
        Assert.equal(decoder.decode(utf8ToBytes('c')), 'c');
    });

    Test.case('drops a byte order mark at the start, even split across pieces, and keeps one later', function() {
        const marked = utf8ToBytes(`${byteOrderMark}a${byteOrderMark}b`);
        const pieces = [marked.subarray(0, 2), marked.subarray(2)];
        Assert.equal(decodePieces(new Utf8StreamDecoder(), pieces), `a${byteOrderMark}b`);
    });

    Test.case('keeps a byte order mark at the start when asked, as node:string_decoder does', function() {
        const decoder = new Utf8StreamDecoder({ byteOrderMark: 'Keep' });
        Assert.equal(decodePieces(decoder, [utf8ToBytes(`${byteOrderMark}a`)]), `${byteOrderMark}a`);
    });

    Test.case('reads an empty piece as no text, holding what it carries', function() {
        const decoder = new Utf8StreamDecoder();
        Assert.equal(decoder.decode(new Uint8Array([0xc3])), '');
        Assert.equal(decoder.decode(new Uint8Array(0)), '');
        Assert.equal(decoder.decode(new Uint8Array([0xa9])), 'é');
    });

    Test.case('refuses a piece or a second finish after finish, as a bug', function() {
        const decoder = new Utf8StreamDecoder();
        decoder.finish();
        Assert.throws(
            function() {
                decoder.decode(utf8ToBytes('late'));
            },
            { name: 'BugError', message: /after it finished/ },
        );
        Assert.throws(
            function() {
                decoder.finish();
            },
            { name: 'BugError', message: /after it finished/ },
        );
    });
});
