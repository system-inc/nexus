// Ends the command Refused, exit 2, saying why: an input it couldn't read, a toolchain that isn't there. The step and
// every one after it are recorded Skipped, since none of them judged anything.
export class StewardCommandRefuse extends Error {
    readonly reason: string;

    constructor(reason: string) {
        super(reason);
        this.name = 'Refuse';
        this.reason = reason;
    }
}
