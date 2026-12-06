// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { fileIsImage } from '@nexus/source/media/images/ImageFile';
import { Test } from '@nexus/source/testing/Test';

Test.group('File Utilities', function() {
    Test.group('fileIsImage', function() {
        Test.case('returns true for common image extensions', function() {
            Assert.equal(fileIsImage('jpg'), true);
            Assert.equal(fileIsImage('jpeg'), true);
            Assert.equal(fileIsImage('png'), true);
            Assert.equal(fileIsImage('gif'), true);
            Assert.equal(fileIsImage('bmp'), true);
            Assert.equal(fileIsImage('svg'), true);
            Assert.equal(fileIsImage('tiff'), true);
            Assert.equal(fileIsImage('webp'), true);
        });

        Test.case('returns true for uppercase extensions', function() {
            Assert.equal(fileIsImage('JPG'), true);
            Assert.equal(fileIsImage('JPEG'), true);
            Assert.equal(fileIsImage('PNG'), true);
            Assert.equal(fileIsImage('GIF'), true);
            Assert.equal(fileIsImage('BMP'), true);
            Assert.equal(fileIsImage('SVG'), true);
            Assert.equal(fileIsImage('TIFF'), true);
            Assert.equal(fileIsImage('WEBP'), true);
        });

        Test.case('returns true for mixed case extensions', function() {
            Assert.equal(fileIsImage('Jpg'), true);
            Assert.equal(fileIsImage('JpEg'), true);
            Assert.equal(fileIsImage('PnG'), true);
            Assert.equal(fileIsImage('GiF'), true);
            Assert.equal(fileIsImage('BmP'), true);
            Assert.equal(fileIsImage('SvG'), true);
            Assert.equal(fileIsImage('TiFf'), true);
            Assert.equal(fileIsImage('WebP'), true);
        });

        Test.case('returns true for extensions with leading/trailing whitespace', function() {
            Assert.equal(fileIsImage(' jpg '), true);
            Assert.equal(fileIsImage(' jpeg '), true);
            Assert.equal(fileIsImage('\tpng\t'), true);
            Assert.equal(fileIsImage('\ngif\n'), true);
            Assert.equal(fileIsImage('  bmp  '), true);
            Assert.equal(fileIsImage('   svg   '), true);
        });

        Test.case('returns false for non-image extensions', function() {
            Assert.equal(fileIsImage('txt'), false);
            Assert.equal(fileIsImage('doc'), false);
            Assert.equal(fileIsImage('docx'), false);
            Assert.equal(fileIsImage('pdf'), false);
            Assert.equal(fileIsImage('mp4'), false);
            Assert.equal(fileIsImage('mp3'), false);
            Assert.equal(fileIsImage('avi'), false);
            Assert.equal(fileIsImage('mov'), false);
            Assert.equal(fileIsImage('zip'), false);
            Assert.equal(fileIsImage('exe'), false);
        });

        Test.case('returns false for programming file extensions', function() {
            Assert.equal(fileIsImage('js'), false);
            Assert.equal(fileIsImage('ts'), false);
            Assert.equal(fileIsImage('html'), false);
            Assert.equal(fileIsImage('css'), false);
            Assert.equal(fileIsImage('json'), false);
            Assert.equal(fileIsImage('xml'), false);
            Assert.equal(fileIsImage('py'), false);
            Assert.equal(fileIsImage('java'), false);
            Assert.equal(fileIsImage('cpp'), false);
        });

        Test.case('returns false for undefined extension', function() {
            Assert.equal(fileIsImage(undefined), false);
        });

        Test.case('returns false for empty string extension', function() {
            Assert.equal(fileIsImage(''), false);
        });

        Test.case('returns false for whitespace-only extension', function() {
            Assert.equal(fileIsImage(' '), false);
            Assert.equal(fileIsImage('   '), false);
            Assert.equal(fileIsImage('\t'), false);
            Assert.equal(fileIsImage('\n'), false);
            Assert.equal(fileIsImage('\r'), false);
        });

        Test.case('returns false for extensions with dots', function() {
            Assert.equal(fileIsImage('.jpg'), false);
            Assert.equal(fileIsImage('jpg.'), false);
            Assert.equal(fileIsImage('.png.'), false);
        });

        Test.case('returns false for partial matches', function() {
            Assert.equal(fileIsImage('jp'), false);
            Assert.equal(fileIsImage('pn'), false);
            Assert.equal(fileIsImage('gi'), false);
            Assert.equal(fileIsImage('jpgg'), false);
            Assert.equal(fileIsImage('pngg'), false);
            Assert.equal(fileIsImage('giff'), false);
        });

        Test.case('returns false for extensions that contain image extensions', function() {
            Assert.equal(fileIsImage('jpgx'), false);
            Assert.equal(fileIsImage('xjpg'), false);
            Assert.equal(fileIsImage('pngfile'), false);
            Assert.equal(fileIsImage('mypng'), false);
            Assert.equal(fileIsImage('gif123'), false);
            Assert.equal(fileIsImage('123gif'), false);
        });

        Test.case('returns false for numeric extensions', function() {
            Assert.equal(fileIsImage('123'), false);
            Assert.equal(fileIsImage('456'), false);
            Assert.equal(fileIsImage('000'), false);
        });

        Test.case('returns false for special character extensions', function() {
            Assert.equal(fileIsImage('!@#'), false);
            Assert.equal(fileIsImage('$%^'), false);
            Assert.equal(fileIsImage('&*()'), false);
            Assert.equal(fileIsImage('+-='), false);
        });

        Test.case('handles edge case extensions', function() {
            Assert.equal(fileIsImage('ico'), false);
            Assert.equal(fileIsImage('psd'), false);
            Assert.equal(fileIsImage('raw'), false);
            Assert.equal(fileIsImage('cr2'), false);
            Assert.equal(fileIsImage('nef'), false);
        });

        Test.case('is case insensitive for all supported extensions', function() {
            const supportedExtensions = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'tiff', 'webp'];

            supportedExtensions.forEach(function(extension) {
                Assert.equal(fileIsImage(extension.toLowerCase()), true);
                Assert.equal(fileIsImage(extension.toUpperCase()), true);
            });
        });
    });
});
