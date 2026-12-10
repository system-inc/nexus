/*
 * A writer of bytes that takes each write whole and in order before it returns: standard output, a file, a test's
 * buffer. The synchronous one beside ByteStream's writer, which answers each write once it has left this process.
 */
export interface SynchronousByteWriterInterface {
    readonly write: (bytes: Uint8Array) => void;
}
