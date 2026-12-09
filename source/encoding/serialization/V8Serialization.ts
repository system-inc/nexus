// Dependencies - Node
import * as NodeV8 from 'node:v8';

// Encodes a structured-cloneable value in Node's V8 storage format.
export function serializeV8(value: unknown): Uint8Array {
    return NodeV8.serialize(value);
}

// Reads the stored value, preserving its types, shared references and cycles.
export function deserializeV8(bytes: Uint8Array): unknown {
    return NodeV8.deserialize(bytes);
}
