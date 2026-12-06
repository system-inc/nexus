// Thrown when a commit's tree can't be written where it is laid: the machine's trouble, never the tree's. Anything
// else a lay throws is about the tree or the history it was read from.
export class GitTreeLayWriteFailed extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'GitTreeLayWriteFailed';
    }
}
