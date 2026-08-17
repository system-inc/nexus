import { typeOnly } from '../../utilities/type/Types';
import type { BaseErrorDeclarationsType } from '../../api/errors/BaseErrorIdentifier';

/**
 * The failures the post module can report.
 *
 * Posts, topics, comments, reactions and the ordering operations over them.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const PostModuleErrors = {
    // Posts

    /**
     * No post matches the lookup, or the one found is not visible to it.
     *
     * Deliberately one identifier for a missing row, a deleted one, and one
     * filtered out by status or by root: splitting them would let a caller use
     * the difference to discover which posts exist and what state they are in.
     * Raised by post reads, votes, reactions, reports, comments and replies
     * alike, which are the same lookup reached from several mutations.
     */
    PostNotFound: { statusCode: 404, data: null },

    /**
     * A post refuses the interaction its own flags disable.
     *
     * `interaction` says which of voting, downvoting, reacting or commenting
     * was asked for. One identifier because the fact is the same in every case,
     * the post is real and its author turned that interaction off, and the
     * remedy is the same too: there is none, so a client hides the control
     * rather than retrying.
     */
    PostInteractionNotAllowed: {
        statusCode: 409,
        data: typeOnly<{ interaction: string }>(),
    },

    // A mutation that only accepts comments and replies was aimed at a root post.
    PostIsNotAComment: { statusCode: 400, data: null },

    /**
     * A caller tried to change a post they did not write.
     *
     * Separate from {@link PermissionDenied}, which is a missing access role:
     * here authorship is the check, so no role an administrator could grant
     * would satisfy it.
     */
    PostAuthorshipRequired: { statusCode: 403, data: null },

    // A vote or reaction the caller is trying to change or remove is not there.
    PostVoteNotFound: { statusCode: 404, data: null },
    PostReactionNotFound: { statusCode: 404, data: null },

    // The caller already left this reaction on this post.
    PostReactionAlreadyExists: { statusCode: 409, data: null },

    // Post topics

    // No post topic matches the path, identifier, or parent given.
    PostTopicNotFound: { statusCode: 404, data: null },

    // A topic already exists at the path and locale being created.
    PostTopicAlreadyExists: { statusCode: 409, data: null },

    /**
     * The post is not assigned to the topic the operation names.
     *
     * 404 when the assignment row itself is the subject of the operation and
     * 400 would be wrong, so it is one status here and the throw sites that
     * used both now agree.
     */
    PostTopicAssignmentNotFound: { statusCode: 404, data: null },

    /**
     * A per-topic post identifier is already taken within that topic.
     *
     * The submitted identifier is not carried: it is the caller's own string
     * and putting it on the row costs one identity per slug.
     */
    PostTopicPostIdentifierAlreadyExists: { statusCode: 409, data: null },

    /**
     * A reorder named an anchor that is not in the collection being ordered.
     *
     * Raised for an after or before post missing from the topic and for an
     * after or before topic that is not a sibling under the target parent.
     * One identifier because the fact is identical, the anchor is not where
     * the reorder needs it to be, and prose was the only thing separating
     * four spellings of it.
     */
    ReorderAnchorNotFound: { statusCode: 400, data: null },

    /**
     * A generated post identifier could not be made unique.
     *
     * A fault rather than a refusal: the generator exhausted its attempts, so
     * nothing the caller changes about the request would help.
     */
    PostTopicIdentifierGenerationFailed: { statusCode: 500, data: null },

    /**
     * A post came back from a topic query with no assignment row behind it.
     *
     * A data inconsistency: the query joined through the assignment, so
     * reaching this means the two halves of the result disagree.
     */
    PostTopicAssignmentOrphaned: { statusCode: 500, data: null },

    // Post attachments

    // No post revision matches the identifier given.
    PostRevisionNotFound: { statusCode: 404, data: null },

    // No post attachment matches the identifier given.
    PostAttachmentNotFound: { statusCode: 404, data: null },

    // A comment body was required and arrived empty.
    CommentContentMissing: { statusCode: 400, data: null },
} as const satisfies BaseErrorDeclarationsType;
