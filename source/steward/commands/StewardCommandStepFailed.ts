// What StewardCommandContext.fail answers once the step's Failure is recorded, for the step to throw. A step that
// throws it ends Failed with that Failure alone, since the Failure already says why.
export class StewardCommandStepFailed extends Error {
    constructor() {
        super('steward: the step recorded why it failed');
        this.name = 'StepFailed';
    }
}
