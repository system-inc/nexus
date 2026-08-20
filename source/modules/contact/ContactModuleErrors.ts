// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the contact module can report.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const ContactModuleErrors = {
    // Resources

    // No contact list matches the identifier given.
    ContactListNotFound: { statusCode: 404 },

    // A contact list already holds the entry being added.
    ContactListEntryAlreadyExists: { statusCode: 405 },

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer, so
     * `Contact.error` will not accept them.
     *
     * These were `ContactModuleLogEventsType` in `ContactModuleLog.ts` until
     * this merge, a second vocabulary naming the contact module's failures for
     * the board while the list above named them for the wire.
     */

    /**
     * A Discord notification about a contact list did not deliver.
     *
     * These carry the operational signal a human watches, so losing one
     * means a subscribe, an unsubscribe, or a list deletion happened that
     * nobody saw. `webhookSource` keeps the two senders one identifier.
     *
     * The error is passed whole rather than flattened into a message, so the
     * stack reaches the row.
     */
    ContactDiscordWebhookFailed: { data: typeOnly<{ webhookSource: string }>() },
} as const satisfies BaseErrorDeclarationsType;
