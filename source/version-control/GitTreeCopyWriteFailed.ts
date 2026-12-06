// Thrown when a commit's tree can't be written where it is copied: the machine's trouble, never the tree's. Anything
// else a copy throws is about the tree or the history it was read from.
export class GitTreeCopyWriteFailed extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'GitTreeCopyWriteFailed';
    }
}
