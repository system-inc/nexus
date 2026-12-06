// Answered once a destination failed. An object half written can't read whole, so every later call answers it.
export class StewardReportWriterBroken extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'WriterBroken';
    }
}
