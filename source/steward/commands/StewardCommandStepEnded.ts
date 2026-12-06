// Answered by a StewardCommandContext whose step has already ended, since an object written then would belong to no
// open step. A step cut off by its command's deadline meets it.
export class StewardCommandStepEnded extends Error {
    constructor() {
        super('steward: the step has ended, and writes nothing more to the report');
        this.name = 'StepEnded';
    }
}
