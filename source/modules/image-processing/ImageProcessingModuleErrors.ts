// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the image worker module reports, and the one it can raise.
 *
 * The worker side of image processing: the WebAssembly and Sharp pipelines that
 * decode an image, run operations over it, and encode the result. Almost
 * everything here is reported, because the transform failure a caller actually
 * receives is `ImageTransformFailed`, declared by file-storage and raised at
 * 500 by the services in this module. These rows are what name which stage
 * broke behind that one answer.
 */
export const ImageProcessingModuleErrors = {
    // Reported only.

    /**
     * An image transform did not complete, and the request failed with 500.
     *
     * `failureStage` is what makes this one identifier rather than six. The
     * helper it replaces took a fully-formatted message as a string
     * parameter, which put the vocabulary at the call sites where nothing
     * could check it, and interpolated the operation name and the error
     * text into the sentence - one failure fragmented into one identity per
     * operation and per error string.
     *
     * `ImageWorker` in the name because `ImageTransformFailed` is the raised
     * answer, declared by file-storage. This is the row recorded beside it
     * naming where in the pipeline it gave out, matching how
     * `ImageWorkerCropBoundsInvalid` sits beside `ImageCropBoundsInvalid`.
     */
    ImageWorkerTransformFailed: {
        data: typeOnly<{
            failureStage: string;
            operationName?: string;
        }>(),
    },

    /**
     * A crop was asked for outside the bounds of its image.
     *
     * `Invalid` rather than `Failed`: nothing broke, we checked the
     * arguments against the image we have and declined them. The caller
     * gets a 500 either way, but on the board this is a bad request rather
     * than a broken encoder.
     */
    ImageWorkerCropBoundsInvalid: {
        data: typeOnly<{
            operationName: string;
        }>(),
    },

    /**
     * An image's header matched no format the service knows.
     *
     * Processing continues, because the type is only used to decide whether
     * a webp needs converting first. Recorded because it is also how an
     * unsupported upload reaching the encoder looks, one step before it
     * fails for a reason that will not mention the format.
     */
    ImageTypeNotFound: {},

    /**
     * A transform named an operation with no handler.
     *
     * On the Sharp path the operation is skipped and the pipeline
     * continues, so the caller receives an image that quietly did not have
     * the transform applied. `operationName` is the whole diagnosis.
     */
    ImageOperationNotFound: { data: typeOnly<{ operationName: string }>() },

    /**
     * Encoding a processed image to its output format failed.
     *
     * Rethrown, so the request fails; this row is what names which encoder
     * broke rather than leaving one generic transform failure.
     */
    ImageEncodeFailed: { data: typeOnly<{ outputFormat: string }>() },

    /**
     * The Photon wasm module did not load.
     *
     * Rethrown. Nothing in the wasm path can run without it, so this is the
     * whole worker being unable to serve rather than one bad image.
     */
    ImageWasmLoadFailed: {},

    /**
     * Releasing a wasm image's memory threw.
     *
     * Swallowed on purpose: a double free must never replace the real
     * outcome of the request, including an error the caller is about to
     * receive. Recorded because a persistent one is a leak in a worker that
     * holds whole images. `freeStage` separates the intermediate frees
     * inside the operation loop from the final one in `finally`.
     */
    ImageMemoryReleaseFailed: { data: typeOnly<{ freeStage: string }>() },

    // Raisable.

    /**
     * A transform was built with no image set on the builder.
     *
     * 500, because the caller is our own code assembling a transform rather
     * than anything off the wire: `ImageTransformBuilder.create` takes the
     * image, so reaching `build` without one means a hand-constructed builder
     * skipped it. Returning a transform anyway would send an empty payload to
     * the worker and fail one step later, naming the encoder instead of the
     * builder.
     */
    ImageTransformImageMissing: { statusCode: 500 },

    /*
     * The three raised answers below, moved from `FileStorageModuleErrors`.
     *
     * They sat there because their names start with Image and images are stored
     * in file storage, which buckets by prefix rather than by who raises them.
     * Every one comes from this module's wasm and sharp services. Each pairs
     * with a log-only identifier above: the raised answer a caller receives,
     * and the row naming where in the pipeline it gave out.
     */

    /*
     * The three raised answers below, moved from `FileStorageModuleErrors`.
     *
     * They sat there because their names start with Image and images are stored
     * in file storage, which is bucketing by prefix rather than by who raises
     * them. Every one comes from this module's own wasm and sharp services.
     * Each pairs with a log-only identifier above: the raised answer a caller
     * receives, and the row naming where in the pipeline it gave out.
     */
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
} as const satisfies BaseErrorDeclarationsType;
