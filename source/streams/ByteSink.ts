// Where bytes go, each write whole and in order: standard output, a file, a test's buffer.
export interface ByteSinkInterface {
    readonly write: (bytes: Uint8Array) => void;
}
