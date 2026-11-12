/*
 * HttpEntityTag - conditional reads by entity tag (RFC 9110, section 13.1.2), so a route that names its
 * bytes with an ETag can answer a browser's revalidation with a bodiless 304 instead of the bytes again.
 */

// Dependencies - Nexus
import { HttpHeaderIfNoneMatch } from '@nexus/source/protocols/http/HttpHeaders';

/**
 * Whether the request's If-None-Match names this entity tag, so the copy the client holds is current.
 *
 * The header may list several tags, weak ones (`W/"..."`) among them, or be `*`. If-None-Match compares weakly,
 * so a weak tag matches its strong form. A request without the header matches nothing.
 *
 * @example
 * if(requestMatchesEntityTag(request, entityTag)) return new Response(null, { status: 304, headers });
 */
export function requestMatchesEntityTag(request: Request, entityTag: string): boolean {
    const ifNoneMatch = request.headers.get(HttpHeaderIfNoneMatch);
    if(ifNoneMatch === null) return false;
    const strongEntityTag = entityTag.replace(/^W\//, '');
    return ifNoneMatch.split(',').some(function(candidate) {
        const candidateEntityTag = candidate.trim().replace(/^W\//, '');
        return candidateEntityTag === '*' || candidateEntityTag === strongEntityTag;
    });
}
