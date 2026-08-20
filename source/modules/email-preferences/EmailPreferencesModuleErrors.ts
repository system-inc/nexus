// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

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

    /**
     * A preference update named topics that are not registered.
     *
     * 400: the registered set is fixed at boot and published, so a caller can
     * send a different list and succeed. The submitted names are not carried,
     * because they are arbitrary caller strings and would fragment one refusal
     * into one identity per typo; `invalidCount` is bounded and enough for a
     * form to say how many entries to fix.
     */
    EmailTopicsInvalid: {
        statusCode: 400,
        data: typeOnly<{ invalidCount: number }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
