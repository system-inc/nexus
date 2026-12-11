/*
 * Reading a User-Agent header: what kind of device sent the request, its operating system, the browser or app that
 * sent it, and whether a page is rendering inside a web view and whose. One parse answers all of it, so a server
 * logging the device a person signed in from and a page deciding whether it sits inside a native app's shell read the
 * same string the same way. Safe anywhere, a server or a page: it reads only the text it is given.
 */

// What kind of device a request came from, as its User-Agent tells it. A server stores these words, so they are values
// as well as a type.
export const DeviceCategoryKind = {
    Desktop: 'Desktop',
    Mobile: 'Mobile',
    Tablet: 'Tablet',
    Unknown: 'Unknown',
} as const;
export type DeviceCategoryKindType = (typeof DeviceCategoryKind)[keyof typeof DeviceCategoryKind];

// What kind of program sent a request: a web browser, an app that names itself, or one the User-Agent doesn't say.
export const ClientCategoryKind = {
    WebBrowser: 'WebBrowser',
    App: 'App',
    Unknown: 'Unknown',
} as const;
export type ClientCategoryKindType = (typeof ClientCategoryKind)[keyof typeof ClientCategoryKind];

// What a server records for a request that sent no User-Agent, so the field always holds text and an empty header and
// a missing one read the same. It parses as unknown in every part.
export const UnknownUserAgent = '[Unknown]';

/*
 * Which app is rendering the page. 'NativeApp' is a native shell, ours or another project's, matching the
 * `{Name}-App/{version}` convention; 'Generic' is a web view that couldn't be attributed; null is a regular browser.
 */
export type WebViewHostType =
    | 'NativeApp'
    | 'Instagram'
    | 'Facebook'
    | 'Messenger'
    | 'TikTok'
    | 'Twitter'
    | 'LinkedIn'
    | 'Snapchat'
    | 'Pinterest'
    | 'Threads'
    | 'Line'
    | 'WeChat'
    | 'Generic'
    | null;

// The mobile platform a web view runs on, 'Other' for a desktop or one the User-Agent doesn't say.
export type WebViewPlatformType = 'iOS' | 'Android' | 'Other';

/*
 * A native app shell's own account of itself, from a User-Agent such as `Phi-App/2.0.1 (iOS 26.2; iPhone18,1)` or
 * `Phi Dev-App/2.0.1 (iOS 26.2; iPhone18,1)`.
 */
export interface NativeAppInformationInterface {
    // The app's name as the User-Agent spells it: `Phi`, `Phi Dev`, `Phi Insiders`, `Connected`.
    name: string;
    // Its version: `2.0.1`.
    version: string;
    // The operating system's version inside the parentheses, `26.2`, or null when it isn't there.
    operatingSystemVersion: string | null;
    // The device's model or release identifier, `iPhone18,1`, or null when it isn't there.
    deviceModel: string | null;
}

export interface UserAgentInformationInterface {
    // The User-Agent this was read from, empty when there was none.
    raw: string;
    // The kind of device, Unknown when the User-Agent names none this knows.
    deviceCategory: DeviceCategoryKindType;
    // The operating system, `Windows`, `macOS`, `iOS` or `Android`, and its version, each null when unrecognized.
    operatingSystemName: string | null;
    operatingSystemVersion: string | null;
    // The program that sent the request: a browser by its name and version, an app by the name it gives itself.
    clientCategory: ClientCategoryKindType;
    clientName: string | null;
    clientVersion: string | null;
    // Whether the page renders inside a web view, a native app's shell or another app's in-app browser.
    isWebView: boolean;
    // The app rendering the page, when it is a web view. See WebViewHostType.
    host: WebViewHostType;
    // The mobile platform, 'Other' for a desktop or an unrecognized one.
    platform: WebViewPlatformType;
    // A native app shell's account of itself, present only when host is 'NativeApp'. A project reads nativeApp.name to
    // learn whether the User-Agent is its own app, and which variant: production, Dev, Insiders.
    nativeApp: NativeAppInformationInterface | null;
}

/*
 * Third-party web view signatures, the first match winning. Messenger is tried before Facebook, since a Messenger
 * User-Agent carries `FBAN` too, and Threads before Instagram, since Barcelona appears beside Instagram's tokens.
 * Messenger's own token starts at a word's edge, so WeChat's MicroMessenger isn't read as Messenger.
 */
const thirdPartyWebViewMatchers: { host: Exclude<WebViewHostType, 'NativeApp' | 'Generic' | null>; pattern: RegExp }[] =
    [
        { host: 'Messenger', pattern: /FBAN\/(MessengerForiOS|FB4A.*Messenger)|\bMessenger\/[\d.]+/ },
        { host: 'Facebook', pattern: /FBAN\/(FBIOS|FB4A)|FB_IAB|FBAV\//i },
        { host: 'Threads', pattern: /Barcelona\/[\d.]+/ },
        { host: 'Instagram', pattern: /Instagram [\d.]+/ },
        { host: 'TikTok', pattern: /musical_ly|BytedanceWebview|aweme|TikTok/i },
        { host: 'Twitter', pattern: /Twitter(?:Android)?\/[\d.]+|TwitterAndroid/ },
        { host: 'LinkedIn', pattern: /LinkedInApp/i },
        { host: 'Snapchat', pattern: /Snapchat\/[\d.]+/i },
        { host: 'Pinterest', pattern: /Pinterest\/(iOS|Android)/i },
        { host: 'Line', pattern: /Line\/[\d.]+/ },
        { host: 'WeChat', pattern: /MicroMessenger\/[\d.]+/i },
    ];

// The native app convention, `{Name}-App/{version} ({operating system} {its version}; {model})`. The name may hold
// spaces, `Phi Dev`, but not `/`.
const nativeAppPattern = /^([^/]+)-App\/(\d+(?:\.\d+){0,3})(?:\s+\(([^)]+)\))?/;

// A generic Android web view, which marks itself `wv`.
const androidWebViewPattern = /Android.*;\s*wv\)/;

/*
 * Browsers by their tokens, the first match winning, so the more specific come first: Edge and Opera carry Chrome's
 * token after their own, and Chrome carries Safari's. Safari is known by `Version/` followed later by `Safari/`, which
 * covers the phone's `Version/14.1 Mobile/15E148 Safari/604.1`.
 */
const browserPatterns: { name: string; pattern: RegExp }[] = [
    { name: 'Edge', pattern: /Edg(?:e|A|iOS)?\/(\d+(?:\.\d+)*)/ },
    { name: 'Opera', pattern: /(?:OPR|OPiOS)\/(\d+(?:\.\d+)*)/ },
    { name: 'Firefox', pattern: /(?:Firefox|FxiOS)\/(\d+(?:\.\d+)*)/ },
    { name: 'Chrome', pattern: /(?:Chrome|CriOS)\/(\d+(?:\.\d+)*)/ },
    { name: 'Safari', pattern: /Version\/(\d+(?:\.\d+)*).*Safari\// },
];

/*
 * Operating systems by their tokens. iOS comes before macOS because every iOS User-Agent says "like Mac OS X", though
 * with no version after it. iOS and macOS write their versions with underscores, which read as dots.
 */
const operatingSystemPatterns: { name: string; pattern: RegExp }[] = [
    { name: 'Windows', pattern: /Windows NT (\d+(?:\.\d+)*)/ },
    { name: 'iOS', pattern: /(?:iPhone|CPU) OS (\d+(?:_\d+)*)/ },
    { name: 'macOS', pattern: /Mac OS X (\d+(?:[._]\d+)*)/ },
    { name: 'Android', pattern: /Android (\d+(?:\.\d+)*)/ },
];

// An app that names itself in the first product token, `MyApp/1.2.3` or `Dart/3.2`, as a User-Agent's most significant
// product comes first. A browser's first token is the legacy `Mozilla/5.0`, which names no app.
const leadingProductPattern = /^([A-Za-z][\w.-]*)\/(\d+(?:\.\d+)+)/;

// The kind of device the User-Agent names. An Android phone says Mobile and an Android tablet doesn't.
function deviceCategoryOf(userAgent: string): DeviceCategoryKindType {
    if(userAgent.includes('iPhone') || userAgent.includes('iPod')) {
        return DeviceCategoryKind.Mobile;
    }
    if(userAgent.includes('iPad')) {
        return DeviceCategoryKind.Tablet;
    }
    if(userAgent.includes('Android')) {
        return userAgent.includes('Mobile') ? DeviceCategoryKind.Mobile : DeviceCategoryKind.Tablet;
    }
    if(userAgent.includes('Macintosh') || userAgent.includes('Windows NT')) {
        return DeviceCategoryKind.Desktop;
    }
    return DeviceCategoryKind.Unknown;
}

// The operating system the User-Agent names, and its version with dots.
function operatingSystemOf(userAgent: string): { name: string | null; version: string | null } {
    for(const operatingSystem of operatingSystemPatterns) {
        const [, version] = operatingSystem.pattern.exec(userAgent) ?? [];
        if(version !== undefined) {
            return { name: operatingSystem.name, version: version.replaceAll('_', '.') };
        }
    }
    return { name: null, version: null };
}

// The browser the User-Agent names, or else an app named by its leading product token.
function clientOf(userAgent: string): {
    category: ClientCategoryKindType;
    name: string | null;
    version: string | null;
} {
    for(const browser of browserPatterns) {
        const [, version] = browser.pattern.exec(userAgent) ?? [];
        if(version !== undefined) {
            return { category: ClientCategoryKind.WebBrowser, name: browser.name, version };
        }
    }
    const [, name, version] = leadingProductPattern.exec(userAgent) ?? [];
    if(name !== undefined && version !== undefined && name !== 'Mozilla') {
        return { category: ClientCategoryKind.App, name, version };
    }
    return { category: ClientCategoryKind.Unknown, name: null, version: null };
}

// The operating system and device inside a native app's parentheses, "iOS 26.2; iPhone18,1" or "Android 14; Pixel 8".
function nativeAppDetailsOf(details: string | undefined): {
    platform: WebViewPlatformType;
    operatingSystemVersion: string | null;
    deviceModel: string | null;
} {
    if(!details) return { platform: 'Other', operatingSystemVersion: null, deviceModel: null };

    const [operatingSystemPart, devicePart] = details.split(';').map(function(segment) {
        return segment.trim();
    });

    let platform: WebViewPlatformType = 'Other';
    let operatingSystemVersion: string | null = null;

    if(operatingSystemPart) {
        const [, operatingSystemName, matchedVersion] =
            /^(iOS|iPadOS|Android)\s+([\d.]+)/i.exec(operatingSystemPart) ?? [];
        if(operatingSystemName !== undefined) {
            platform = operatingSystemName.toLowerCase() === 'android' ? 'Android' : 'iOS';
            operatingSystemVersion = matchedVersion ?? null;
        }
    }

    return {
        platform,
        operatingSystemVersion,
        deviceModel: devicePart && devicePart.length > 0 ? devicePart : null,
    };
}

// An iOS WKWebView: WebKit on an iPhone, iPad or iPod with none of a real browser's tokens.
function isIosGenericWebView(userAgent: string): boolean {
    const looksIos = /\(iPhone|\(iPad|\(iPod/.test(userAgent);
    if(!looksIos) return false;

    const hasRealBrowserToken = /Safari\/|CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\//.test(userAgent);
    const hasWebKit = userAgent.includes('AppleWebKit/');
    return hasWebKit && !hasRealBrowserToken;
}

/**
 * Reads a User-Agent header, answering everything it says: the device, the operating system, the browser or app, and
 * the web view. No User-Agent at all answers unknown in every part.
 *
 * @example
 * const userAgent = parseUserAgent(request.headers.get(HttpHeaderUserAgent));
 * if(userAgent.deviceCategory === DeviceCategoryKind.Mobile) return mobileLayout;
 */
export function parseUserAgent(userAgent: string | null | undefined): UserAgentInformationInterface {
    const raw = userAgent ?? '';

    const operatingSystem = operatingSystemOf(raw);
    const client = clientOf(raw);
    const read: UserAgentInformationInterface = {
        raw,
        deviceCategory: deviceCategoryOf(raw),
        operatingSystemName: operatingSystem.name,
        operatingSystemVersion: operatingSystem.version,
        clientCategory: client.category,
        clientName: client.name,
        clientVersion: client.version,
        isWebView: false,
        host: null,
        platform: 'Other',
        nativeApp: null,
    };

    if(/iPhone|iPad|iPod/.test(raw)) {
        read.platform = 'iOS';
    }
    else if(raw.includes('Android')) {
        read.platform = 'Android';
    }

    // A native app's shell first, as the most specific signature: it names the app, its version and its system.
    const [, matchedName, version, matchedDetails] = nativeAppPattern.exec(raw) ?? [];
    if(matchedName !== undefined && version !== undefined) {
        const name = matchedName.trim();
        const details = nativeAppDetailsOf(matchedDetails);
        if(details.platform !== 'Other') {
            read.platform = details.platform;
            read.operatingSystemName = details.platform;
            read.operatingSystemVersion = details.operatingSystemVersion;
        }
        return {
            ...read,
            clientCategory: ClientCategoryKind.App,
            clientName: name,
            clientVersion: version,
            isWebView: true,
            host: 'NativeApp',
            nativeApp: {
                name,
                version,
                operatingSystemVersion: details.operatingSystemVersion,
                deviceModel: details.deviceModel,
            },
        };
    }

    for(const matcher of thirdPartyWebViewMatchers) {
        if(matcher.pattern.test(raw)) {
            return { ...read, isWebView: true, host: matcher.host };
        }
    }

    if(androidWebViewPattern.test(raw) || isIosGenericWebView(raw)) {
        return { ...read, isWebView: true, host: 'Generic' };
    }

    return read;
}
