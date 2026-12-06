// Ends the command NotNow, exit 75, saying why: the machine isn't quiet, or it is held, and the same run may pass
// later. The step and every one after it are recorded Skipped.
export class StewardCommandNotNow extends Error {
    readonly reason: string;

    constructor(reason: string) {
        super(reason);
        this.name = 'NotNow';
        this.reason = reason;
    }
}
