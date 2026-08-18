import type { BaseErrorDeclarationsType } from '@nexus/source/api/errors/BaseErrorDeclaration';

// The failures the EmailPreferences module can report.
export const EmailPreferencesModuleErrors = {
    /**
     * Suppressing an address was refused because it belongs to an account.
     *
     * An account's own preferences are managed through the account, so this
     * asks for the wrong mutation rather than for something forbidden. The
     * address is not carried: this is a privileged route, but the value is
     * still the caller's submission and it is what would fragment the row.
     */
    EmailAddressBelongsToAccount: { statusCode: 409 },
} as const satisfies BaseErrorDeclarationsType;
