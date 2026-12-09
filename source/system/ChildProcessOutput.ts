// Dependencies - Nexus
import { type ClockTimerInterface, currentClock } from '@nexus/source/time/Clock';

/**
 * Waits for a child process's captured output streams to close after the process exits. A descendant may still
 * hold a pipe open. If the timeout expires first, stops reading, waits for closure and returns true.
 * Returns false when the streams close on their own before the timeout. The timeout is timed on the clock in effect.
 */
export async function waitForChildProcessOutputToClose(
    outputClosed: Promise<void>,
    stopReading: () => void,
    timeoutInMilliseconds: number,
): Promise<boolean> {
    let timer: ClockTimerInterface | undefined;
    const timeoutExpired = new Promise<'TimedOut'>(function(resolve) {
        timer = currentClock().schedule(function() {
            resolve('TimedOut');
        }, timeoutInMilliseconds);
    });
    let first: 'Closed' | 'TimedOut';
    try {
        first = await Promise.race([
            outputClosed.then(function(): 'Closed' {
                return 'Closed';
            }),
            timeoutExpired,
        ]);
    }
    finally {
        timer?.cancel();
    }
    if(first === 'Closed') {
        return false;
    }
    stopReading();
    await outputClosed;
    return true;
}
