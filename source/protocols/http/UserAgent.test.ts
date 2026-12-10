// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    ClientCategoryKind,
    DeviceCategoryKind,
    parseUserAgent,
    UnknownUserAgent,
    type WebViewHostType,
} from '@nexus/source/protocols/http/UserAgent';
import { Test } from '@nexus/source/testing/Test';

const chromeOnWindows =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36';
const safariOnIphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1 Mobile/15E148 Safari/604.1';
const androidPhoneChrome =
    'Mozilla/5.0 (Linux; Android 11; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Mobile Safari/537.36';
const androidTabletChrome =
    'Mozilla/5.0 (Linux; Android 11; SM-T870) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Safari/537.36';

// Another app's in-app browser, by the signature it adds to a browser's User-Agent.
const thirdPartyWebViewRows: { name: string; userAgent: string; host: WebViewHostType }[] = [
    {
        name: 'Messenger before Facebook',
        userAgent: `${safariOnIphone} [FBAN/MessengerForiOS;FBAV/300.0]`,
        host: 'Messenger',
    },
    { name: 'Facebook', userAgent: `${safariOnIphone} [FBAN/FBIOS;FBAV/300.0]`, host: 'Facebook' },
    {
        name: 'Threads before Instagram',
        userAgent: `${safariOnIphone} Barcelona/289.0 Instagram 289.0`,
        host: 'Threads',
    },
    { name: 'Instagram', userAgent: `${androidPhoneChrome} Instagram 302.0.0.23`, host: 'Instagram' },
    {
        name: "WeChat, whose MicroMessenger isn't Messenger",
        userAgent: `${safariOnIphone} MicroMessenger/8.0.40`,
        host: 'WeChat',
    },
];

Test.group('parseUserAgent', function() {
    Test.case(
        'answers unknown in every part for no User-Agent, an empty one, or the one a server records for none',
        function() {
            for(const userAgent of [null, undefined, '', UnknownUserAgent]) {
                Assert.has(parseUserAgent(userAgent), {
                    deviceCategory: DeviceCategoryKind.Unknown,
                    operatingSystemName: null,
                    operatingSystemVersion: null,
                    clientCategory: ClientCategoryKind.Unknown,
                    clientName: null,
                    clientVersion: null,
                    isWebView: false,
                    host: null,
                    platform: 'Other',
                    nativeApp: null,
                });
            }
            Assert.equal(parseUserAgent(null).raw, '');
        },
    );

    Test.group('desktop browsers', function() {
        Test.table(
            'reads the browser, its version and the operating system',
            [
                {
                    name: 'Chrome on Windows',
                    userAgent: chromeOnWindows,
                    clientName: 'Chrome',
                    clientVersion: '91.0.4472.124',
                    operatingSystemName: 'Windows',
                    operatingSystemVersion: '10.0',
                },
                {
                    name: 'Firefox on Windows',
                    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:89.0) Gecko/20100101 Firefox/89.0',
                    clientName: 'Firefox',
                    clientVersion: '89.0',
                    operatingSystemName: 'Windows',
                    operatingSystemVersion: '10.0',
                },
                {
                    name: 'Safari on macOS',
                    userAgent:
                        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.1 Safari/605.1.15',
                    clientName: 'Safari',
                    clientVersion: '14.1.1',
                    operatingSystemName: 'macOS',
                    operatingSystemVersion: '10.15.7',
                },
                // Edge and Opera carry Chrome's token after their own, so their own is read first.
                {
                    name: 'Edge on Windows',
                    userAgent: `${chromeOnWindows} Edg/91.0.864.59`,
                    clientName: 'Edge',
                    clientVersion: '91.0.864.59',
                    operatingSystemName: 'Windows',
                    operatingSystemVersion: '10.0',
                },
                {
                    name: 'Opera on Windows',
                    userAgent: `${chromeOnWindows} OPR/77.0.4054.203`,
                    clientName: 'Opera',
                    clientVersion: '77.0.4054.203',
                    operatingSystemName: 'Windows',
                    operatingSystemVersion: '10.0',
                },
            ],
            function(testContext, row) {
                Assert.has(parseUserAgent(row.userAgent), {
                    deviceCategory: DeviceCategoryKind.Desktop,
                    clientCategory: ClientCategoryKind.WebBrowser,
                    clientName: row.clientName,
                    clientVersion: row.clientVersion,
                    operatingSystemName: row.operatingSystemName,
                    operatingSystemVersion: row.operatingSystemVersion,
                    isWebView: false,
                    platform: 'Other',
                });
            },
        );
    });

    Test.group('phones and tablets', function() {
        Test.case(
            "reads Safari on an iPhone as Safari, though its version has two parts and WebKit's token comes first",
            function() {
                Assert.has(parseUserAgent(safariOnIphone), {
                    deviceCategory: DeviceCategoryKind.Mobile,
                    clientCategory: ClientCategoryKind.WebBrowser,
                    clientName: 'Safari',
                    clientVersion: '14.1',
                    operatingSystemName: 'iOS',
                    operatingSystemVersion: '14.6',
                    isWebView: false,
                    platform: 'iOS',
                });
            },
        );

        Test.case('reads Chrome on an iPhone by its CriOS token', function() {
            const userAgent =
                'Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/91.0.4472.80 Mobile/15E148 Safari/604.1';
            Assert.has(parseUserAgent(userAgent), {
                deviceCategory: DeviceCategoryKind.Mobile,
                clientName: 'Chrome',
                clientVersion: '91.0.4472.80',
                operatingSystemName: 'iOS',
            });
        });

        Test.case('reads an iPad as a tablet running iOS, from its "CPU OS" token', function() {
            const userAgent =
                'Mozilla/5.0 (iPad; CPU OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1';
            Assert.has(parseUserAgent(userAgent), {
                deviceCategory: DeviceCategoryKind.Tablet,
                clientCategory: ClientCategoryKind.WebBrowser,
                clientName: 'Safari',
                clientVersion: '14.0',
                operatingSystemName: 'iOS',
                operatingSystemVersion: '14.6',
                platform: 'iOS',
            });
        });

        Test.case('tells an Android phone from an Android tablet by the Mobile token', function() {
            Assert.has(parseUserAgent(androidPhoneChrome), {
                deviceCategory: DeviceCategoryKind.Mobile,
                clientName: 'Chrome',
                clientVersion: '91.0.4472.120',
                operatingSystemName: 'Android',
                operatingSystemVersion: '11',
                platform: 'Android',
            });
            Assert.has(parseUserAgent(androidTabletChrome), {
                deviceCategory: DeviceCategoryKind.Tablet,
                clientName: 'Chrome',
                operatingSystemName: 'Android',
            });
        });

        Test.case('reads an iOS version with three parts', function() {
            Assert.has(parseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 14_6_1 like Mac OS X)'), {
                operatingSystemName: 'iOS',
                operatingSystemVersion: '14.6.1',
            });
        });
    });

    Test.group('apps', function() {
        Test.table(
            'reads an app from the product token a User-Agent leads with',
            [
                { name: 'three parts', userAgent: 'MyApp/1.2.3', clientName: 'MyApp', clientVersion: '1.2.3' },
                { name: 'two parts', userAgent: 'Dart/3.2 (dart:io)', clientName: 'Dart', clientVersion: '3.2' },
                { name: 'a tool', userAgent: 'curl/8.4.0', clientName: 'curl', clientVersion: '8.4.0' },
            ],
            function(testContext, row) {
                Assert.has(parseUserAgent(row.userAgent), {
                    clientCategory: ClientCategoryKind.App,
                    clientName: row.clientName,
                    clientVersion: row.clientVersion,
                    deviceCategory: DeviceCategoryKind.Unknown,
                });
            },
        );

        Test.case(
            'names no app from a token with no version, a version with no name, or one later in the text',
            function() {
                for(const userAgent of ['App/', '/1.0.0', 'App/abc', 'App 1.0.0', 'UnknownClient/Unknown Version']) {
                    Assert.has(parseUserAgent(userAgent), {
                        clientCategory: ClientCategoryKind.Unknown,
                        clientName: null,
                        clientVersion: null,
                    });
                }
            },
        );

        Test.case("reads a browser's legacy Mozilla token as no app", function() {
            Assert.has(parseUserAgent('Mozilla/5.0'), { clientCategory: ClientCategoryKind.Unknown, clientName: null });
        });
    });

    Test.group('web views', function() {
        Test.case("reads a native app's shell: the app, its version, its system and its device", function() {
            Assert.equal(parseUserAgent('Phi Dev-App/2.0.1 (iOS 26.2; iPhone18,1)'), {
                raw: 'Phi Dev-App/2.0.1 (iOS 26.2; iPhone18,1)',
                deviceCategory: DeviceCategoryKind.Mobile,
                operatingSystemName: 'iOS',
                operatingSystemVersion: '26.2',
                clientCategory: ClientCategoryKind.App,
                clientName: 'Phi Dev',
                clientVersion: '2.0.1',
                isWebView: true,
                host: 'NativeApp',
                platform: 'iOS',
                nativeApp: {
                    name: 'Phi Dev',
                    version: '2.0.1',
                    operatingSystemVersion: '26.2',
                    deviceModel: 'iPhone18,1',
                },
            });
        });

        Test.case("reads an Android native app's shell, with no device in its parentheses", function() {
            Assert.has(parseUserAgent('Connected-App/1.4 (Android 14)'), {
                host: 'NativeApp',
                platform: 'Android',
                operatingSystemName: 'Android',
                operatingSystemVersion: '14',
                nativeApp: { name: 'Connected', version: '1.4', operatingSystemVersion: '14', deviceModel: null },
            });
        });

        Test.table(
            "reads another app's in-app browser by its signature",
            thirdPartyWebViewRows,
            function(testContext, row) {
                Assert.has(parseUserAgent(row.userAgent), { isWebView: true, host: row.host, nativeApp: null });
            },
        );

        Test.case(
            'reads a web view no app claims, on Android by its wv mark and on iOS by WebKit with no browser',
            function() {
                const androidWebView =
                    'Mozilla/5.0 (Linux; Android 11; SM-G991B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/91.0.4472.120 Mobile Safari/537.36';
                Assert.has(parseUserAgent(androidWebView), { isWebView: true, host: 'Generic', platform: 'Android' });

                const iosWebView =
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
                Assert.has(parseUserAgent(iosWebView), {
                    isWebView: true,
                    host: 'Generic',
                    platform: 'iOS',
                    deviceCategory: DeviceCategoryKind.Mobile,
                    clientCategory: ClientCategoryKind.Unknown,
                });
            },
        );

        Test.case('reads a regular browser as no web view', function() {
            Assert.has(parseUserAgent(safariOnIphone), { isWebView: false, host: null, nativeApp: null });
            Assert.has(parseUserAgent(chromeOnWindows), { isWebView: false, host: null, platform: 'Other' });
        });
    });
});
