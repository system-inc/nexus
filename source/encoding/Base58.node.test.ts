// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Nexus
import {
    base58CheckDecode,
    base58CheckEncode,
    base58Decode,
    base58Encode,
} from '@nexus/source/encoding/Base58';
import { bytesToHex, hexToBytes } from '@nexus/source/encoding/ByteEncoding';

// Dependencies - Local Components
import coreBase58 from './fixtures/BitcoinCoreBase58EncodeDecode.json' with { type: 'json' };
import coreKeyIoBase58 from './fixtures/BitcoinCoreKeyIoValidBase58.json' with { type: 'json' };

/*
 * BitcoinCoreBase58EncodeDecode.json is Bitcoin Core's `src/test/data/base58_encode_decode.json` at
 * commit a527a0077a0fcae913188410214efe98021c0cca, unchanged: pairs of hex bytes and their base 58.
 *
 * BitcoinCoreKeyIoValidBase58.json is the same commit's `src/test/data/key_io_valid.json` with only its
 * Base58Check entries kept (legacy addresses and `WIF` keys; the Bech32 ones are tested with the address
 * code). Each entry is the string, the script or key it names, and Core's flags for it.
 */

void test('every Bitcoin Core base58 pair encodes and decodes both ways', function() {
    for(const [hex, encoded] of coreBase58) {
        NodeAssert.equal(base58Encode(hexToBytes(hex ?? '')), encoded, `encoding ${hex}`);
        const decoded = base58Decode(encoded ?? '');
        NodeAssert.ok(decoded !== null, `decoding ${encoded}`);
        // Core spells one pair's hex in capitals; bytes are bytes.
        NodeAssert.equal(bytesToHex(decoded), hex?.toLowerCase());
    }
});

void test('base58 refuses characters outside the alphabet', function() {
    for(const text of ['0', 'O', 'I', 'l', '3mJr7AoUXx2Wqd0', ' ', 'é']) {
        NodeAssert.equal(base58Decode(text), null, text);
    }
});

void test("every one of Bitcoin Core's valid Base58Check strings decodes and re-encodes to itself", function() {
    for(const [text, payloadHex, flags] of coreKeyIoBase58 as [string, string, { isPrivkey: boolean }][]) {
        const payload = base58CheckDecode(text);
        NodeAssert.ok(payload !== null, text);
        NodeAssert.equal(base58CheckEncode(payload), text);
        // A P2PKH or P2SH script carries the 20-byte hash the payload holds after its version byte, and a
        // `WIF` key the 32 key bytes, so the payload is checked against Core's expectation too.
        const body = bytesToHex(payload.subarray(1));
        if(flags.isPrivkey) {
            NodeAssert.ok(body.startsWith(payloadHex), `${text} key bytes`);
        }
        else {
            NodeAssert.ok(payloadHex.includes(body), `${text} script hash`);
        }
    }
});

void test('Base58Check refuses a string with any one character changed', function() {
    const first = coreKeyIoBase58[0]?.[0];
    if(typeof first !== 'string') {
        throw new TypeError("Core's first Base58Check entry is not a string.");
    }
    const text: string = first;
    for(let index = 0; index < text.length; index++) {
        const replacement = text.charAt(index) === '2' ? '3' : '2';
        const altered: string = text.slice(0, index) + replacement + text.slice(index + 1);
        NodeAssert.equal(base58CheckDecode(altered), null, altered);
    }
});
