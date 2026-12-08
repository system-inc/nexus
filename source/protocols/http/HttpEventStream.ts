/*
 * HttpEventStream - read a server-sent event response (`text/event-stream`) frame by frame.
 *
 * A frame is the text between two blank lines: `event:` names it (`message` when absent), `data:` lines join
 * with newlines into its payload, and `id:` is the sequence a server lets a reader resume from. A line starting
 * with `:` is a comment, the heartbeat a server writes to prove the connection is alive, so it carries nothing to
 * apply but still counts as bytes arriving.
 */

// Dependencies - Nexus
import { Utf8StreamDecoder } from '@nexus/source/encoding/Utf8StreamDecoder';
import type {
    HttpRequestFailureInterface,
    HttpRequestStreamedBodyInterface,
} from '@nexus/source/protocols/http/HttpRequest';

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
 * Read a server-sent event body frame by frame until it ends, onFrame returns false, or the body fails partway, which
 * answers as the failure each read of a streamed body says (BodyInterrupted, TimedOut, Stopped). onBytes hears every
 * piece, heartbeat comments included, so a caller's silence watchdog counts a heartbeat as life. The body is released
 * whichever way the read ends.
 */
export async function readHttpEventStream(
    body: HttpRequestStreamedBodyInterface,
    onFrame: (frame: HttpEventStreamFrameInterface) => boolean,
    onBytes?: () => void,
): Promise<{ readonly outcome: 'Success' } | HttpRequestFailureInterface> {
    const decoder = new Utf8StreamDecoder();
    let buffer = '';
    try {
        while(true) {
            const piece = await body.read();
            if(piece.outcome === 'Failure') return piece;
            if(piece.ended) return { outcome: 'Success' };
            onBytes?.();
            buffer += decoder.decode(piece.bytes).replace(/\r\n?/g, '\n');
            let boundary = buffer.indexOf('\n\n');
            while(boundary !== -1) {
                const frame = httpEventStreamFrameFromBlock(buffer.slice(0, boundary));
                buffer = buffer.slice(boundary + 2);
                if(frame && !onFrame(frame)) return { outcome: 'Success' };
                boundary = buffer.indexOf('\n\n');
            }
        }
    }
    finally {
        // Let the body go when the caller leaves early; a body that already ended or failed ignores it.
        await body.release();
    }
}
