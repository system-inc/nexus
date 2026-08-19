// Numeric HTTP status codes, named for readability.
export const HttpStatusCodeKind = {
    Ok: 200,
    Created: 201,
    Accepted: 202,
    NoContent: 204,
    MovedPermanently: 301,
    Found: 302,
    SeeOther: 303,
    NotModified: 304,
    TemporaryRedirect: 307,
    PermanentRedirect: 308,
    BadRequest: 400,
    Unauthorized: 401,
    PaymentRequired: 402,
    Forbidden: 403,
    NotFound: 404,
    MethodNotAllowed: 405,
    NotAcceptable: 406,
    RequestTimeout: 408,
    Conflict: 409,
    Gone: 410,
    UnprocessableEntity: 422,
    UpgradeRequired: 426,
    TooManyRequests: 429,
    InternalServerError: 500,
    NotImplemented: 501,
    BadGateway: 502,
    ServiceUnavailable: 503,
    GatewayTimeout: 504,
} as const;
export type HttpStatusCodeKindType = (typeof HttpStatusCodeKind)[keyof typeof HttpStatusCodeKind];

/*
 * The redirect subset, named off the full set rather than restating its numbers, so the two can
 * never drift.
 */
export const HttpRedirectStatusCodeKind = {
    MovedPermanently: HttpStatusCodeKind.MovedPermanently, // 301
    SeeOther: HttpStatusCodeKind.SeeOther, // 303
    TemporaryRedirect: HttpStatusCodeKind.TemporaryRedirect, // 307
    PermanentRedirect: HttpStatusCodeKind.PermanentRedirect, // 308
} as const;
export type HttpRedirectStatusCodeKindType =
    (typeof HttpRedirectStatusCodeKind)[keyof typeof HttpRedirectStatusCodeKind];

// Define the type for HTTP status information
type HttpStatusInfoType = {
    message: string;
    code: HttpStatusCodeKindType;
};

// Create a map of status codes to their default messages
const httpStatusMap: Record<HttpStatusCodeKindType, HttpStatusInfoType> = {
    // 2xx Success
    [HttpStatusCodeKind.Ok]: {
        message: 'OK',
        code: HttpStatusCodeKind.Ok,
    },
    [HttpStatusCodeKind.Created]: {
        message: 'Created',
        code: HttpStatusCodeKind.Created,
    },
    [HttpStatusCodeKind.Accepted]: {
        message: 'Accepted',
        code: HttpStatusCodeKind.Accepted,
    },
    [HttpStatusCodeKind.NoContent]: {
        message: 'No Content',
        code: HttpStatusCodeKind.NoContent,
    },

    // 3xx Redirection
    [HttpStatusCodeKind.MovedPermanently]: {
        message: 'Moved Permanently',
        code: HttpStatusCodeKind.MovedPermanently,
    },
    [HttpStatusCodeKind.Found]: {
        message: 'Found',
        code: HttpStatusCodeKind.Found,
    },
    [HttpStatusCodeKind.SeeOther]: {
        message: 'See Other',
        code: HttpStatusCodeKind.SeeOther,
    },
    [HttpStatusCodeKind.NotModified]: {
        message: 'Not Modified',
        code: HttpStatusCodeKind.NotModified,
    },
    [HttpStatusCodeKind.TemporaryRedirect]: {
        message: 'Temporary Redirect',
        code: HttpStatusCodeKind.TemporaryRedirect,
    },
    [HttpStatusCodeKind.PermanentRedirect]: {
        message: 'Permanent Redirect',
        code: HttpStatusCodeKind.PermanentRedirect,
    },

    // 4xx Client Errors
    [HttpStatusCodeKind.BadRequest]: {
        message: 'Bad Request',
        code: HttpStatusCodeKind.BadRequest,
    },
    [HttpStatusCodeKind.Unauthorized]: {
        message: 'Unauthorized',
        code: HttpStatusCodeKind.Unauthorized,
    },
    [HttpStatusCodeKind.PaymentRequired]: {
        message: 'Payment Required',
        code: HttpStatusCodeKind.PaymentRequired,
    },
    [HttpStatusCodeKind.Forbidden]: {
        message: 'Forbidden',
        code: HttpStatusCodeKind.Forbidden,
    },
    [HttpStatusCodeKind.NotFound]: {
        message: 'Not Found',
        code: HttpStatusCodeKind.NotFound,
    },
    [HttpStatusCodeKind.MethodNotAllowed]: {
        message: 'Method Not Allowed',
        code: HttpStatusCodeKind.MethodNotAllowed,
    },
    [HttpStatusCodeKind.NotAcceptable]: {
        message: 'Not Acceptable',
        code: HttpStatusCodeKind.NotAcceptable,
    },
    [HttpStatusCodeKind.RequestTimeout]: {
        message: 'Request Timeout',
        code: HttpStatusCodeKind.RequestTimeout,
    },
    [HttpStatusCodeKind.Conflict]: {
        message: 'Conflict',
        code: HttpStatusCodeKind.Conflict,
    },
    [HttpStatusCodeKind.Gone]: {
        message: 'Gone',
        code: HttpStatusCodeKind.Gone,
    },
    [HttpStatusCodeKind.UnprocessableEntity]: {
        message: 'Unprocessable Entity',
        code: HttpStatusCodeKind.UnprocessableEntity,
    },
    [HttpStatusCodeKind.UpgradeRequired]: {
        message: 'Upgrade Required',
        code: HttpStatusCodeKind.UpgradeRequired,
    },
    [HttpStatusCodeKind.TooManyRequests]: {
        message: 'Too Many Requests',
        code: HttpStatusCodeKind.TooManyRequests,
    },

    // 5xx Server Errors
    [HttpStatusCodeKind.InternalServerError]: {
        message: 'Internal Server Error',
        code: HttpStatusCodeKind.InternalServerError,
    },
    [HttpStatusCodeKind.NotImplemented]: {
        message: 'Not Implemented',
        code: HttpStatusCodeKind.NotImplemented,
    },
    [HttpStatusCodeKind.BadGateway]: {
        message: 'Bad Gateway',
        code: HttpStatusCodeKind.BadGateway,
    },
    [HttpStatusCodeKind.ServiceUnavailable]: {
        message: 'Service Unavailable',
        code: HttpStatusCodeKind.ServiceUnavailable,
    },
    [HttpStatusCodeKind.GatewayTimeout]: {
        message: 'Gateway Timeout',
        code: HttpStatusCodeKind.GatewayTimeout,
    },
};

// A class to handle HTTP status information
export class HttpStatus {
    // Get status info by code
    static getStatusInfo(code: HttpStatusCodeKindType): HttpStatusInfoType {
        return httpStatusMap[code];
    }

    // Get just the message for a given status code
    static getMessage(code: number): string {
        /*
         * A code arriving off the wire need not be one this map knows. Indexing blind used to read
         * `undefined.message` and throw, which is a worse answer than saying so.
         */
        return httpStatusMap[code as HttpStatusCodeKindType]?.message ?? 'Unknown Status';
    }

    static isValidHttpStatus(code: number): boolean {
        return code in httpStatusMap;
    }
}
