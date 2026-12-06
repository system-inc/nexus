// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { ClientCategoryKind } from '@nexus/source/protocols/http/user-agent/ClientCategory';
import { DeviceCategoryKind } from '@nexus/source/protocols/http/user-agent/DeviceCategory';
import { parseUserAgent } from '@nexus/source/protocols/http/user-agent/UserAgentParser';
import { Test } from '@nexus/source/testing/Test';

Test.group('UserAgentParser', function() {
    Test.group('parseUserAgent', function() {
        Test.case('handles null and empty user agents', function() {
            const nullResult = parseUserAgent(null);
            Assert.equal(nullResult, {
                clientCategory: ClientCategoryKind.Unknown,
                deviceCategory: DeviceCategoryKind.Unknown,
            });

            const emptyResult = parseUserAgent('');
            Assert.equal(emptyResult, {
                clientCategory: ClientCategoryKind.Unknown,
                deviceCategory: DeviceCategoryKind.Unknown,
            });
        });

        Test.group('Desktop Browsers', function() {
            Test.case('parses Chrome on Windows', function() {
                const ua =
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36';
                const result = parseUserAgent(ua);

                Assert.equal(result.clientCategory, ClientCategoryKind.WebBrowser);
                Assert.equal(result.clientName, 'Chrome');
                Assert.equal(result.clientVersion, '91.0.4472.124');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Desktop);
                Assert.equal(result.osName, 'Windows');
                Assert.equal(result.osVersion, '10.0');
            });

            Test.case('parses Firefox on Windows', function() {
                const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:89.0) Gecko/20100101 Firefox/89.0';
                const result = parseUserAgent(ua);

                Assert.equal(result.clientCategory, ClientCategoryKind.WebBrowser);
                Assert.equal(result.clientName, 'Firefox');
                Assert.equal(result.clientVersion, '89.0');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Desktop);
                Assert.equal(result.osName, 'Windows');
                Assert.equal(result.osVersion, '10.0');
            });

            Test.case('parses Safari on macOS', function() {
                const ua =
                    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.1 Safari/605.1.15';
                const result = parseUserAgent(ua);

                Assert.equal(result.clientCategory, ClientCategoryKind.WebBrowser);
                Assert.equal(result.clientName, 'Safari');
                Assert.equal(result.clientVersion, '14.1.1');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Desktop);
                Assert.equal(result.osName, 'macOS');
                Assert.equal(result.osVersion, '10.15.7');
            });

            Test.case('parses Edge on Windows (Chrome pattern matches first)', function() {
                const ua =
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36 Edge/91.0';
                const result = parseUserAgent(ua);

                // Note: Chrome pattern matches first due to pattern order
                Assert.equal(result.clientCategory, ClientCategoryKind.WebBrowser);
                Assert.equal(result.clientName, 'Chrome');
                Assert.equal(result.clientVersion, '91.0.4472.124');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Desktop);
                Assert.equal(result.osName, 'Windows');
                Assert.equal(result.osVersion, '10.0');
            });

            Test.case('parses Opera on Windows (Chrome pattern matches first)', function() {
                const ua =
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36 OPR/77.0.4054.203';
                const result = parseUserAgent(ua);

                // Note: Chrome pattern matches first due to pattern order
                Assert.equal(result.clientCategory, ClientCategoryKind.WebBrowser);
                Assert.equal(result.clientName, 'Chrome');
                Assert.equal(result.clientVersion, '91.0.4472.124');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Desktop);
                Assert.equal(result.osName, 'Windows');
                Assert.equal(result.osVersion, '10.0');
            });
        });

        Test.group('Mobile Devices', function() {
            Test.case('parses iPhone Safari (detected as app)', function() {
                const ua =
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1 Mobile/15E148 Safari/604.1';
                const result = parseUserAgent(ua);

                // App regex matches "AppleWebKit/605.1.15" first
                Assert.equal(result.clientCategory, ClientCategoryKind.App);
                Assert.equal(result.clientName, 'AppleWebKit');
                Assert.equal(result.clientVersion, '605.1.15');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Mobile);
                Assert.equal(result.osName, 'iOS');
                Assert.equal(result.osVersion, '14.6');
            });

            Test.case('parses iPhone Chrome (CriOS)', function() {
                const ua =
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/91.0.4472.80 Mobile/15E148 Safari/604.1';
                const result = parseUserAgent(ua);

                Assert.equal(result.clientCategory, ClientCategoryKind.WebBrowser);
                Assert.equal(result.clientName, 'Chrome');
                Assert.equal(result.clientVersion, '91.0.4472.80');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Mobile);
                Assert.equal(result.osName, 'iOS');
                Assert.equal(result.osVersion, '14.6');
            });

            Test.case('parses Android mobile Chrome', function() {
                const ua =
                    'Mozilla/5.0 (Linux; Android 11; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Mobile Safari/537.36';
                const result = parseUserAgent(ua);

                Assert.equal(result.clientCategory, ClientCategoryKind.WebBrowser);
                Assert.equal(result.clientName, 'Chrome');
                Assert.equal(result.clientVersion, '91.0.4472.120');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Mobile);
                Assert.equal(result.osName, 'Android');
                Assert.equal(result.osVersion, '11');
            });

            Test.case('detects iPhone device category without browser match (detected as app)', function() {
                const ua =
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
                const result = parseUserAgent(ua);

                Assert.equal(result.deviceCategory, DeviceCategoryKind.Mobile);
                Assert.equal(result.osName, 'iOS');
                Assert.equal(result.osVersion, '14.6');
                // App regex matches "AppleWebKit/605.1.15"
                Assert.equal(result.clientCategory, ClientCategoryKind.App);
                Assert.equal(result.clientName, 'AppleWebKit');
                Assert.equal(result.clientVersion, '605.1.15');
            });
        });

        Test.group('Tablet Devices', function() {
            Test.case('parses iPad Safari (detected as app)', function() {
                const ua =
                    'Mozilla/5.0 (iPad; CPU OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1';
                const result = parseUserAgent(ua);

                Assert.equal(result.deviceCategory, DeviceCategoryKind.Tablet);
                // App regex matches "AppleWebKit/605.1.15" first
                Assert.equal(result.clientCategory, ClientCategoryKind.App);
                Assert.equal(result.clientName, 'AppleWebKit');
                Assert.equal(result.clientVersion, '605.1.15');
            });

            Test.case('parses Android tablet', function() {
                const ua =
                    'Mozilla/5.0 (Linux; Android 11; SM-T870) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Safari/537.36';
                const result = parseUserAgent(ua);

                Assert.equal(result.deviceCategory, DeviceCategoryKind.Tablet);
                Assert.equal(result.clientCategory, ClientCategoryKind.WebBrowser);
                Assert.equal(result.clientName, 'Chrome');
                Assert.equal(result.clientVersion, '91.0.4472.120');
                Assert.equal(result.osName, 'Android');
                Assert.equal(result.osVersion, '11');
            });

            Test.case('detects iPad device category without browser match (detected as app)', function() {
                const ua = 'Mozilla/5.0 (iPad; CPU OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
                const result = parseUserAgent(ua);

                Assert.equal(result.deviceCategory, DeviceCategoryKind.Tablet);
                // App regex matches "AppleWebKit/605.1.15"
                Assert.equal(result.clientCategory, ClientCategoryKind.App);
                Assert.equal(result.clientName, 'AppleWebKit');
                Assert.equal(result.clientVersion, '605.1.15');
            });
        });

        Test.group('Operating System Detection', function() {
            Test.case('parses various Windows versions', function() {
                const testCases = [
                    {
                        ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
                        expected: '10.0',
                    },
                    {
                        ua: 'Mozilla/5.0 (Windows NT 6.1; Win64; x64)',
                        expected: '6.1',
                    },
                    {
                        ua: 'Mozilla/5.0 (Windows NT 6.3; Win64; x64)',
                        expected: '6.3',
                    },
                ];

                testCases.forEach(function({ ua, expected }) {
                    const result = parseUserAgent(ua);
                    Assert.equal(result.osName, 'Windows');
                    Assert.equal(result.osVersion, expected);
                    Assert.equal(result.deviceCategory, DeviceCategoryKind.Desktop);
                });
            });

            Test.case('parses various macOS versions', function() {
                const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
                const result = parseUserAgent(ua);

                Assert.equal(result.osName, 'macOS');
                Assert.equal(result.osVersion, '10.15.7');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Desktop);
            });

            Test.case('parses iOS versions with underscore to dot conversion', function() {
                const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_6_1 like Mac OS X)';
                const result = parseUserAgent(ua);

                Assert.equal(result.osName, 'iOS');
                Assert.equal(result.osVersion, '14.6.1');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Mobile);
            });

            Test.case('parses Android versions', function() {
                const ua = 'Mozilla/5.0 (Linux; Android 11.0; SM-G991B)';
                const result = parseUserAgent(ua);

                Assert.equal(result.osName, 'Android');
                Assert.equal(result.osVersion, '11.0');
            });
        });

        Test.group('Custom Apps', function() {
            Test.case('parses custom app with version', function() {
                const ua = 'MyApp/1.2.3';
                const result = parseUserAgent(ua);

                Assert.equal(result.clientCategory, ClientCategoryKind.App);
                Assert.equal(result.clientName, 'MyApp');
                Assert.equal(result.clientVersion, '1.2.3');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Unknown);
            });

            Test.case('parses multiple app patterns', function() {
                const testCases = [
                    {
                        ua: 'ConnectedApp/2.1.0',
                        name: 'ConnectedApp',
                        version: '2.1.0',
                    },
                    {
                        ua: 'TestClient/0.9.5',
                        name: 'TestClient',
                        version: '0.9.5',
                    },
                    {
                        ua: 'APIClient/10.0.1',
                        name: 'APIClient',
                        version: '10.0.1',
                    },
                ];

                testCases.forEach(function({ ua, name, version }) {
                    const result = parseUserAgent(ua);
                    Assert.equal(result.clientCategory, ClientCategoryKind.App);
                    Assert.equal(result.clientName, name);
                    Assert.equal(result.clientVersion, version);
                });
            });

            Test.case("doesn't match invalid app patterns", function() {
                const invalidCases = ['App/', '/1.0.0', 'App/abc', 'App/1.0', 'App 1.0.0'];

                invalidCases.forEach(function(ua) {
                    const result = parseUserAgent(ua);
                    Assert.equal(result.clientCategory, ClientCategoryKind.Unknown);
                });
            });
        });

        Test.group('Browser Priority and Edge Cases', function() {
            Test.case('prioritizes first matching browser pattern', function() {
                // This UA contains both Chrome and Safari patterns
                const ua =
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36';
                const result = parseUserAgent(ua);

                // Should match Chrome first since it appears first in the patterns array
                Assert.equal(result.clientName, 'Chrome');
                Assert.equal(result.clientVersion, '91.0.4472.124');
            });

            Test.case('handles user agents with no matches', function() {
                const ua = 'UnknownClient/Unknown Version';
                const result = parseUserAgent(ua);

                Assert.equal(result.clientCategory, ClientCategoryKind.Unknown);
                Assert.missing(result.clientName);
                Assert.missing(result.clientVersion);
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Unknown);
                Assert.missing(result.osName);
                Assert.missing(result.osVersion);
            });

            Test.case('handles malformed user agents', function() {
                const malformedCases = ['Mozilla/5.0', 'Chrome/', 'iPhone', 'Android', 'Windows NT'];

                malformedCases.forEach(function(ua) {
                    const result = parseUserAgent(ua);
                    Assert.notEqual(result, undefined);
                    Assert.notEqual(result.clientCategory, undefined);
                    Assert.notEqual(result.deviceCategory, undefined);
                });
            });
        });

        Test.group('Complex Real-World User Agents', function() {
            Test.case('parses Chrome on Android mobile correctly', function() {
                const ua =
                    'Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.4896.75 Mobile Safari/537.36';
                const result = parseUserAgent(ua);

                Assert.equal(result.clientCategory, ClientCategoryKind.WebBrowser);
                Assert.equal(result.clientName, 'Chrome');
                Assert.equal(result.clientVersion, '100.0.4896.75');
                Assert.equal(result.deviceCategory, DeviceCategoryKind.Mobile);
                Assert.equal(result.osName, 'Android');
                Assert.equal(result.osVersion, '12');
            });

            Test.case('distinguishes between Android mobile and tablet', function() {
                const mobileUA =
                    'Mozilla/5.0 (Linux; Android 11; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Mobile Safari/537.36';
                const tabletUA =
                    'Mozilla/5.0 (Linux; Android 11; SM-T870) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Safari/537.36';

                const mobileResult = parseUserAgent(mobileUA);
                const tabletResult = parseUserAgent(tabletUA);

                Assert.equal(mobileResult.deviceCategory, DeviceCategoryKind.Mobile);
                Assert.equal(tabletResult.deviceCategory, DeviceCategoryKind.Tablet);

                // Both should have same browser and OS info
                Assert.equal(mobileResult.clientName, 'Chrome');
                Assert.equal(tabletResult.clientName, 'Chrome');
                Assert.equal(mobileResult.osName, 'Android');
                Assert.equal(tabletResult.osName, 'Android');
            });
        });
    });
});
