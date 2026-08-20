// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the image module reports, and the one it can raise.
 *
 * The module is the client side of image processing: it names image worker
 * configurations and hands out RPC clients bound to them. Transform failures
 * are reported, because the batch continues without them. A configuration that
 * does not exist is raised, because the caller asked for one by name and there
 * is nothing to hand back.
 */
export const ImageModuleErrors = {
    // Reported only.

    /**
     * One transform in a batch did not produce an image.
     *
     * The loop continues, so the caller receives the transforms that did
     * work and nothing tells it one is absent. This is the shape behind
     * assets that ship missing a variant they should have had.
     *
     * `Batch` in the name because the worker-side failure is already
     * `ImageTransformFailed`, declared by file-storage and raised at 500 by the
     * image services. That one is a single transform refusing; this is the
     * client-side loop deciding to carry on without it, which is the fact worth
     * seeing separately.
     */
    ImageBatchTransformFailed: { data: typeOnly<{ transformName: string }>() },

    // Raisable.

    /**
     * No image worker configuration is registered under the name asked for.
     *
     * 500 rather than 404: the name comes from our own wiring, an injection
     * token or a decorator argument, and never from a request, so a caller
     * cannot correct it and no retry helps. The name itself is not carried,
     * because it is drawn from a closed set our code writes and a missing one
     * is the same fault whichever it is.
     */
    ImageWorkerConfigurationNotFound: { statusCode: 500 },
} as const satisfies BaseErrorDeclarationsType;
