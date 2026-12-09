// Requests a collection in the test process before a memory measurement.
export function collectGarbage(): void {
    if(typeof globalThis.gc !== 'function')
        throw new Error('Run the test process with --expose-gc to collect garbage.');
    globalThis.gc();
}
