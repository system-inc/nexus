import type { BaseErrorDeclarationsType } from '../../api/errors/BaseErrorIdentifier';

/**
 * The failures the contact module can report.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const ContactModuleErrors = {
    // Resources

    // No contact list matches the identifier given.
    ContactListNotFound: { statusCode: 404, data: null },

    // A contact list already holds the entry being added.
    ContactListEntryAlreadyExists: { statusCode: 405, data: null },
} as const satisfies BaseErrorDeclarationsType;
