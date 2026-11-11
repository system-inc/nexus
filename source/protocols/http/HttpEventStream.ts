/*
 * HttpEventStream - read a server-sent event response (`text/event-stream`) frame by frame.
 *
 * A frame is the text between two blank lines: `event:` names it (`message` when absent), `data:` lines join
 * with newlines into its payload, and `id:` is the sequence a server lets a reader resume from. A line starting
 * with `:` is a comment, the heartbeat a server writes to prove the connection is alive, so it carries nothing to
 * apply but still counts as bytes arriving.
 */

// One frame of a server-sent event stream.
export interface HttpEventStreamFrameInterface {
    event: string;
    data: string;
    // The frame's `id:` line, or null when it had none.
    id: string | null;
}

// One frame from the text between two blank lines, or null for a block with no data (a heartbeat comment).
export function httpEventStreamFrameFromBlock(block: string): HttpEventStreamFrameInterface | null {
    let event = 'message';
    let id: string | null = null;
    const dataLines: string[] = [];
    for(const line of block.split('\n')) {
        if(line.startsWith(':')) continue;
        if(line.startsWith('event:')) {
            event = line.slice('event:'.length).trim();
        }
        else if(line.startsWith('data:')) {
            dataLines.push(line.slice('data:'.length).replace(/^ /, ''));
        }
        else if(line.startsWith('id:')) {
            id = line.slice('id:'.length).trim();
        }
    }
    if(dataLines.length === 0) return null;
    return { event, data: dataLines.join('\n'), id };
}

/*
 * Read a server-sent event response frame by frame until it ends, its connection aborts, or onFrame returns
 * false. onBytes hears every chunk, heartbeat comments included, so a caller's silence watchdog counts a
 * heartbeat as life. A response with no body reads as already ended.
 */
export async function readHttpEventStream(
    response: Response,
    onFrame: (frame: HttpEventStreamFrameInterface) => boolean,
    onBytes?: () => void,
): Promise<void> {
    if(!response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
        while(true) {
            const readResult = await reader.read();
            if(readResult.done) return;
            const chunk: unknown = readResult.value;
            // A stream that hands over something other than bytes is not an event stream.
            if(!(chunk instanceof Uint8Array)) return;
            onBytes?.();
            buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n?/g, '\n');
            let boundary = buffer.indexOf('\n\n');
            while(boundary !== -1) {
                const frame = httpEventStreamFrameFromBlock(buffer.slice(0, boundary));
                buffer = buffer.slice(boundary + 2);
                if(frame && !onFrame(frame)) return;
                boundary = buffer.indexOf('\n\n');
            }
        }
    }
    finally {
        // Stop the body when the caller leaves early. A stream that already ended or aborted ignores it.
        await reader.cancel().catch(function() {
            // Already closed.
        });
    }
}
