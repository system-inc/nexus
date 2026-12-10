/*
 * Whether a file extension names an image format.
 *
 * A wider list than `isImageFile` in `file-types/MimeType.ts`, and deliberately so. That one answers "will
 * a browser draw this in an img tag" and excludes `svg` along with the formats Chrome cannot
 * render. This one answers "is this an image at all", which is what a caller labelling an
 * attachment as `MediaObjectKind.Image` is asking, so `svg`, `bmp`, and `tiff` all count.
 *
 * The two lists are not meant to converge. They are different questions that happen to share a
 * shape, which is why they sit in different folders rather than beside each other.
 */

/*
 * Whether an extension names an image format, for classifying a stored file.
 *
 * The list is deliberately wide, and that is what separates this from nexus's
 * `isImageFile`. This one answers "is this an image", which is the question a
 * caller labelling an attachment as `MediaObjectType.Image` is asking, so `svg`,
 * `bmp`, and `tiff` all count.
 *
 * Nexus's answers a narrower question, "will a browser draw this in an img tag",
 * and deliberately excludes the formats Chrome cannot render along with `svg`,
 * which carries its own security considerations. Do not reconcile the two lists;
 * they are different questions that happen to share a shape.
 */
export function fileIsImage(extension?: string): boolean {
    if(!extension) {
        return false;
    }
    const imageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'tiff', 'webp'];
    return imageExtensions.includes(extension.trim().toLowerCase());
}
