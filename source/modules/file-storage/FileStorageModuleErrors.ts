import { typeOnly } from '@nexus/source/utilities/type/Types';
import type { BaseErrorDeclarationsType } from '@nexus/source/api/errors/BaseErrorDeclaration';

/**
 * The failures the file storage module can report.
 *
 * Assets and their variants, the upload path including multipart, and the image
 * transforms applied on the way through.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const FileStorageModuleErrors = {
    // Uploads

    /**
     * An upload arrived with no `Content-Type` header or an empty body.
     *
     * One identifier because there is nothing to process either way, and the
     * remedy is the same: send the file.
     */
    UploadContentMissing: { statusCode: 400 },

    // Assets and managed files

    /**
     * No managed asset matches the lookup.
     *
     * Raised by reads, updates, moves and folder renames alike, which are the
     * same lookup reached from several mutations. The submitted id is not
     * carried: the caller sent it and putting it back costs one identity per
     * asset.
     */
    AssetNotFound: { statusCode: 404 },

    // A named variant is not present on the asset.
    AssetVariantNotFound: { statusCode: 404 },

    /**
     * Removing the original variant was refused.
     *
     * The original is the asset, so this can never succeed as asked, which is
     * why it is not {@link AssetVariantNotFound}: the variant is there and the
     * rule is what refuses.
     */
    AssetOriginalVariantRemovalDenied: { statusCode: 400 },

    /**
     * A storage path segment used characters outside the accepted set.
     *
     * The rejected segment is the caller's own string and is not carried.
     * `accepted` names the rule instead, which is the part a client needs to
     * correct the path.
     */
    AssetPathSegmentInvalid: {
        statusCode: 400,
        data: typeOnly<{ accepted: string }>(),
    },

    /**
     * A bucket was named that this deployment will not write to.
     *
     * Covers a bucket missing from settings, a deployment that allows no
     * per-request selection at all, and one outside the allowed list. All
     * three are the same fact from the caller's side, that this bucket is not
     * available to them, and splitting them would tell a caller which buckets
     * a deployment has.
     */
    AssetBucketNotAllowed: { statusCode: 400 },

    /**
     * No default bucket is configured.
     *
     * A deployment fault rather than anything the caller submitted, which is
     * why it is 500 and separate from {@link AssetBucketNotAllowed}: the
     * request named no bucket and there was nothing to fall back to.
     */
    AssetDefaultBucketNotConfigured: { statusCode: 500 },

    /**
     * A content type is not one this deployment stores.
     *
     * The submitted type is not carried back: it is the caller's own string
     * and the fail-closed admission gate is the whole message.
     */
    AssetContentTypeNotAllowed: { statusCode: 400 },

    /**
     * An upload declared more bytes than its type permits.
     *
     * Carries the shape of the failure rather than the file, so one oversized
     * upload does not put a name or a type on the board per attempt.
     */
    AssetTooLarge: {
        statusCode: 400,
        data: typeOnly<{ limit: number; length: number }>(),
    },

    /**
     * An upload arrived with no content type or no content length.
     *
     * Distinct from {@link UploadContentMissing}, which is an empty body: here
     * the framing headers are what is absent, so we cannot tell what was sent
     * or how much of it.
     */
    AssetUploadHeadersMissing: { statusCode: 400 },

    /**
     * A declared length and the received body disagree.
     *
     * A truncated or padded upload, so the bytes cannot be trusted even though
     * each half of the request is well formed on its own.
     */
    AssetContentLengthMismatch: { statusCode: 400 },

    /**
     * An upload failed its type's content validator.
     *
     * The validator's own message is not carried: it describes our checks and
     * a caller can do nothing with it beyond sending a real file of the type
     * they claimed.
     */
    AssetContentInvalid: { statusCode: 400 },

    /**
     * A variant preset or variant name is not one this deployment defines.
     *
     * One identifier for both because the remedy is identical, and `accepted`
     * names what is defined, which is the part that varies between the two
     * call sites and is ours to publish.
     */
    AssetVariantUnknown: {
        statusCode: 400,
        data: typeOnly<{ accepted: readonly string[] }>(),
    },

    /**
     * A stored file could not be read back after it was written.
     *
     * A fault: the upload already succeeded, so the request was fine and
     * something between the write and the read is what broke.
     */
    AssetPostUploadReadFailed: { statusCode: 500 },

    // Multipart uploads

    // No pending multipart upload matches the asset or key given.
    AssetMultipartUploadNotFound: { statusCode: 404 },

    /**
     * A multipart upload is already in progress for the key and cannot be
     * joined.
     *
     * Raised for a session whose stored metadata is incomplete and for one
     * whose size or part size disagrees with the new request. One identifier
     * because the remedy is the same either way: abort the session or upload
     * to a different path.
     */
    AssetMultipartUploadInProgress: { statusCode: 409 },

    /**
     * A multipart completion did not assemble an object.
     *
     * The parts were rejected or nothing came back from storage, which the
     * caller can act on by re-uploading the parts, so it is a 400 rather than
     * a fault.
     */
    AssetMultipartCompletionFailed: { statusCode: 400 },

    /**
     * A pending multipart row carries no upload id.
     *
     * A data inconsistency rather than a refusal: the row is only written
     * alongside the id, so reaching this means the two disagree.
     */
    AssetMultipartUploadIdMissing: { statusCode: 500 },

    /**
     * A declared file size was not a positive number of bytes.
     *
     * Separate from {@link AssetTooLarge}, which is a real size past a limit:
     * this one cannot describe any file at all.
     */
    AssetSizeInvalid: { statusCode: 400 },

    // Image processing

    /**
     * An image transform could not be completed.
     *
     * Covers decoding, metadata reads, unknown operations and the operations
     * themselves, which are one fact to a caller: the pipeline did not
     * produce an image. The stage and the operation are recorded on the log
     * row and the underlying error rides as the cause, so one broken build
     * does not become one identity per operation name.
     */
    ImageTransformFailed: { statusCode: 500 },

    /**
     * A crop was asked for outside the image it was aimed at.
     *
     * Named apart from {@link ImageTransformFailed} because nothing of ours
     * broke: the arguments did not satisfy a bound we checked, and the same
     * request will fail the same way until the caller changes it.
     */
    ImageCropBoundsInvalid: { statusCode: 500 },

    /**
     * An image carried no readable header, or decoded to nothing.
     *
     * The input is too short or empty to identify, so it is not an image we
     * can refuse for its type: there is nothing there to type.
     */
    ImageContentUnreadable: { statusCode: 500 },

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer, so
     * `FileStorage.error` will not accept them.
     *
     * These were `FileStorageModuleLogEventsType` in `FileStorageModuleLog.ts`
     * until this merge, a second vocabulary naming the file storage module's
     * failures for the board while the list above named them for the wire.
     */

    /**
     * The cleanup cron could not purge a file it had selected.
     *
     * The row survives to the next cycle, so a single failure is not a
     * leak; a persistent one is, because the R2 bytes and the row both
     * stay forever while the cron reports an error count nobody reads.
     */
    FileStoragePurgeFailed: {
        data: typeOnly<{ storedFileId: string; bucket: string }>(),
    },

    /**
     * A file to purge named a bucket this worker does not have.
     *
     * The row is skipped every cycle forever: the cleanup cron can never
     * reclaim it, because nothing in this worker can address that bucket.
     * That is a deployment mismatch, not a transient fault.
     */
    FileStorageBucketNotFound: {
        data: typeOnly<{ storedFileId: string; bucket: string }>(),
    },

    /**
     * Deleting objects from the object store failed.
     *
     * Rethrown deliberately, so the caller skips the row and retries next
     * cycle rather than dropping the database row and orphaning the bytes.
     * This row is what makes a repeated failure visible before the bucket
     * fills.
     */
    FileStorageObjectDeleteFailed: { data: typeOnly<{ keyCount: number }>() },

    /**
     * The cleanup cron's Discord summary did not deliver.
     *
     * The purge itself already happened; what is lost is the only report
     * anybody reads, so a cron that starts failing looks identical to one
     * that stopped running.
     */
    FileStorageCleanupWebhookFailed: {},
} as const satisfies BaseErrorDeclarationsType;
