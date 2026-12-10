// Dependencies - Nexus
import {
    bigIntToBytes,
    bytesToBigInt,
    bytesToHex,
    hexToBytes,
    latin1ToBytes,
} from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type { RecursiveLengthPrefixItemType } from '@nexus/source/serialization/recursive-length-prefix/RecursiveLengthPrefix';
import {
    recursiveLengthPrefixDecode,
    recursiveLengthPrefixEncode,
} from '@nexus/source/serialization/recursive-length-prefix/RecursiveLengthPrefix';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import invalidRlpTests from './tests/EthereumInvalidRlpTest.json' with { type: 'json' };
import rlpTests from './tests/EthereumRlpTest.json' with { type: 'json' };

/*
 * The two vector files in tests/ are the Ethereum Foundation's shared client tests, `RLPTests/rlptest.json` and
 * `RLPTests/invalidRLPTest.json` at `https://github.com/ethereum/tests/tree/c67e485ff8b5be9abc8ad15345ec21aa22e290d9/RLPTests`.
 * In the valid set a string input is its characters as bytes, a JSON number is an integer, a string
 * starting with # is a big integer in decimal, and an array is a list. The invalid set is encodings
 * every client must refuse to decode.
 */

// A test input as the item it stands for.
function itemOf(input: unknown): RecursiveLengthPrefixItemType {
    if(typeof input === 'number') {
        return bigIntToBytes(BigInt(input));
    }
    if(typeof input === 'string') {
        return input.startsWith('#') ? bigIntToBytes(BigInt(input.slice(1))) : latin1ToBytes(input);
    }
    if(Array.isArray(input)) {
        return input.map(itemOf);
    }
    throw new Error(`Unexpected RLP test input ${String(input)}`);
}

// An item as nested hex, so two items compare by value.
function hexTree(item: RecursiveLengthPrefixItemType): unknown {
    return item instanceof Uint8Array ? bytesToHex(item) : item.map(hexTree);
}

Test.case('every encoding in ethereum/tests rlptest.json, and each decodes back to its item', function() {
    const entries = Object.entries(rlpTests);
    Assert.count(entries, 28);
    for(const [name, rlpTest] of entries) {
        const item = itemOf(rlpTest.in);
        const encoded = recursiveLengthPrefixEncode(item);
        Assert.equal(`0x${bytesToHex(encoded)}`, rlpTest.out.toLowerCase(), name);
        Assert.equal(hexTree(recursiveLengthPrefixDecode(encoded)), hexTree(item), name);
    }
});

Test.case('every encoding in ethereum/tests invalidRLPTest.json is refused', function() {
    const entries = Object.entries(invalidRlpTests);
    Assert.count(entries, 26);
    for(const [name, invalidTest] of entries) {
        const hex = invalidTest.out.replace(/^0x/, '');
        Assert.throws(() => recursiveLengthPrefixDecode(hexToBytes(hex)), { name: 'RangeError' }, name);
    }
});

Test.case('integers are minimal big-endian bytes, and zero is the empty string', function() {
    Assert.equal(bytesToHex(bigIntToBytes(0n)), '');
    Assert.equal(bytesToHex(bigIntToBytes(0x0400n)), '0400');
    Assert.equal(bytesToHex(bigIntToBytes(1n, 4)), '00000001');
    Assert.equal(bytesToBigInt(new Uint8Array()), 0n);
    Assert.equal(bytesToBigInt(hexToBytes('00ff')), 255n);
    Assert.throws(() => bigIntToBytes(256n, 1), { name: 'RangeError' });
    Assert.throws(() => bigIntToBytes(-1n), { name: 'RangeError' });
});
