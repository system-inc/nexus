// Answered by a writer asked to write after close, since the report already ended.
export class StewardReportWriterClosed extends Error {
    constructor() {
        super('report: the writer is closed');
        this.name = 'WriterClosed';
    }
}
