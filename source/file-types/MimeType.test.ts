// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { builtinImportsReachedFrom, builtinImportText } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import {
    extensionForMimeType,
    inferMimeTypeFromFilename,
    isImageFile,
    mimeTypeMatchesPattern,
} from '@nexus/source/file-types/MimeType';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

Test.group('MimeType', function() {
    Test.group('inferMimeTypeFromFilename', function() {
        Test.table(
            'names the type of',
            [
                { name: 'photo.png', given: 'photo.png', expected: 'image/png' },
                { name: '/path/to/Photo.PNG', given: '/path/to/Photo.PNG', expected: 'image/png' },
                {
                    name: 'https://example.com/a/b/file.webp',
                    given: 'https://example.com/a/b/file.webp',
                    expected: 'image/webp',
                },
                {
                    name: 'https://example.com/image.png?v=2#top',
                    given: 'https://example.com/image.png?v=2#top',
                    expected: 'image/png',
                },
                { name: 'C:\\files\\report.pdf', given: 'C:\\files\\report.pdf', expected: 'application/pdf' },
                { name: 'v1.2.3/notes.md', given: 'v1.2.3/notes.md', expected: 'text/markdown' },
                { name: 'png', given: 'png', expected: 'image/png' },
                { name: '.PNG', given: '.PNG', expected: 'image/png' },
                { name: 'jpg within spaces', given: ' jpg ', expected: 'image/jpeg' },
                { name: 'module.ts', given: 'module.ts', expected: 'text/typescript' },
            ],
            function(testContext, row) {
                Assert.equal(inferMimeTypeFromFilename(row.given), row.expected);
            },
        );

        Test.table(
            'names no type for',
            [
                { name: 'an empty text', given: '' },
                { name: 'weirdfile.unknown', given: 'weirdfile.unknown' },
                { name: 'jpg.', given: 'jpg.' },
                { name: '/files/png', given: '/files/png' },
                { name: 'v1.2/file', given: 'v1.2/file' },
                { name: 'file.constructor', given: 'file.constructor' },
                { name: 'toString', given: 'toString' },
                { name: '__proto__', given: '__proto__' },
            ],
            function(testContext, row) {
                Assert.equal(inferMimeTypeFromFilename(row.given), null);
            },
        );
    });

    Test.group('isImageFile', function() {
        Test.table(
            'is an image the house draws',
            [
                { name: 'jpg', given: 'jpg' },
                { name: 'JPEG', given: 'JPEG' },
                { name: 'PnG', given: 'PnG' },
                { name: 'gif within spaces', given: ' gif ' },
                { name: 'webp', given: 'webp' },
                { name: 'photo.jpg', given: 'photo.jpg' },
                { name: 'support/ticket/attachment.PNG', given: 'support/ticket/attachment.PNG' },
                {
                    name: 'https://files.example.com/a/picture.webp?signature=abc',
                    given: 'https://files.example.com/a/picture.webp?signature=abc',
                },
            ],
            function(testContext, row) {
                Assert.true(isImageFile(row.given));
            },
        );

        /*
         * Image formats the house shows as a file to open rather than drawing (SVG can carry script, and browsers don't
         * all draw HEIC or TIFF), and names that are no image at all.
         */
        Test.table(
            'is no image the house draws',
            [
                { name: 'svg', given: 'svg' },
                { name: 'drawing.svg', given: 'drawing.svg' },
                { name: 'bmp', given: 'bmp' },
                { name: 'tiff', given: 'tiff' },
                { name: 'heic', given: 'heic' },
                { name: 'ico', given: 'ico' },
                { name: 'txt', given: 'txt' },
                { name: 'pdf', given: 'pdf' },
                { name: 'mp4', given: 'mp4' },
                { name: 'an empty text', given: '' },
                { name: 'only spaces', given: '   ' },
                { name: 'jpgx', given: 'jpgx' },
                { name: 'xjpg', given: 'xjpg' },
                { name: 'jp', given: 'jp' },
                { name: 'jpg.', given: 'jpg.' },
                { name: '/uploads/png', given: '/uploads/png' },
                { name: 'https://example.com/a/b/file', given: 'https://example.com/a/b/file' },
            ],
            function(testContext, row) {
                Assert.false(isImageFile(row.given));
            },
        );
    });

    Test.group('extensionForMimeType', function() {
        // Where several extensions share a type, the first the table lists is the one a file is saved under.
        Test.table(
            'names the extension of',
            [
                { name: 'image/jpeg, which jpg and jpeg share', given: 'image/jpeg', expected: 'jpg' },
                { name: 'image/tiff, which tif and tiff share', given: 'image/tiff', expected: 'tif' },
                { name: 'text/html, which html and htm share', given: 'text/html', expected: 'html' },
                { name: 'text/markdown, which md and markdown share', given: 'text/markdown', expected: 'md' },
                { name: 'video/mp4, which mp4 and m4v share', given: 'video/mp4', expected: 'mp4' },
                { name: 'audio/ogg, which ogg and oga share', given: 'audio/ogg', expected: 'ogg' },
                { name: 'text/typescript, which ts and tsx share', given: 'text/typescript', expected: 'ts' },
                { name: 'text/javascript, which four extensions share', given: 'text/javascript', expected: 'js' },
                { name: 'application/yaml, which yaml and yml share', given: 'application/yaml', expected: 'yaml' },
                { name: 'application/gzip, which gz and tgz share', given: 'application/gzip', expected: 'gz' },
                { name: 'image/png', given: 'image/png', expected: 'png' },
                {
                    name: 'a Word document',
                    given: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                    expected: 'docx',
                },
                { name: 'application/x-7z-compressed', given: 'application/x-7z-compressed', expected: '7z' },
                { name: 'a type in capitals', given: 'IMAGE/JPEG', expected: 'jpg' },
                { name: 'a type with a charset', given: 'text/plain; charset=utf-8', expected: 'txt' },
                { name: 'a type within spaces and parameters', given: ' Text/HTML ;charset=UTF-8', expected: 'html' },
            ],
            function(testContext, row) {
                Assert.equal(extensionForMimeType(row.given), row.expected);
            },
        );

        Test.table(
            'names no extension for',
            [
                { name: 'a generic binary type', given: 'application/octet-stream' },
                { name: 'a type the table does not hold', given: 'application/x-custom' },
                { name: 'a type with no subtype', given: 'image' },
                { name: 'an empty text', given: '' },
                { name: 'only parameters', given: '; charset=utf-8' },
                { name: 'a wildcard', given: 'image/*' },
                { name: 'an extension rather than a type', given: 'jpg' },
                { name: 'a name an object inherits', given: 'constructor' },
            ],
            function(testContext, row) {
                Assert.equal(extensionForMimeType(row.given), null);
            },
        );

        Test.case('the extension a shared type is saved under infers that type back', function() {
            const extensions = ['jpeg', 'tiff', 'htm', 'markdown', 'm4v', 'oga', 'tsx', 'cjs', 'yml', 'tgz', 'heic'];
            for(const extension of extensions) {
                const mimeType = inferMimeTypeFromFilename(extension);
                Assert.true(mimeType !== null, `${extension} names a type`);
                Assert.equal(inferMimeTypeFromFilename(extensionForMimeType(mimeType) ?? ''), mimeType);
            }
        });
    });

    Test.group('mimeTypeMatchesPattern', function() {
        Test.table(
            'matches',
            [
                { name: 'an exact type', mimeType: 'image/png', pattern: 'image/png' },
                { name: 'a subtype of a type wildcard', mimeType: 'image/png', pattern: 'image/*' },
                { name: 'a structured subtype of a type wildcard', mimeType: 'image/svg+xml', pattern: 'image/*' },
                { name: 'any type against the catch-all', mimeType: 'video/mp4', pattern: '*/*' },
                { name: 'a type in other case', mimeType: 'Image/PNG', pattern: 'image/png' },
                { name: 'a pattern in other case', mimeType: 'image/png', pattern: 'IMAGE/*' },
                { name: 'a type with a charset', mimeType: 'text/plain; charset=utf-8', pattern: 'text/plain' },
                {
                    name: 'a type with a charset against a wildcard',
                    mimeType: 'text/csv;charset=utf-8',
                    pattern: 'text/*',
                },
                { name: 'a type within spaces', mimeType: ' image/png ', pattern: 'image/png' },
            ],
            function(testContext, row) {
                Assert.true(mimeTypeMatchesPattern(row.mimeType, row.pattern));
            },
        );

        Test.table(
            'does not match',
            [
                { name: 'another subtype', mimeType: 'image/jpeg', pattern: 'image/png' },
                { name: 'another type under a wildcard', mimeType: 'video/mp4', pattern: 'image/*' },
                { name: 'a type whose name begins the same', mimeType: 'imagery/png', pattern: 'image/*' },
                { name: 'a subtype wildcard with a type', mimeType: 'image/png', pattern: '*/png' },
                { name: 'a type with no subtype', mimeType: 'image', pattern: 'image/*' },
                { name: 'a type with no subtype against the catch-all', mimeType: 'image', pattern: '*/*' },
                { name: 'a type with an empty subtype', mimeType: 'image/', pattern: 'image/*' },
                { name: 'an empty type against the catch-all', mimeType: '', pattern: '*/*' },
                { name: 'a type with two slashes', mimeType: 'image/png/extra', pattern: 'image/*' },
                { name: 'a wildcard given as the type', mimeType: 'image/*', pattern: 'image/*' },
                { name: 'a pattern with no subtype', mimeType: 'image/png', pattern: 'image' },
                { name: 'a lone star pattern', mimeType: 'image/png', pattern: '*' },
                { name: 'an empty pattern', mimeType: 'image/png', pattern: '' },
            ],
            function(testContext, row) {
                Assert.false(mimeTypeMatchesPattern(row.mimeType, row.pattern));
            },
        );
    });

    Test.case('loads no module built into Node, so a Worker lacking Node compatibility loads it', function() {
        Assert.empty(
            builtinImportsReachedFrom(nexusRoot, 'source/file-types/MimeType.ts').map(builtinImportText),
            'MimeType.ts names types for Workers too, so nothing it loads may load a module built into Node',
        );
    });
});
