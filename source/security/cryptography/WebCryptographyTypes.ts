/*
 * The shapes nexus hands to Web Crypto (`crypto.subtle`), named here because the platform's own names for them
 * (BufferSource, AlgorithmIdentifier, EcdsaParams, CryptoKeyPair) are the DOM library's and @types/node without it
 * declares none of them. Each is spelled out in the language's own types, so it reads the same in a browser, a
 * Worker and Node, with or without the DOM library, and each fits what every one of those says Web Crypto takes.
 */

/*
 * Bytes Web Crypto reads: an ArrayBuffer, or a typed array or DataView over one. Every kind of view is named rather
 * than the one ArrayBufferView interface, because @types/node's Web Crypto takes its own union of the kinds, which
 * the interface alone doesn't fit. A view over a SharedArrayBuffer is left out, as Web Crypto refuses one.
 */
export type BufferSourceType =
    | ArrayBuffer
    | Uint8Array<ArrayBuffer>
    | Uint8ClampedArray<ArrayBuffer>
    | Uint16Array<ArrayBuffer>
    | Uint32Array<ArrayBuffer>
    | Int8Array<ArrayBuffer>
    | Int16Array<ArrayBuffer>
    | Int32Array<ArrayBuffer>
    | BigUint64Array<ArrayBuffer>
    | BigInt64Array<ArrayBuffer>
    | Float32Array<ArrayBuffer>
    | Float64Array<ArrayBuffer>
    | DataView<ArrayBuffer>;

/*
 * An algorithm to sign and verify with: its name alone (`'HMAC'`, `{ name: 'RSASSA-PKCS1-v1_5' }`), RSA-PSS with
 * its salt length, or Elliptic Curve Digital Signature Algorithm (ECDSA) with the hash it signs through.
 */
export type SignatureAlgorithmType =
    | string
    | { readonly name: string }
    | { readonly name: string; readonly saltLength: number }
    | { readonly name: string; readonly hash: string | { readonly name: string } };

// A public key and the private key that pairs with it, as generateKey makes them for an asymmetric algorithm.
export interface CryptographyKeyPairInterface {
    readonly publicKey: CryptoKey;
    readonly privateKey: CryptoKey;
}
