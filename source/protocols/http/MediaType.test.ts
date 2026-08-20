// Dependencies - Nexus
import { isMediaTypeJson, isMediaTypeText } from '@nexus/source/protocols/http/MediaType';

describe('isMediaTypeJson', function() {
    it('matches a bare application/json', function() {
        expect(isMediaTypeJson('application/json')).toBe(true);
    });

    it('matches application/json with parameters', function() {
        // A real Content-Type header often includes a charset
        expect(isMediaTypeJson('application/json; charset=utf-8')).toBe(true);
        expect(isMediaTypeJson('application/json;charset=UTF-8')).toBe(true);
    });

    it('is case-insensitive and tolerates surrounding whitespace', function() {
        expect(isMediaTypeJson('APPLICATION/JSON')).toBe(true);
        expect(isMediaTypeJson('  application/json  ')).toBe(true);
    });

    it('does not match other media types', function() {
        expect(isMediaTypeJson('text/plain')).toBe(false);
        expect(isMediaTypeJson('application/xml')).toBe(false);
        // A distinct type that merely starts the same
        expect(isMediaTypeJson('application/json-patch+json')).toBe(false);
    });
});

describe('isMediaTypeText', function() {
    it('matches any text/* type', function() {
        expect(isMediaTypeText('text/plain')).toBe(true);
        expect(isMediaTypeText('text/html')).toBe(true);
    });

    it('does not match non-text types', function() {
        expect(isMediaTypeText('application/json')).toBe(false);
    });
});
