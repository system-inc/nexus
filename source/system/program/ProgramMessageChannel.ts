/*
 * A message channel as either side holds it, built once over the channel a world gives
 * (ProgramProcessMessageChannelInterface in ProgramTypes.ts), the same in every world: values heard in the order sent
 * and held between asks, an ask answered Closed once the channel has closed and nothing heard is left, and an ask a stop
 * ends answered Stopped. It listens only while somebody asks, since a world may keep its process open while a channel
 * is listened to, and a child that asks its parent for work should end once it stops asking.
 */

// Dependencies - Nexus
import type { JsonType } from '@nexus/source/serialization/JsonTypes';
import type {
    ProgramMessageChannelInterface,
    ProgramMessageFailureInterface,
    ProgramMessageHeardType,
    ProgramProcessMessageChannelInterface,
} from '@nexus/source/system/ProgramTypes';

const closedFailure: ProgramMessageFailureInterface = {
    outcome: 'Failure',
    failure: 'Closed',
    message: 'the message channel is closed',
};

const stoppedFailure: ProgramMessageFailureInterface = {
    outcome: 'Failure',
    failure: 'Stopped',
    message: 'the wait for a message was stopped',
};

// The message channel over the one a world gave.
export function programMessageChannel(world: ProgramProcessMessageChannelInterface): ProgramMessageChannelInterface {
    // Values heard that no ask has taken yet, oldest first.
    const heardValues: JsonType[] = [];
    // The asks waiting for a value, oldest first.
    const waiting: ((heard: ProgramMessageHeardType) => void)[] = [];
    let closed = false;
    let stopListening: (() => void) | undefined;

    // Answers every ask a held value or the close can answer, oldest first, and stops listening once nobody asks.
    function answerWaiting(): void {
        while(waiting.length > 0) {
            const value = heardValues.shift();
            if(value === undefined && !closed) break;
            waiting.shift()?.(value === undefined ? closedFailure : { outcome: 'Success', value });
        }
        if(waiting.length === 0 && stopListening !== undefined) {
            stopListening();
            stopListening = undefined;
        }
    }

    return {
        send: async function(value) {
            const sent = await world.send(value);
            return sent.outcome === 'Success' ? sent : closedFailure;
        },
        nextMessage: function(options = {}) {
            const held = heardValues.shift();
            if(held !== undefined) return Promise.resolve({ outcome: 'Success', value: held });
            if(closed) return Promise.resolve(closedFailure);
            if(options.stop?.aborted === true) return Promise.resolve(stoppedFailure);
            return new Promise<ProgramMessageHeardType>(function(resolve) {
                function answer(heard: ProgramMessageHeardType): void {
                    options.stop?.removeEventListener('abort', stopAsking);
                    resolve(heard);
                }
                // An ask its stop ends leaves the line, and a value that comes after waits for the next ask.
                function stopAsking(): void {
                    const index = waiting.indexOf(answer);
                    if(index < 0) return;
                    waiting.splice(index, 1);
                    resolve(stoppedFailure);
                    answerWaiting();
                }
                options.stop?.addEventListener('abort', stopAsking, { once: true });
                waiting.push(answer);
                stopListening ??= world.listen({
                    heard: function(value) {
                        heardValues.push(value);
                        answerWaiting();
                    },
                    closed: function() {
                        closed = true;
                        answerWaiting();
                    },
                });
            });
        },
        close: function() {
            world.close();
        },
    };
}
