// Holds isLowercaseHex to lowercase hex of exactly the length asked, isRelativePath to paths that stay under the
// directory they are read from, and the line and whitespace checks to the characters they name.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';
import {
    breaksLine,
    containsWhitespace,
    isFileName,
    isLine,
    isLowercaseHex,
    isRelativePath,
} from '@nexus/source/validation/StringForm';

Test.group('isLowercaseHex', function() {
    Test.case('holds lowercase hex of the length asked', function() {
        Assert.equal(isLowercaseHex(`${'0123456789abcdef'.repeat(2)}01234567`, 40), true);
        Assert.equal(isLowercaseHex('', 0), true);
    });

    Test.case('refuses another length, capitals and anything but hex digits', function() {
        const commit = 'ab'.repeat(20);
        Assert.equal(isLowercaseHex(commit.slice(1), 40), false);
        Assert.equal(isLowercaseHex(`${commit}a`, 40), false);
        Assert.equal(isLowercaseHex(commit.toUpperCase(), 40), false);
        Assert.equal(isLowercaseHex(`${'ab'.repeat(19)}g0`, 40), false);
        Assert.equal(isLowercaseHex(`${'ab'.repeat(19)} 0`, 40), false);
    });
});

Test.group('isRelativePath', function() {
    Test.case('holds a path under its directory', function() {
        for(const path of ['a.txt', 'source/a.ts', 'refs/heads/main', '.git/HEAD', 'a..b/c']) {
            Assert.equal(isRelativePath(path), true, path);
        }
    });

    Test.case('refuses a path that is absolute, climbs out, or has an empty or dot segment', function() {
        for(const path of [
            '',
            '/etc/passwd',
            'C:/Windows',
            'c:relative',
            'source\\a.ts',
            '../outside',
            'refs/../outside',
            './a.txt',
            'a//b',
            'a/',
            '.',
            '..',
        ]) {
            Assert.equal(isRelativePath(path), false, encodeJson(path));
        }
    });
});

Test.group('isFileName', function() {
    Test.case('holds a name of one file and refuses a path or a dot name', function() {
        for(const name of ['report.json', '.gitignore', 'a..b']) {
            Assert.equal(isFileName(name), true, name);
        }
        for(const name of ['a/b', 'a\\b', '.', '..']) {
            Assert.equal(isFileName(name), false, encodeJson(name));
        }
    });
});

Test.group('breaksLine and isLine', function() {
    Test.case('a character of Cc, Cf, Zl or Zp breaks a line', function() {
        for(const character of ['\n', '\r', '\t', '\u0000', '\u200B', '\u202E', '\u2028', '\u2029']) {
            Assert.equal(breaksLine(character), true, encodeJson(character));
        }
        for(const character of [' ', 'a', '\u00A0', '😀']) {
            Assert.equal(breaksLine(character), false, encodeJson(character));
        }
    });

    Test.case('a line holds no character that breaks one', function() {
        Assert.equal(isLine('one line, with spaces'), true);
        Assert.equal(isLine(''), true);
        Assert.equal(isLine('two\nlines'), false);
        Assert.equal(isLine('hidden\u202Eoverride'), false);
    });
});

Test.group('containsWhitespace', function() {
    Test.case('returns true for strings containing whitespace', function() {
        Assert.equal(containsWhitespace('hello world'), true);
        Assert.equal(containsWhitespace('a b'), true);
        Assert.equal(containsWhitespace(' leading'), true);
        Assert.equal(containsWhitespace('trailing '), true);
        Assert.equal(containsWhitespace('middle space'), true);
    });

    Test.case('returns true for strings with tabs and newlines', function() {
        Assert.equal(containsWhitespace('hello\tworld'), true);
        Assert.equal(containsWhitespace('hello\nworld'), true);
        Assert.equal(containsWhitespace('hello\r\nworld'), true);
    });

    Test.case('returns false for strings without whitespace', function() {
        Assert.equal(containsWhitespace('hello'), false);
        Assert.equal(containsWhitespace('helloworld'), false);
        Assert.equal(containsWhitespace('123456'), false);
        Assert.equal(containsWhitespace(''), false);
    });
});
