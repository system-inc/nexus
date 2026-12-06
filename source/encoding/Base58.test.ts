// Dependencies - Nexus
import { base58CheckDecode, base58CheckEncode, base58Decode, base58Encode } from '@nexus/source/encoding/Base58';
import { bytesToHex, hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import coreBase58 from './tests/BitcoinCoreBase58EncodeDecode.json' with { type: 'json' };
import coreKeyIoBase58 from './tests/BitcoinCoreKeyIoValidBase58.json' with { type: 'json' };

/*
 * BitcoinCoreBase58EncodeDecode.json is Bitcoin Core's `src/test/data/base58_encode_decode.json` at
 * commit a527a0077a0fcae913188410214efe98021c0cca, unchanged: pairs of hex bytes and their base 58.
 *
 * BitcoinCoreKeyIoValidBase58.json is the same commit's `src/test/data/key_io_valid.json` with only its
 * Base58Check entries kept (legacy addresses and `WIF` keys; the Bech32 ones are tested with the address
 * code). Each entry is the string, the script or key it names, and Core's flags for it.
 */

Test.case('every Bitcoin Core base58 pair encodes and decodes both ways', function() {
    for(const [hex, encoded] of coreBase58) {
        Assert.equal(base58Encode(hexToBytes(hex ?? '')), encoded, `encoding ${hex}`);
        const decoded = Assert.exists(base58Decode(encoded ?? ''), `decoding ${encoded}`);
        // Core spells one pair's hex in capitals; bytes are bytes.
        Assert.equal(bytesToHex(decoded), hex?.toLowerCase());
    }
});

Test.case('base58 refuses characters outside the alphabet', function() {
    for(const text of ['0', 'O', 'I', 'l', '3mJr7AoUXx2Wqd0', ' ', 'é']) {
        Assert.equal(base58Decode(text), null, text);
    }
});

Test.case("every one of Bitcoin Core's valid Base58Check strings decodes and re-encodes to itself", function() {
    for(const [text, payloadHex, flags] of coreKeyIoBase58 as [string, string, { isPrivkey: boolean }][]) {
        const payload = Assert.exists(base58CheckDecode(text), text);
        Assert.equal(base58CheckEncode(payload), text);
        // A P2PKH or P2SH script carries the 20-byte hash the payload holds after its version byte, and a
        // `WIF` key the 32 key bytes, so the payload is checked against Core's expectation too.
        const body = bytesToHex(payload.subarray(1));
        if(flags.isPrivkey) {
            Assert.startsWith(body, payloadHex, `${text} key bytes`);
        }
        else {
            Assert.contains(payloadHex, body, `${text} script hash`);
        }
    }
});

Test.case('Base58Check refuses a string with any one character changed', function() {
    const first = coreKeyIoBase58[0]?.[0];
    if(typeof first !== 'string') {
        throw new TypeError("Core's first Base58Check entry is not a string.");
    }
    const text: string = first;
    for(let index = 0; index < text.length; index++) {
        const replacement = text.charAt(index) === '2' ? '3' : '2';
        const altered: string = text.slice(0, index) + replacement + text.slice(index + 1);
        Assert.equal(base58CheckDecode(altered), null, altered);
    }
});
