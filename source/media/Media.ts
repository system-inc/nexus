/*
 * What a piece of media is, where it lives, and how to tell its kind from a filename.
 *
 * Three files held four exports between them, and no caller wants one without knowing the others.
 */

export const MediaObjectKind = {
    Image: 'Image',
    Video: 'Video',
    File: 'File',
} as const;
export type MediaObjectKindType = (typeof MediaObjectKind)[keyof typeof MediaObjectKind];

export interface MediaObjectInterface {
    type: MediaObjectKindType;
    variant: string | null;
    url: string;
}

export function mediaObjectTypeByExtension(extension: string): MediaObjectKindType {
    if(!extension) {
        return MediaObjectKind.File;
    }

    const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.svg', '.webp', '.tiff']);

    const videoExtensions = new Set(['.mp4', '.avi', '.mov', '.wmv', '.flv', '.mkv', '.webm']);

    // Normalize: lowercase and ensure leading dot
    const normalizedExt = extension.toLowerCase().startsWith('.')
        ? extension.toLowerCase()
        : `.${extension.toLowerCase()}`;

    if(imageExtensions.has(normalizedExt)) {
        return MediaObjectKind.Image;
    }

    if(videoExtensions.has(normalizedExt)) {
        return MediaObjectKind.Video;
    }

    return MediaObjectKind.File;
}
