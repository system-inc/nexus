// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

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
    PostNotFound: { statusCode: 404 },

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
    PostIsNotAComment: { statusCode: 400 },

    /**
     * A caller tried to change a post they did not write.
     *
     * Separate from {@link PermissionDenied}, which is a missing access role:
     * here authorship is the check, so no role an administrator could grant
     * would satisfy it.
     */
    PostAuthorshipRequired: { statusCode: 403 },

    // A vote or reaction the caller is trying to change or remove is not there.
    PostVoteNotFound: { statusCode: 404 },
    PostReactionNotFound: { statusCode: 404 },

    // The caller already left this reaction on this post.
    PostReactionAlreadyExists: { statusCode: 409 },

    // Post topics

    // No post topic matches the path, identifier, or parent given.
    PostTopicNotFound: { statusCode: 404 },

    // A topic already exists at the path and locale being created.
    PostTopicAlreadyExists: { statusCode: 409 },

    /**
     * The post is not assigned to the topic the operation names.
     *
     * 404 when the assignment row itself is the subject of the operation and
     * 400 would be wrong, so it is one status here and the throw sites that
     * used both now agree.
     */
    PostTopicAssignmentNotFound: { statusCode: 404 },

    /**
     * A per-topic post identifier is already taken within that topic.
     *
     * The submitted identifier is not carried: it is the caller's own string
     * and putting it on the row costs one identity per slug.
     */
    PostTopicPostIdentifierAlreadyExists: { statusCode: 409 },

    /**
     * A reorder named an anchor that is not in the collection being ordered.
     *
     * Raised for an after or before post missing from the topic and for an
     * after or before topic that is not a sibling under the target parent.
     * One identifier because the fact is identical: the anchor is not where the
     * reorder needs it to be.
     */
    ReorderAnchorNotFound: { statusCode: 400 },

    /**
     * A generated post identifier could not be made unique.
     *
     * A fault rather than a refusal: the generator exhausted its attempts, so
     * nothing the caller changes about the request would help.
     */
    PostTopicIdentifierGenerationFailed: { statusCode: 500 },

    /**
     * A post came back from a topic query with no assignment row behind it.
     *
     * A data inconsistency: the query joined through the assignment, so
     * reaching this means the two halves of the result disagree.
     */
    PostTopicAssignmentOrphaned: { statusCode: 500 },

    // Post attachments

    // No post revision matches the identifier given.
    PostRevisionNotFound: { statusCode: 404 },

    // No post attachment matches the identifier given.
    PostAttachmentNotFound: { statusCode: 404 },

    // A comment body was required and arrived empty.
    CommentContentMissing: { statusCode: 400 },

    /**
     * A post resolved from a query row could not then be loaded.
     *
     * Not a miss: the row came back, so the post existed a statement ago and
     * its id is in hand. Reaching here means it vanished between two queries
     * or the join dropped it, which is our fault and never the caller's, so
     * 500 rather than the 404 this would otherwise be mistaken for. The id is
     * not carried, because a post we just failed to load is not one we should
     * be describing on the wire.
     */
    PostResolvedButNotLoaded: { statusCode: 500 },

    /**
     * A field was read off a post whose relation the query did not load.
     *
     * A programming fault in the resolver, not anything the caller sent: the
     * selection set reached a getter whose backing relation was never joined,
     * so no different request would avoid it. `relation` names which one, and
     * the set is closed because it is our own field names, not caller input.
     */
    PostRelationNotLoaded: {
        statusCode: 500,
        data: typeOnly<{ relation: 'Topic' }>(),
    },

    /**
     * A database row arrived without the identifier every entity needs.
     *
     * `fromRow` builds an entity from a row we selected, so a missing id is our
     * query or our mapping having gone wrong rather than anything a caller sent.
     * `entity` says which of the three hydrators refused, which is the only part
     * that varies between them.
     */
    PostRowIdentifierMissing: {
        statusCode: 500,
        data: typeOnly<{ entity: 'Post' | 'PostAttachment' | 'PostTopic' }>(),
    },

    /**
     * A post was moved between two statuses the lifecycle does not connect.
     *
     * 409 rather than 400: the request named a real status and the post is in a
     * real state, and what refused is the pair. A caller that reloads the post
     * sees why. Both statuses are our own enum, so they travel.
     */
    PostStatusTransitionInvalid: {
        statusCode: 409,
        data: typeOnly<{ from: string; to: string }>(),
    },

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer.
     */

    /**
     * A value in a post's JSON metadata failed the guard for the shape its key
     * is read as.
     *
     * Observe mode (#f86yqc4): the read still returns the stored value, so
     * nothing refused and nothing changed for the caller. This row is how a
     * stored shape that disagrees with its interface becomes visible before
     * anything enforces it. Reported once per process per key, so `entityId`
     * is the first row seen, not every row.
     */
    PostMetadataShapeUnexpected: {
        data: typeOnly<{ entity: string; entityId: string; key: string }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
