/*
 * What a schema's parse throws for a value that isn't of its type. Its own class, so a catch around a parse takes the
 * refusal it was written for and lets a bug in a guard or a validator go on up.
 */
export class SchemaParseError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SchemaParseError';
    }
}
