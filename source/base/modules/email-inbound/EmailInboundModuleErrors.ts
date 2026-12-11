// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/base/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the EmailInbound module can report.
 *
 * `statusCode` present means the failure can be raised; absent means it can only
 * be reported.
 */
export const EmailInboundModuleErrors = {
    /**
     * No inbound parser is configured, so nothing can read an arriving email.
     *
     * 500 and provider-time: the module resolves its parser from whichever
     * credential is present, and with none present it has no way to serve the
     * inbound route at all. A worker in that state fails identically on every
     * delivery rather than on some of them.
     */
    EmailInboundParserUnavailable: { statusCode: 500 },

    /**
     * A SendGrid webhook signature did not parse as Distinguished Encoding Rules (DER).
     *
     * The verifier walks an `ASN.1` structure by hand, and each step names the
     * byte it expected. `stage` carries which check refused, which is the whole
     * diagnosis: a truncated payload, a wrong curve and a trailing-byte attack
     * all arrive here and mean different things.
     *
     * 400 because the caller sent it. The signature bytes stay out of `data`:
     * they are attacker-supplied and putting them on a row is how a probe gets
     * its payload logged verbatim.
     */
    EmailInboundSignatureMalformed: {
        statusCode: 400,
        data: typeOnly<{ stage: string }>(),
    },

    // Log-only failures below: reported, never raised.
    /**
     * An inbound-parse webhook was refused before it was read.
     *
     * Deliberate refusal at the security boundary: either the signature
     * headers were absent or the signature did not verify, and we answered
     * 401 without touching the body. It must never bury a real fault, which
     * is why these are warnings.
     *
     * `rejectionReason` is a fixed bucket, not the verifier's own sentence.
     * Three of the verifier's five reasons interpolate a varying value (the
     * timestamp age, an underlying error message), so carrying that string
     * here would group by nothing. The full sentence rides as the error
     * instead, where it is still on the row and no longer splits the data.
     */
    InboundEmailSignatureRejected: {
        data: typeOnly<{
            rejectionReason: string;
        }>(),
    },

    /**
     * A verified inbound email's body did not parse as multipart form data.
     *
     * The signature checked out, so this is our own reading of a payload we
     * already trust. The sender is answered 400 and SendGrid drops the
     * message, so the customer's email is gone.
     */
    InboundEmailPayloadInvalid: {},

    /**
     * Handing a parsed inbound email to the parser service threw.
     *
     * Answered 500, which makes SendGrid retry, so this failing repeatedly
     * is the shape that produces duplicate tickets from one email.
     */
    InboundEmailParsingFailed: {},

    /**
     * One plugin's handling of an inbound email threw.
     *
     * Caught per plugin so the others still run and the log row is still
     * written, which means the request answers 200 and nothing else marks
     * that this plugin did no work. `pluginName` is what varies.
     */
    InboundEmailPluginFailed: { data: typeOnly<{ pluginName: string }>() },
} as const satisfies BaseErrorDeclarationsType;
