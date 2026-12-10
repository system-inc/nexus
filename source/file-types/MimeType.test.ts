// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { inferMimeTypeFromFilename, isImageFile } from '@nexus/source/file-types/MimeType';
import { Test } from '@nexus/source/testing/Test';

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
});
