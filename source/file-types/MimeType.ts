/*
 * What a file is, worked out from its name alone, with no file system access: the MIME type an extension names, and
 * whether a path is an image a browser draws. Sniffing a file's real type from its leading bytes lives beside this in
 * `MagicBytes.ts` and the validators.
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
 * Infer a MIME type from a filename, full path, or extension. Returns null when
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
    if(!filenameOrExtension) return null;
    // Strip query/hash for URL-like inputs so `image.png?v=2` still resolves.
    const cleaned = filenameOrExtension.split(/[?#]/)[0] ?? '';
    // Find the segment after the last dot, which works for both `file.ext` and `ext`.
    const lastDot = cleaned.lastIndexOf('.');
    const tail = lastDot === -1 ? cleaned : cleaned.slice(lastDot + 1);
    // Take everything after the last path separator (Windows-safe) so directory
    // names with dots (`v1.2.3/file`) don't confuse us when the input is a path.
    const afterSlash = tail.split(/[\\/]/).pop() ?? tail;
    const extension = afterSlash.toLowerCase().trim();
    if(!extension) return null;
    return fileExtensionToMimeType[extension] ?? null;
}

/*
 * Determines whether a path looks like an image the browser can render in an
 * <img> tag without a polyfill. The set is intentionally narrow: adding
 * svg/heic/avif/tiff/bmp here would change rendering behavior in FileCarousel
 * and similar components (heic/tiff/bmp don't render in Chrome; svg has its
 * own security considerations). If you need "is this an image *format*?" use
 * `inferMimeTypeFromFilename(path)?.startsWith('image/')` and decide per call.
 */
export function isImageFile(path: string): boolean {
    return /\.(jpg|jpeg|png|gif|webp)$/i.test(path);
}
