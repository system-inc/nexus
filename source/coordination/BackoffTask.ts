const defaultInitialBackoff = 1000;
const defaultMaxAttempts = 3;
const defaultMaximumBackoff = 3 * 60 * 1000; // 3 minutes

export type BackoffTaskType<T> = () => Promise<T>;
export type BackoffTaskLogLevelType = 'debug' | 'error';

export interface BackoffTaskOptions {
    taskId?: string;
    maximumBackoff?: number;
    maximumAttempts?: number;
    initialBackoff?: number;
    logLevel?: BackoffTaskLogLevelType;
}

interface BackoffTaskDelayInterface {
    readonly timeoutId: ReturnType<typeof setTimeout>;
    readonly resolve: (value: void | PromiseLike<void>) => void;
}

export class BackoffTask<T = unknown> {
    static run<T = unknown>(task: BackoffTaskType<T>, options?: BackoffTaskOptions): Promise<T> {
        return new BackoffTask(task, options).run();
    }

    readonly taskId: string;

    private readonly task: BackoffTaskType<T>;
    private readonly maximumBackoff: number;
    private readonly maximumAttempts: number;
    private readonly initialBackoff: number;
    private readonly logLevel: BackoffTaskLogLevelType;

    private isRunning: boolean = false;
    private isInterrupted: boolean = false;
    private attemptCount: number = 0;
    private currentDelay: BackoffTaskDelayInterface | null = null;

    constructor(task: BackoffTaskType<T>, options?: BackoffTaskOptions) {
        this.task = task;
        this.taskId = options?.taskId ?? crypto.randomUUID();
        this.maximumBackoff = options?.maximumBackoff ?? defaultMaximumBackoff;
        this.maximumAttempts = options?.maximumAttempts ?? defaultMaxAttempts;
        this.initialBackoff = options?.initialBackoff ?? defaultInitialBackoff;
        this.logLevel = options?.logLevel ?? 'error';
    }

    public async run(): Promise<T> {
        if(this.isRunning) {
            throw new Error('Task is already running');
        }

        // Ensure we can't run the task again
        this.isRunning = true;

        // Set the initial state
        this.attemptCount = 0;
        this.isInterrupted = false;
        let backoff = this.initialBackoff;

        while(!this.isInterrupted && this.attemptCount < this.maximumAttempts) {
            if(this.attemptCount === 0) {
                backoff = this.initialBackoff;
            }
            this.attemptCount = this.attemptCount + 1;
            try {
                this.log('debug', `Running`);
                const result = await this.task();
                this.log('debug', `Task completed`);
                return result;
            }
            catch(error) {
                this.log('error', `Task failed: `, error);
                if(this.attemptCount >= this.maximumAttempts) {
                    throw error;
                }
            }

            backoff = Math.min(this.maximumBackoff, this.attemptCount * backoff);
            this.log('debug', `Waiting for ${backoff}ms before retrying`);
            await this.delay(backoff);
        }

        this.isRunning = false;

        // If we reached this point the task either failed or was interrupted
        if(this.isInterrupted) {
            throw new Error(`Task was interrupted: ${this.taskId}`);
        }
        else {
            throw new Error(`Task failed to complete: ${this.taskId}`);
        }
    }

    public resetAttempts(): void {
        this.attemptCount = 0;
    }

    public interrupt() {
        this.isInterrupted = true;
        // End the current delay if one exists
        if(this.currentDelay) {
            clearTimeout(this.currentDelay.timeoutId);
            this.currentDelay.resolve();
        }
    }

    private delay(milliseconds: number): Promise<void> {
        return new Promise((resolve) => {
            const timeoutId = setTimeout(() => {
                this.currentDelay = null;
                resolve();
            }, milliseconds);
            this.currentDelay = { timeoutId, resolve };
        });
    }

    private log(level: BackoffTaskLogLevelType, message: string, ...optionalParameters: unknown[]): void {
        let shouldLog = false;
        switch(level) {
            case 'error':
                shouldLog = true;
                break;
            case 'debug':
                shouldLog = this.logLevel === 'debug';
                break;
        }

        if(!shouldLog) {
            return;
        }

        console.log(`Task: ${this.taskId}:${this.attemptCount} ${message}`, ...optionalParameters);
    }
}
