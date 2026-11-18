// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Nexus
import { BitStreamReader } from '@nexus/source/encoding/BitStreamReader';
import { BitStreamWriter } from '@nexus/source/encoding/BitStreamWriter';
import { byteView, bytesToHex, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    golombCodedSetBuild,
    golombCodedSetMatch,
    golombCodedSetMatchAny,
    golombRiceDecode,
    golombRiceEncode,
} from '@nexus/source/encoding/GolombCodedSet';
import { sipHash24 } from '@nexus/source/security/cryptography/SipHash';

/*
 * The examples here are worked by hand from `BIP-158`'s "Golomb-Coded Sets" section, bit by bit. The
 * published vectors for a whole filter (bip-0158/testnet-19.json) are Bitcoin's, so they prove this
 * module from the Bitcoin side, in BitcoinCompactFilter.test.ts.
 */

// An item's hash is its own first 8 bytes, big-endian, so a test can place items exactly.
const placedParameters = {
    riceParameter: 1,
    inverseFalsePositiveRate: 4,
    hashItem: (item: Uint8Array) => byteView(item).getBigUint64(0, false),
};

// An item that hash_to_range sends to value in a set of 2 items at M = 4: 2^61 times value, times 8, over 2^64.
function placedItem(value: number): Uint8Array {
    const item = new Uint8Array(8);
    byteView(item).setBigUint64(0, BigInt(value) << 61n, false);
    return item;
}

const sipHashParameters = {
    riceParameter: 19,
    inverseFalsePositiveRate: 784931,
    hashItem: (item: Uint8Array) => sipHash24(utf8ToBytes('a sixteen byte k'), item),
};

void test('bits are written and read most significant first, padded with zeros to a byte', function() {
    const writer = new BitStreamWriter().writeBits(0b101, 3).writeBit(true);
    NodeAssert.equal(bytesToHex(writer.result()), 'b0');
    const reader = new BitStreamReader(writer.result());
    NodeAssert.equal(reader.readBits(3), 0b101);
    NodeAssert.equal(reader.readBit(), true);
    NodeAssert.equal(reader.remainingBits, 4);
    NodeAssert.equal(reader.readBits(4), 0);
    NodeAssert.throws(() => reader.readBit(), RangeError);
    NodeAssert.throws(() => new BitStreamWriter().writeBits(8, 3), RangeError);
});

void test('Golomb-Rice writes the quotient in unary and the remainder in P bits', function() {
    // With P = 2: 9 is quotient 2 ("110") and remainder 1 ("01"); 0 is "0" "00"; 3 is "0" "11".
    const writer = new BitStreamWriter();
    for(const value of [9, 0, 3]) {
        golombRiceEncode(writer, value, 2);
    }
    // 11001 000 011, padded: 11001000 01100000.
    NodeAssert.equal(bytesToHex(writer.result()), 'c860');
    const reader = new BitStreamReader(writer.result());
    NodeAssert.deepEqual(
        [golombRiceDecode(reader, 2), golombRiceDecode(reader, 2), golombRiceDecode(reader, 2)],
        [9, 0, 3],
    );
    // Values past 32 bits survive, since a filter's range can pass 2^32.
    const large = new BitStreamWriter();
    golombRiceEncode(large, 2 ** 40 + 5, 38);
    NodeAssert.equal(golombRiceDecode(new BitStreamReader(large.result()), 38), 2 ** 40 + 5);
});

void test('a set of two placed items encodes their sorted differences, and matches only them', function() {
    // Values 5 and 2 sort to 2 and 5: differences 2 ("10" "0") and 3 ("10" "1"), so 100101, padded 0x94.
    const set = golombCodedSetBuild([placedItem(5), placedItem(2)], placedParameters);
    NodeAssert.equal(set.itemCount, 2);
    NodeAssert.equal(bytesToHex(set.encoded), '94');
    for(let value = 0; value < 8; value++) {
        NodeAssert.equal(golombCodedSetMatch(set, placedItem(value), placedParameters), value === 2 || value === 5);
    }
    NodeAssert.equal(golombCodedSetMatchAny(set, [placedItem(7), placedItem(0)], placedParameters), false);
    NodeAssert.equal(
        golombCodedSetMatchAny(set, [placedItem(7), placedItem(5), placedItem(0)], placedParameters),
        true,
    );
});

void test('a set whose bits end before its N values do is refused when matched past them', function() {
    // The 0x94 above, claiming four values: the padding reads as a third, and the fourth runs out.
    const truncated = { itemCount: 4, encoded: Uint8Array.of(0x94) };
    NodeAssert.throws(() => golombCodedSetMatch(truncated, placedItem(7), placedParameters), RangeError);
});

void test('every member matches, in any order, and duplicates count once', function() {
    const items = Array.from({ length: 300 }, (unused, index) => utf8ToBytes(`member ${index}`));
    const set = golombCodedSetBuild(items, sipHashParameters);
    NodeAssert.equal(set.itemCount, 300);
    for(const item of items) {
        NodeAssert.equal(golombCodedSetMatch(set, item, sipHashParameters), true);
    }
    NodeAssert.equal(
        golombCodedSetMatchAny(set, [utf8ToBytes('stranger'), items[123] ?? new Uint8Array()], sipHashParameters),
        true,
    );
    const shuffled = golombCodedSetBuild([...items].reverse().concat(items.slice(0, 50)), sipHashParameters);
    NodeAssert.equal(shuffled.itemCount, 300);
    NodeAssert.deepEqual(shuffled.encoded, set.encoded);
});

void test('non-members match at about 1 in M', function() {
    // At M = 64, 10,000 strangers should give about 156 false positives; the hash is fixed, so the count is too.
    const parameters = { ...sipHashParameters, riceParameter: 6, inverseFalsePositiveRate: 64 };
    const set = golombCodedSetBuild(
        Array.from({ length: 500 }, (unused, index) => utf8ToBytes(`member ${index}`)),
        parameters,
    );
    let falsePositives = 0;
    for(let index = 0; index < 10000; index++) {
        if(golombCodedSetMatch(set, utf8ToBytes(`stranger ${index}`), parameters)) {
            falsePositives++;
        }
    }
    NodeAssert.ok(falsePositives > 100 && falsePositives < 230, `${falsePositives} false positives`);
});

void test('an empty set has no bytes and matches nothing', function() {
    const set = golombCodedSetBuild([], sipHashParameters);
    NodeAssert.equal(set.itemCount, 0);
    NodeAssert.equal(set.encoded.length, 0);
    NodeAssert.equal(golombCodedSetMatchAny(set, [utf8ToBytes('anything')], sipHashParameters), false);
});
