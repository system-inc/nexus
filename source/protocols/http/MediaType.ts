export const MediaTypeApplicationJson = 'application/json';
export const MediaTypeApplicationOctetStream = 'application/octet-stream';
export const MediaTypeApplicationFormUrlEncoded = 'application/x-www-form-urlencoded';
export const MediaTypeApplicationXml = 'application/xml';
export const MediaTypeApplicationPdf = 'application/pdf';
export const MediaTypeApplicationZip = 'application/zip';
export const MediaTypeApplicationGraphql = 'application/graphql';
export const MediaTypeApplicationJavascript = 'application/javascript';

export const MediaTypeTextPlain = 'text/plain';
export const MediaTypeTextHtml = 'text/html';
export const MediaTypeTextCss = 'text/css';
export const MediaTypeTextJavascript = 'text/javascript';

export const MediaTypeImagePng = 'image/png';
export const MediaTypeImageJpeg = 'image/jpeg';
export const MediaTypeImageGif = 'image/gif';
export const MediaTypeImageSvgXml = 'image/svg+xml';

export const MediaTypeMultipartFormData = 'multipart/form-data';
export const MediaTypeMultipartMixed = 'multipart/mixed';

export function isMediaTypeJson(mediaType: string): boolean {
    // A Content-Type header may carry parameters (e.g.
    // `application/json; charset=utf-8`); compare only the media type,
    // dropping anything after the first `;`.
    const parameterIndex = mediaType.indexOf(';');
    const essence = (parameterIndex === -1 ? mediaType : mediaType.slice(0, parameterIndex))
        .trim()
        .toLocaleLowerCase();
    return essence === MediaTypeApplicationJson;
}

export function isMediaTypeText(mediaType: string): boolean {
    return mediaType.toLocaleLowerCase().startsWith('text/');
}
