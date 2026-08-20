// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

// The failures the EmailSending module can report.
export const EmailSendingModuleErrors = {
    /**
     * An email could not be sent because the address is suppressed.
     *
     * Previously thrown as a bare `'EMAIL_SUPPRESSION_ERROR'` string literal
     * that belonged to no union at all, which typechecked only because the
     * field was typed `string`.
     */
    EmailAddressSuppressed: {
        statusCode: 422,
        data: typeOnly<{ toAddress: string; blockReason: string }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
