/*
 * What a file is, worked out from its name alone, with no file system access: the MIME type an extension names, the
 * extension a MIME type is saved under, whether a MIME type matches a pattern like `image/*`, and whether a file is an
 * image the house draws. Sniffing a file's real type from its leading bytes lives beside this in `MagicBytes.ts` and
 * the validators.
 */

/*
 * Map of lowercased file extensions (without the leading dot) to their canonical
 * IANA MIME types. The set is curated, not exhaustive: we cover the formats the
 * kingdom actually encounters (images, audio, video, documents, archives, source
 * code) without pulling in a 600-row mime database that nobody can audit.
 *
 * Source-of-truth note: when an extension has multiple registered MIME types
 * (e.g. .ts is both `application/typescript` and `video/mp2t`), we pick the one
 * that matches what our codebase actually means by that extension. `.ts` is a
 * TypeScript file for us, always. It is never an MPEG-2 transport stream.
 *
 * The table also answers the other way, a MIME type's extension, and where several
 * extensions share a type the first one listed is the one a file of that type is
 * saved under. So order within a type is deliberate: `jpg` before `jpeg`, `tif`
 * before `tiff`, `html` before `htm`, `md` before `markdown`, `mp4` before `m4v`,
 * `ts` before `tsx`, `yaml` before `yml`, `gz` before `tgz`.
 */
const fileExtensionToMimeType: Record<string, string> = {
    // Images
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    heic: 'image/heic',
    heif: 'image/heif',
    tif: 'image/tiff',
    tiff: 'image/tiff',
    bmp: 'image/bmp',
    ico: 'image/vnd.microsoft.icon',
    svg: 'image/svg+xml',
    // Audio
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    flac: 'audio/flac',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    aac: 'audio/aac',
    m4a: 'audio/mp4',
    opus: 'audio/opus',
    weba: 'audio/webm',
    // Video
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
    mkv: 'video/x-matroska',
    avi: 'video/x-msvideo',
    // Documents
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    rtf: 'application/rtf',
    // Text
    txt: 'text/plain',
    md: 'text/markdown',
    markdown: 'text/markdown',
    csv: 'text/csv',
    tsv: 'text/tab-separated-values',
    html: 'text/html',
    htm: 'text/html',
    css: 'text/css',
    // Code (served as text)
    ts: 'text/typescript',
    tsx: 'text/typescript',
    js: 'text/javascript',
    jsx: 'text/javascript',
    mjs: 'text/javascript',
    cjs: 'text/javascript',
    json: 'application/json',
    jsonl: 'application/jsonl',
    yaml: 'application/yaml',
    yml: 'application/yaml',
    toml: 'application/toml',
    xml: 'application/xml',
    // Archives
    zip: 'application/zip',
    gz: 'application/gzip',
    tar: 'application/x-tar',
    tgz: 'application/gzip',
    bz2: 'application/x-bzip2',
    '7z': 'application/x-7z-compressed',
    rar: 'application/vnd.rar',
    zst: 'application/zstd',
    // Fonts
    woff: 'font/woff',
    woff2: 'font/woff2',
    ttf: 'font/ttf',
    otf: 'font/otf',
    eot: 'application/vnd.ms-fontobject',
};

/*
 * The extension a filename, path, URL or bare extension names, lowercased, or empty when it names none. A URL's query
 * and fragment are no part of its name, so `image.png?v=2` is a png. Only the last segment of a path counts, on either
 * separator, so a directory named with a dot (`v1.2.3/file`) is passed over. A name with no dot is itself the extension
 * when it is all that was given (`png`), and names none when it ends a path (`/files/png`).
 */
function extensionOf(nameOrExtension: string): string {
    const withoutQuery = nameOrExtension.split(/[?#]/u)[0] ?? '';
    const segments = withoutQuery.split(/[\\/]/u);
    const name = segments[segments.length - 1] ?? '';
    const lastDot = name.lastIndexOf('.');
    if(lastDot === -1) {
        return segments.length === 1 ? name.trim().toLowerCase() : '';
    }
    return name
        .slice(lastDot + 1)
        .trim()
        .toLowerCase();
}

/*
 * Infer a MIME type from a filename, full path, URL or extension. Returns null when
 * the extension is unknown so callers can decide their own fallback (the browser
 * File API uses `application/octet-stream`; sniffers may want to bail).
 *
 * Accepts everything that resembles a filename:
 *   inferMimeTypeFromFilename('photo.png')                    -> 'image/png'
 *   inferMimeTypeFromFilename('/path/to/Photo.PNG')           -> 'image/png'
 *   inferMimeTypeFromFilename('https://x.com/a/b/file.webp')  -> 'image/webp'
 *   inferMimeTypeFromFilename('png')                          -> 'image/png'
 *   inferMimeTypeFromFilename('.PNG')                         -> 'image/png'
 *   inferMimeTypeFromFilename('weirdfile')                    -> null
 *
 * Extension lookup is the only signal; we never read bytes. For magic-byte
 * sniffing, layer a separate helper on top (sharp.metadata, file-type, etc.).
 */
export function inferMimeTypeFromFilename(filenameOrExtension: string): string | null {
    const extension = extensionOf(filenameOrExtension);
    // The table's own entries only, so an extension spelled like an inherited name (`constructor`) names nothing.
    return Object.hasOwn(fileExtensionToMimeType, extension) ? (fileExtensionToMimeType[extension] ?? null) : null;
}

/*
 * The table read the other way: each MIME type to the first extension listed for it. A Map rather than an object, so
 * a type spelled like an inherited name (`constructor`) finds nothing.
 */
const mimeTypeToFileExtension = new Map<string, string>();
for(const [extension, mimeType] of Object.entries(fileExtensionToMimeType)) {
    if(!mimeTypeToFileExtension.has(mimeType)) {
        mimeTypeToFileExtension.set(mimeType, extension);
    }
}

/*
 * A MIME type without its parameters, trimmed and lowercased: `Image/JPEG; charset=utf-8` is `image/jpeg`. A
 * `Content-Type` header carries parameters, and MIME types are case-insensitive, so both are dropped before comparing.
 */
function essenceOf(mimeType: string): string {
    return (mimeType.split(';')[0] ?? '').trim().toLowerCase();
}

/*
 * The extension, without its dot, a file of a MIME type is saved under, or null when the table holds no such type.
 * Parameters and case are ignored, so `image/JPEG; charset=utf-8` answers `jpg`. Where several extensions share a
 * type the first the table lists is the answer (see the table's comment). Null rather than a guess from the subtype,
 * so a caller naming a stored file picks its own fallback, the extension the uploader gave or `bin`:
 *   extensionForMimeType('image/jpeg')                -> 'jpg'
 *   extensionForMimeType('text/markdown')             -> 'md'
 *   extensionForMimeType('application/octet-stream')  -> null
 */
export function extensionForMimeType(mimeType: string): string | null {
    return mimeTypeToFileExtension.get(essenceOf(mimeType)) ?? null;
}

// Whether a MIME type matches an exact type (`image/png`), one type's every subtype (`image/*`) or any type (`*/*`),
// ignoring parameters and case on both sides. A malformed type (`image`, `/png`, `image/`) matches nothing, not even
// `*/*`, and a malformed pattern matches nothing: a content type comes from outside and sometimes becomes a pattern,
// so neither throws. Slashes rather than a block comment, which would end at the first `*/*`.
export function mimeTypeMatchesPattern(mimeType: string, pattern: string): boolean {
    const mimeTypeParts = essenceOf(mimeType).split('/');
    const patternParts = essenceOf(pattern).split('/');
    const [type, subtype] = mimeTypeParts;
    const [patternType, patternSubtype] = patternParts;
    if(
        mimeTypeParts.length !== 2 ||
        patternParts.length !== 2 ||
        !type ||
        !subtype ||
        !patternType ||
        !patternSubtype ||
        type === '*' ||
        subtype === '*'
    ) {
        return false;
    }
    if(patternType === '*') {
        return patternSubtype === '*';
    }
    return patternType === type && (patternSubtype === '*' || patternSubtype === subtype);
}

// The image types the house draws inline, the formats pictures on the web come in.
const drawnImageMimeTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

/*
 * Whether a filename, path, URL or bare extension is an image the house draws: JPEG, PNG, GIF or WebP, in an `img`
 * tag with no polyfill. It is the house's one answer to whether a file is an image, asked by a server labelling an
 * attachment as an image and by the page drawing that attachment, so the two never disagree. Anything else is shown
 * as a file to open: SVG because it can carry script, HEIC and TIFF because browsers don't all draw them. Whether an
 * extension names an image format of any kind is a question of its MIME type:
 * `inferMimeTypeFromFilename(name)?.startsWith('image/')`.
 */
export function isImageFile(nameOrExtension: string): boolean {
    const mimeType = inferMimeTypeFromFilename(nameOrExtension);
    return mimeType !== null && drawnImageMimeTypes.has(mimeType);
}
