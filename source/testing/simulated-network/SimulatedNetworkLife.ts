/*
 * One life's hold on the simulated network (SimulatedNetwork.ts): the listeners and streams a life of the program
 * opened, closed together when the life ends, as a process that dies closes its sockets.
 */

// Dependencies - Nexus
import type { SimulatedNetwork } from '@nexus/source/testing/SimulatedNetwork';

// One life's hold on the network: the listeners and streams it opened, closed together when it ends.
export class SimulatedNetworkLife {
    private readonly network: SimulatedNetwork;
    private readonly listenerKeys = new Set<string>();
    private readonly streams = new Set<{ readonly destroy: () => void }>();
    private over = false;

    constructor(network: SimulatedNetwork) {
        this.network = network;
    }

    // Whether the life has ended, after which it opens nothing.
    ended(): boolean {
        return this.over;
    }

    // Holds a listener the life bound, to unbind when it ends.
    holdListener(key: string): void {
        this.listenerKeys.add(key);
    }

    // Lets go of a listener the life closed itself, unless its end already did, when the key may be another life's now.
    releaseListener(key: string): void {
        if(this.listenerKeys.delete(key)) {
            this.network.unbind(key);
        }
    }

    // Holds a stream the life opened or accepted, to destroy when it ends.
    holdStream(stream: { readonly destroy: () => void }): void {
        this.streams.add(stream);
    }

    // Closes everything the life opened.
    end(): void {
        this.over = true;
        for(const key of this.listenerKeys) {
            this.network.unbind(key);
        }
        this.listenerKeys.clear();
        for(const stream of this.streams) {
            stream.destroy();
        }
        this.streams.clear();
    }
}
