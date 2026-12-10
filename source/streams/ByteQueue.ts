/*
 * A growable queue of bytes: written at the back, and peeked, read, skipped or searched at the front. The queued bytes
 * are a window on one buffer; a write that won't fit after the window first slides the window to the buffer's start,
 * and grows the buffer only when sliding won't make room. Asking the front for more bytes than are queued is the
 * caller's bug, a RangeError.
 *
 * Pure, runtime neutral.
 */

export class ByteQueue {
    // The memory the queued bytes live in, replaced by a larger one when a write won't fit.
    buffer: ArrayBuffer;
    // The queued bytes, front first: a window on buffer.
    view: Uint8Array;

    constructor(initialSize = 1024) {
        this.buffer = new ArrayBuffer(initialSize);
        this.view = new Uint8Array(this.buffer.slice(0, 0));
    }

    // How many bytes are queued.
    get length(): number {
        return this.view.length;
    }

    // Queues the bytes at the back.
    write(chunk: Uint8Array): void {
        // Room left in the buffer after the window.
        const availableAtEnd = this.buffer.byteLength - (this.view.byteOffset + this.view.length);

        // The bytes fit after the window.
        if(chunk.length <= availableAtEnd) {
            const newView = new Uint8Array(this.buffer, this.view.byteOffset, this.view.length + chunk.length);
            newView.set(chunk, this.view.length);
            this.view = newView;
            return;
        }

        // The bytes fit once the window slides to the buffer's start.
        const availableAtBeginning = this.view.byteOffset;
        if(chunk.length <= availableAtBeginning + availableAtEnd) {
            const newView = new Uint8Array(this.buffer, 0, this.view.length + chunk.length);
            newView.set(this.view);
            newView.set(chunk, this.view.length);
            this.view = newView;
            return;
        }

        // The bytes don't fit either way, so the buffer grows.
        this.grow(this.view.length + chunk.length);
        const newView = new Uint8Array(this.buffer, 0, this.view.length + chunk.length);
        newView.set(chunk, this.view.length);
        this.view = newView;
    }

    // A copy of the first length bytes, left queued.
    peek(length: number): Uint8Array {
        this.checkQueued(length, 'peek');
        return this.view.slice(0, length);
    }

    // A copy of the first length bytes, taken off the queue.
    read(length: number): Uint8Array {
        this.checkQueued(length, 'read');
        const chunk = this.view.slice(0, length);
        this.view = this.view.subarray(length);
        return chunk;
    }

    // Takes the first length bytes off the queue unread.
    skip(length: number): void {
        this.checkQueued(length, 'skip');
        this.view = this.view.subarray(length);
    }

    // Where the first queued byte equal to byte sits, counted from the front, or -1 when none is.
    indexOf(byte: number): number {
        return this.view.indexOf(byte);
    }

    // Asking the front for more than is queued is the caller's bug: it checks length first.
    private checkQueued(length: number, action: string): void {
        if(length > this.view.length) {
            throw new RangeError(
                `Can't ${action} ${String(length)} bytes when ${String(this.view.length)} are queued.`,
            );
        }
    }

    private grow(newSize: number): void {
        const grownSize = Math.max(this.buffer.byteLength * 2, newSize);

        const newBuffer = new ArrayBuffer(grownSize);
        const newView = new Uint8Array(newBuffer, 0, this.view.length);
        newView.set(this.view);

        this.buffer = newBuffer;
        this.view = newView;
    }
}
