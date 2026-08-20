// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';

// The failures the EmailEngagementClient module can report.
export const EmailEngagementApiModuleErrors = {
    // A tracked email link carried no destination to redirect to.
    EmailEngagementLinkUrlMissing: { statusCode: 400 },

    /**
     * A tracked email link pointed somewhere outside the redirect allow-list.
     *
     * Fail-secure: without this the endpoint is an open-redirect proxy from a
     * consumer domain to anywhere. The target stays out of `data` because it is
     * attacker-supplied and putting it on a row is how a probe gets its payload
     * logged verbatim.
     */
    EmailEngagementRedirectTargetNotAllowed: { statusCode: 403 },
} as const satisfies BaseErrorDeclarationsType;
