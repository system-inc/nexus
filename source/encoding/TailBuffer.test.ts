// Dependencies - Nexus
import { TailBuffer } from '@nexus/source/encoding/TailBuffer';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// Writes each text to a buffer of the limit given and answers what it kept, as text, beside the count it dropped.
function tailOf(limit: number, texts: readonly string[]): { readonly text: string; readonly dropped: number } {
    const buffer = new TailBuffer(limit);
    for(const text of texts) {
        buffer.write(textEncoder.encode(text));
    }
    const contents = buffer.contents();
    return { text: textDecoder.decode(contents.bytes), dropped: contents.dropped };
}

Test.case('under the limit everything is kept and nothing is dropped', function() {
    Assert.equal(tailOf(8, ['abc', 'def']), { text: 'abcdef', dropped: 0 });
});

Test.case('at the limit exactly everything is kept', function() {
    Assert.equal(tailOf(6, ['abc', 'def']), { text: 'abcdef', dropped: 0 });
});

Test.case('just over the limit keeps the last limit bytes and counts the first as dropped', function() {
    Assert.equal(tailOf(5, ['abc', 'def']), { text: 'bcdef', dropped: 1 });
});

Test.case(
    'after more than twice the limit it keeps the last limit bytes and counts every byte before them',
    function() {
        const texts = ['0123', '4567', '89ab', 'cdef', 'ghij'];
        Assert.equal(tailOf(4, texts), { text: 'ghij', dropped: 16 });
    },
);

Test.case('one write longer than the limit keeps its end', function() {
    Assert.equal(tailOf(3, ['abcdefghij']), { text: 'hij', dropped: 7 });
});

Test.case('the dropped count adds up across many trims', function() {
    const texts = Array.from({ length: 1000 }, function(_, index) {
        return String(index % 10);
    });
    Assert.equal(tailOf(10, texts), { text: '0123456789', dropped: 990 });
});

Test.case('the bytes kept are its own copy, unchanged when what was written is written over', function() {
    const buffer = new TailBuffer(8);
    const bytes = textEncoder.encode('abc');
    buffer.write(bytes);
    bytes.fill(0x7a);
    Assert.equal(textDecoder.decode(buffer.contents().bytes), 'abc');
});
