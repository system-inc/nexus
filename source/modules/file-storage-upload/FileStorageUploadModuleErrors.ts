// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the FileStorageUpload module can report.
 *
 * `statusCode` present means the failure can be raised; absent means it can only
 * be reported. The two log-only entries happen after the caller already has its
 * answer, so there is nothing left to refuse.
 */
export const FileStorageUploadModuleErrors = {
    // File uploads

    /**
     * An uploaded file's contents do not match the type it claims.
     *
     * The filename stays out of `data`: it is attacker-supplied on an upload
     * route, and `reason` is the diagnosis. See the note on
     * `ReviewEmailAddressInvalid` for the same judgment.
     */
    UploadFileContentInvalid: {
        statusCode: 400,
        data: typeOnly<{ reason: string | null }>(),
    },

    /**
     * A processor for an uploaded file threw and was swallowed.
     *
     * The original upload is stored and returned to the caller, so the request
     * succeeds while its derived work is silently absent. Nothing downstream
     * distinguishes "this file has no variants" from "this file has no variants
     * because generating them broke."
     */
    FileStorageUploadProcessorFailed: {},

    /**
     * One image variant did not store.
     *
     * The other variants still upload, so a partially-processed image ships
     * looking complete. `variantName` is what varies and is what tells a single
     * bad size apart from the whole processor being down.
     */
    FileStorageImageVariantFailed: {
        data: typeOnly<{ variantName: string }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
