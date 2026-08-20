// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the FileStorageClient module can report.
 *
 * `statusCode` present means the failure can be raised; absent means it can
 * only be reported.
 */
export const FileStorageApiModuleErrors = {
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

    // Log-only failures below: reported, never raised.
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
