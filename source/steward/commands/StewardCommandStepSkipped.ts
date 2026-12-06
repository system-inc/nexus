// What StewardCommandContext.skip answers, for the step to throw: the step had nothing to do on this run, and ends
// Skipped with reason, its own words for people. A skip fails nothing, and the run goes on to the next step.
export class StewardCommandStepSkipped extends Error {
    readonly reason: string;

    constructor(reason: string) {
        super(reason);
        this.name = 'StepSkipped';
        this.reason = reason;
    }
}
