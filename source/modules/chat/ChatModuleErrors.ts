// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures shared between the ApiWorker and ChatWorker.
 *
 * Declared here rather than in either worker because both raise them and they
 * cross the RPC boundary between the two. Two name-identical declarations kept in
 * step by convention is the drift this vocabulary exists to remove.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const ChatModuleErrors = {
    // Chat, shared between the api worker and the chat engine

    /**
     * No conversation matches the request, or one does and this caller is not a
     * participant.
     *
     * One identifier for both, so a caller cannot tell an existing conversation
     * apart from an absent one and enumerate them.
     *
     * Declared here rather than in either worker because both raise it and it
     * crosses the RPC boundary between them. Two name-identical declarations
     * kept in step by convention is the drift this vocabulary exists to remove.
     */
    ConversationNotFound: { statusCode: 404 },

    /**
     * A companion reserved for an internal purpose is missing from the
     * configuration.
     *
     * Our misconfiguration rather than a bad request, which is why it answers
     * 500. Ten call sites reported it as 404 or 400, so a client saw its own
     * request refused for a fault it could not cause and could not fix.
     *
     * Shared for the same reason as {@link ConversationNotFound}: both workers
     * raise it and it crosses the RPC boundary between them.
     */
    ReservedCompanionNotConfigured: {
        statusCode: 500,
        data: typeOnly<{
            purpose: 'Compact' | 'TitleRecommendation' | 'PerspectiveModeSummary' | 'Agent' | 'Default';
        }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
