// Supported HTTP methods.
export const HttpMethodKind = {
    GET: 'GET',
    HEAD: 'HEAD',
    POST: 'POST',
    PUT: 'PUT',
    DELETE: 'DELETE',
    OPTIONS: 'OPTIONS',
    PATCH: 'PATCH',
    ALL: 'ALL',
} as const;
export type HttpMethodKindType = (typeof HttpMethodKind)[keyof typeof HttpMethodKind];

// Type for HttpMethod.
export type HttpMethodType = `${HttpMethodKindType}`;
