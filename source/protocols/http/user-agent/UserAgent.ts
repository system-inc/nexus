// Pure utilities for parsing User-Agent strings.
// Detects whether the UA belongs to a webview (a native app hosting our web, or a third-party
// in-app browser like Instagram) and classifies the host application and platform.

// Host identifies which app is rendering the page.
// 'NativeApp' means a native shell (ours or another project's) matching the `{Name}-App/{ver}` UA convention.
// 'Generic' means a webview we couldn't attribute. Null means a regular browser.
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

export type WebViewPlatformType = 'iOS' | 'Android' | 'Other';

// Structured info about a native-app host when host === 'NativeApp'.
// Example UA: `Phi-App/2.0.1 (iOS 26.2; iPhone18,1)` or `Phi Dev-App/2.0.1 (iOS 26.2; iPhone18,1)`.
// Null on non-native-app hosts.
export interface NativeAppInformationInterface {
    // App name as it appeared in the UA (e.g. `Phi`, `Phi Dev`, `Phi Insiders`, `Connected`).
    name: string;
    // Version string from the UA (e.g. `2.0.1`).
    version: string;
    // OS version reported inside the parentheses (e.g. `26.2`). Null if not present/parseable.
    operatingSystemVersion: string | null;
    // Device model / release identifier (e.g. `iPhone18,1`). Null if not present.
    deviceModel: string | null;
}

export interface UserAgentInformationInterface {
    // Raw UA string the information was parsed from. Empty string when no UA was provided.
    raw: string;
    // True when the UA looks like any webview (native app shell or a third-party in-app browser).
    isWebView: boolean;
    // Attributed host. See WebViewHost.
    host: WebViewHostType;
    // Mobile platform. 'Other' for desktop or unknown.
    platform: WebViewPlatformType;
    // Populated only when host === 'NativeApp'. Projects can inspect `nativeApp.name` to check
    // whether the UA matches their own app (and which variant: prod / Dev / Insiders / etc).
    nativeApp: NativeAppInformationInterface | null;
}

// Ordered list of third-party webview signatures. First match wins.
// Order matters: Messenger must be tested before Facebook (Messenger UAs contain FBAN too),
// and Threads before Instagram (Barcelona appears alongside Instagram tokens).
const thirdPartyWebViewMatchers: { host: Exclude<WebViewHostType, 'NativeApp' | 'Generic' | null>; pattern: RegExp }[] =
    [
        { host: 'Messenger', pattern: /FBAN\/(MessengerForiOS|FB4A.*Messenger)|Messenger\/[\d.]+/ },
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

// Matches our native-app UA convention: `{Name}-App/{version} ({os} {osVersion}; {model})`.
// The name may contain spaces (e.g. `Phi Dev`, `Phi Insiders`) but not `/`.
const nativeAppPattern = /^([^/]+)-App\/(\d+(?:\.\d+){0,3})(?:\s+\(([^)]+)\))?/;

// Pulls OS + device out of the parenthetical "iOS 26.2; iPhone18,1" or "Android 14; Pixel 8".
function parseNativeAppDetails(details: string | undefined): {
    platform: WebViewPlatformType;
    operatingSystemVersion: string | null;
    deviceModel: string | null;
} {
    if(!details) return { platform: 'Other', operatingSystemVersion: null, deviceModel: null };

    const [osPart, devicePart] = details.split(';').map(function(segment) {
        return segment.trim();
    });

    let platform: WebViewPlatformType = 'Other';
    let operatingSystemVersion: string | null = null;

    if(osPart) {
        const [, operatingSystemName, matchedVersion] = (/^(iOS|iPadOS|Android)\s+([\d.]+)/i.exec(osPart)) ?? [];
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

// Detects a generic Android WebView.
const androidWebViewPattern = /Android.*;\s*wv\)/;

// Detects iOS WKWebView: AppleWebKit + Mobile, with no real-browser tokens.
function isIosGenericWebView(userAgent: string): boolean {
    const looksIos = /\(iPhone|\(iPad|\(iPod/.test(userAgent);
    if(!looksIos) return false;

    const hasRealBrowserToken = /Safari\/|CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\//.test(userAgent);
    const hasWebKit = userAgent.includes('AppleWebKit/');
    return hasWebKit && !hasRealBrowserToken;
}

// Parses a User-Agent string into structured webview information.
// Safe to call server-side (no browser APIs). Returns a sensible default for empty input.
/*
 * Renamed from `parseUserAgent` when the browser-and-device classifier moved onto this shelf.
 * Both answered to that name and neither is the obvious owner of it: this one asks whether a
 * page is rendering inside a webview and whose, while `UserAgentParser` asks which browser and
 * what kind of device. A reader importing `parseUserAgent` from `network/` would have had no
 * way to tell which they got.
 */
export function parseWebViewUserAgent(userAgent: string | null | undefined): UserAgentInformationInterface {
    const raw = userAgent ?? '';

    if(raw.length === 0) {
        return {
            raw,
            isWebView: false,
            host: null,
            platform: 'Other',
            nativeApp: null,
        };
    }

    // Fallback platform detection (may be overridden by native-app parse below).
    let platform: WebViewPlatformType = 'Other';
    if(/iPhone|iPad|iPod/.test(raw)) {
        platform = 'iOS';
    }
    else if(raw.includes('Android')) {
        platform = 'Android';
    }

    // Native-app shell first. Highest priority since it's strictly more specific than third-party patterns.
    // A failed match gives an empty array, so the captures read as undefined and fall through
    const [, matchedName, version, matchedDetails] = (nativeAppPattern.exec(raw)) ?? [];
    if(matchedName !== undefined && version !== undefined) {
        const name = matchedName.trim();
        const details = parseNativeAppDetails(matchedDetails);
        return {
            raw,
            isWebView: true,
            host: 'NativeApp',
            platform: details.platform !== 'Other' ? details.platform : platform,
            nativeApp: {
                name,
                version,
                operatingSystemVersion: details.operatingSystemVersion,
                deviceModel: details.deviceModel,
            },
        };
    }

    // Third-party in-app browsers.
    for(const matcher of thirdPartyWebViewMatchers) {
        if(matcher.pattern.test(raw)) {
            return {
                raw,
                isWebView: true,
                host: matcher.host,
                platform,
                nativeApp: null,
            };
        }
    }

    // Generic webview fallback.
    if(androidWebViewPattern.test(raw) || isIosGenericWebView(raw)) {
        return {
            raw,
            isWebView: true,
            host: 'Generic',
            platform,
            nativeApp: null,
        };
    }

    // Regular browser.
    return {
        raw,
        isWebView: false,
        host: null,
        platform,
        nativeApp: null,
    };
}
