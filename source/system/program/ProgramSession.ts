// Dependencies - Nexus
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { waitForChildProcessOutputToClose } from '@nexus/source/system/ChildProcessOutput';
import { Program } from '@nexus/source/system/Program';
import {
    HeldOutputBoundMilliseconds,
    type ProgramChildInterface,
    type ProgramStartOptionsInterface,
} from '@nexus/source/system/ProgramTypes';

// Owns the programs started through this session. Closing joins concurrent starts and ends each owned child once.
export class ProgramSession {
    private readonly starting = new Set<Promise<void>>();
    private readonly children = new Map<ProgramChildInterface, Promise<void>>();
    private readonly completion = Promise.withResolvers<void>();
    readonly closed = this.completion.promise;
    private closing = false;
    private outputFailure: { error: unknown } | undefined;

    async startChild(
        command: string,
        commandArguments: readonly string[],
        options: ProgramStartOptionsInterface = {},
    ): Promise<ProgramChildInterface> {
        if(this.closing) throw new Error('Cannot start a program in a closing session');
        const registered = Promise.withResolvers<void>();
        this.starting.add(registered.promise);
        try {
            const { child } = requireSuccessOutcome(await Program.startChild(command, commandArguments, options));
            if(this.closing) child.stop('SIGKILL');
            const ended = child.exited
                .then(async function() {
                    await waitForChildProcessOutputToClose(
                        child.outputClosed,
                        child.stopReadingOutput,
                        HeldOutputBoundMilliseconds,
                    );
                })
                .catch((error: unknown) => {
                    this.outputFailure ??= { error };
                });
            this.children.set(child, ended);
            void ended.then(() => this.children.delete(child));
            return child;
        }
        catch(error) {
            registered.resolve();
            await this.close();
            throw error;
        }
        finally {
            registered.resolve();
            this.starting.delete(registered.promise);
        }
    }

    close(): Promise<void> {
        if(!this.closing) {
            this.closing = true;
            void this.stopChildren().then(
                () => {
                    this.completion.resolve();
                },
                (error: unknown) => {
                    this.completion.reject(error);
                },
            );
        }
        return this.closed;
    }

    private async stopChildren(): Promise<void> {
        for(const child of this.children.keys()) child.stop('SIGKILL');
        await Promise.all(this.starting);
        await Promise.all(this.children.values());
        if(this.outputFailure) throw this.outputFailure.error;
    }
}
