// Dependencies - Node
import * as NodeV8 from 'node:v8';

// Encodes a structured-cloneable value in Node's V8 storage format.
function encode(value: unknown): Uint8Array {
    return NodeV8.serialize(value);
}

// Reads the stored value, preserving its types, shared references and cycles.
function decode(bytes: Uint8Array): unknown {
    return NodeV8.deserialize(bytes);
}

// Node's V8 storage format: V8Serialization.encode writes a value, and V8Serialization.decode reads it back.
export const V8Serialization = {
    encode,
    decode,
};
