// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/base/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the file storage module can report.
 *
 * Assets and their variants, the upload path including multipart, the image
 * transforms applied on the way through, and the largest file a worker declares
 * it accepts.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `BaseErrorDeclaration` for why.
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

    // Stored file keys, buckets and URLs

    /**
     * A stored file key was not `path/name.extension`.
     *
     * Separate from {@link AssetPathSegmentInvalid}, which is one segment
     * failing the character rule: here the key has no usable shape at all, so
     * there is no segment to point at. The submitted key is not carried, for
     * the same reason the segment is not: it is the caller's own string.
     */
    StoredFileKeyInvalid: { statusCode: 400 },

    /**
     * The object store accepted no object for a write.
     *
     * A fault rather than a refusal: the key and the bytes both passed our
     * checks and the store still returned nothing, so the same request would
     * have succeeded a moment earlier.
     */
    StoredFileWriteFailed: { statusCode: 500 },

    /**
     * A placeholder was asked for on a key that already holds a file.
     *
     * 409 because the request is well formed and the world is what refuses:
     * the remedy is a different key or removing the existing file, neither of
     * which is a correction to what was sent.
     */
    StoredFilePlaceholderKeyTaken: { statusCode: 409 },

    /**
     * A placeholder was requested with no expiry.
     *
     * A programming fault in our own callers rather than anything a client
     * submitted: a placeholder with no expiry is a row and possibly bytes that
     * nothing ever cleans up, so the write is refused rather than leaked.
     */
    StoredFilePlaceholderExpiryRequired: { statusCode: 500 },

    /**
     * No pending presigned placeholder matches the asset being finalized.
     *
     * The placeholder was already finalized by an earlier call or was never
     * created. 409 rather than 404: the asset id usually names a real row, and
     * the second finalize of a completed upload is a conflict with work that
     * already happened rather than a miss. The id is the caller's own value and
     * is not carried back.
     */
    AssetPlaceholderNotPending: { statusCode: 409 },

    /**
     * A finalize ran against a placeholder whose bytes were never uploaded.
     *
     * The row is pending and the object store has nothing at its key, which
     * means the client took the presigned URL and did not `PUT` to it, or the `PUT`
     * failed. 409 for the same reason the placeholder case is: the request is
     * well formed and the remedy is to upload the bytes, not to change the
     * request. The key is not carried, since it is derived from caller input.
     */
    AssetPlaceholderObjectMissing: { statusCode: 409 },

    /**
     * A bucket was asked for a presigned URL without S3 credentials.
     *
     * A deployment fault: the bucket serves through its Cloudflare binding and
     * the `FILE_STORAGE_S3_*` variables that would let it sign are unset, so no
     * request can succeed until the deployment changes.
     */
    AssetBucketPresignedUrlsNotConfigured: { statusCode: 500 },

    /**
     * A public URL was asked for on a private bucket.
     *
     * A private bucket has no public URL to generate by definition, so this can
     * never succeed as asked; callers that need one use a presigned `GET`
     * instead.
     */
    AssetBucketPrivateUrlDenied: { statusCode: 500 },

    /**
     * A bucket has no domain configured for the running environment.
     *
     * Separate from {@link AssetBucketPrivateUrlDenied}, which is a bucket that
     * is meant to have no URL: this one is meant to have one and the
     * environment's entry is missing, so it is a configuration gap.
     */
    AssetBucketDomainNotConfigured: { statusCode: 500 },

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
     * A multipart completion ran but assembled nothing the caller can have.
     *
     * The store accepted the completion, so this is not
     * {@link AssetMultipartRequestFailed}: the call landed and then the object
     * still was not there to confirm. Two conditions produce it, and `reason`
     * names which, because they need different remedies.
     *
     * `ObjectMissing` means `HEAD` found nothing at the key after the store
     * reported success, so the parts did not assemble and re-uploading them is
     * the answer. `PlaceholderMissing` means the object exists but no Pending
     * row of this mechanism does, so the bytes landed and the record to promote
     * is gone: re-uploading would write an orphan rather than fix anything.
     *
     * 400 because the first is a caller-fixable upload, and the second still
     * reaches the caller as a refusal to hand back a file that has no row.
     */
    AssetMultipartCompletionFailed: {
        statusCode: 400,
        data: typeOnly<{ reason: 'ObjectMissing' | 'PlaceholderMissing' }>(),
    },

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

    /**
     * A multipart plan could not be built from the size and part size given.
     *
     * One identifier for both bounds, discriminated by `bound`: a part size
     * outside R2's 5 MiB to 5 GiB range, and a part size small enough that the
     * file needs more than R2's 10,000 parts. They are the same request from
     * the caller's side, a part size that cannot describe this upload, and the
     * remedy for both is a different part size. Raised before anything is
     * created, so no session is left behind.
     *
     * The bound is named rather than the numbers, because the limits are R2's
     * and fixed, while the submitted size is the caller's and would put one
     * identity on the board per upload attempt.
     */
    AssetMultipartPartSizeInvalid: {
        statusCode: 400,
        data: typeOnly<{ bound: 'PartSizeRange' | 'PartCountCap' }>(),
    },

    /**
     * An S3 multipart control-plane call was refused by the object store.
     *
     * One identifier for create, complete, list and abort because they are one
     * fact to a caller: the multipart session could not be driven forward.
     * `operation` is a closed set naming which leg failed, which is the part
     * that changes the remedy, while the store's own status and body ride as
     * the cause rather than being formatted into prose. Not
     * {@link AssetMultipartCompletionFailed}, which is a completion that ran
     * and assembled nothing: here the call itself did not land.
     *
     * 502 because the failure is upstream of us. We signed a request the store
     * rejected, so nothing the caller could send differently would help.
     */
    AssetMultipartRequestFailed: {
        statusCode: 502,
        data: typeOnly<{
            operation: 'Create' | 'Complete' | 'List' | 'Abort';
            /*
             * The store's own status, carried as data rather than formatted into
             * the cause's message.
             *
             * A caller has to tell one of these apart from the others: a 404 on a
             * `List` means the upload really is gone and its row should be purged,
             * while a timeout or a signing failure means it is fine and the caller
             * should retry. Both arrived as the same identifier with the number
             * only inside a message string, so the resume path treated every
             * failure as death and deleted healthy uploads.
             *
             * Zero when the request never got a response at all.
             */
            storeStatusCode: number;
        }>(),
    },

    // Worker configuration

    /**
     * A worker declared a `maximumFileSize` that is not a positive byte count.
     *
     * 500 and boot-time: validation runs while the module is being described and
     * nothing catches it, so the worker never starts. It still runs on
     * Cloudflare, which is why the offending value is data rather than message
     * text.
     */
    FileStorageClientMaxFileSizeNotPositive: {
        statusCode: 500,
        data: typeOnly<{ maximumFileSize: number }>(),
    },

    /**
     * A worker declared a `maximumFileSize` above what multipart upload can store.
     *
     * The ceiling is the largest object the module can put on any path, so a
     * larger setting is a promise it cannot keep on every upload rather than on
     * some of them.
     */
    FileStorageClientMaxFileSizeAboveCeiling: {
        statusCode: 500,
        data: typeOnly<{ maximumFileSize: number; ceilingBytes: number }>(),
    },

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
     * Listing the parts of a live multipart upload failed for a reason other
     * than the upload being gone.
     *
     * The resume path asks the store what has been uploaded so far. A 404 there
     * means the upload really is dead and its row gets purged; anything else, a
     * timeout or a signing failure, means the upload is fine and only the
     * request went wrong. Those two used to be indistinguishable inside a bare
     * `catch {}`, so a network blip deleted healthy uploads and left nothing on
     * the board to explain it.
     *
     * Reported rather than raised on its own: the underlying failure is
     * re-thrown to the caller so it can retry, and this row exists so a pattern
     * of them is visible before anyone notices uploads restarting.
     */
    /**
     * A resume was about to purge a stale multipart row and found it gone.
     *
     * The row is re-read immediately before the purge, because the one the
     * resume started from is two network calls old by then. Reaching this means
     * the upload completed, or was aborted, in that window: the row is no longer
     * Pending, so it is not ours to delete and the caller simply starts fresh.
     *
     * Reported rather than raised, and expected to be rare. A pattern of these is
     * worth looking at, since it means two requests are racing the same key.
     */
    AssetMultipartResumeRaced: {
        data: typeOnly<{ key: string; uploadId: string }>(),
    },

    AssetMultipartResumeListFailed: {
        data: typeOnly<{ key: string; uploadId: string; storeStatusCode: number }>(),
    },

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

    /**
     * A stored file metadata value failed the shape check for its key. In observe mode the caller
     * still receives the value. The process reports once per key, with the ID of the first affected row.
     */
    StoredFileMetadataShapeUnexpected: {
        data: typeOnly<{ entity: string; entityId: string; key: string }>(),
    },

    /**
     * A worker declared a `maximumFileSize` its direct upload path cannot serve.
     *
     * Fires once at module declaration, not per request. Cloudflare rejects
     * an oversized body with a 413 before the app ever sees it, so the
     * setting reads as supported and silently is not on the direct path.
     */
    FileStorageClientMaxFileSizeInvalid: {
        data: typeOnly<{
            maximumFileSize: number;
            workerBodyLimit: number;
        }>(),
    },

    /**
     * One asset in a bulk delete did not delete.
     *
     * The mutation reports a per-asset failure list to its caller and keeps
     * going, so the other assets are gone and this one is not. The row is
     * what tells a storage outage apart from a caller passing bad ids.
     */
    AssetDeleteFailed: { data: typeOnly<{ storedFileId: string }>() },

    /**
     * A post-upload processor threw after the upload had committed.
     *
     * Deliberately swallowed so a processor can never fail finalize: the
     * original file is stored and returned, and only its derived work
     * (thumbnails, variants) is missing. `processorPattern` is what makes
     * this one identifier rather than one per processor.
     */
    FileStoragePostUploadProcessorFailed: {
        data: typeOnly<{
            processorPattern: string;
        }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
