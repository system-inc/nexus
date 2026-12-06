// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { isMediaTypeJson, isMediaTypeText } from '@nexus/source/protocols/http/MediaType';
import { Test } from '@nexus/source/testing/Test';

Test.group('isMediaTypeJson', function() {
    Test.case('matches a bare application/json', function() {
        Assert.equal(isMediaTypeJson('application/json'), true);
    });

    Test.case('matches application/json with parameters', function() {
        // A real Content-Type header often includes a charset
        Assert.equal(isMediaTypeJson('application/json; charset=utf-8'), true);
        Assert.equal(isMediaTypeJson('application/json;charset=UTF-8'), true);
    });

    Test.case('is case-insensitive and tolerates surrounding whitespace', function() {
        Assert.equal(isMediaTypeJson('APPLICATION/JSON'), true);
        Assert.equal(isMediaTypeJson('  application/json  '), true);
    });

    Test.case('does not match other media types', function() {
        Assert.equal(isMediaTypeJson('text/plain'), false);
        Assert.equal(isMediaTypeJson('application/xml'), false);
        // A distinct type that merely starts the same
        Assert.equal(isMediaTypeJson('application/json-patch+json'), false);
    });
});

Test.group('isMediaTypeText', function() {
    Test.case('matches any text/* type', function() {
        Assert.equal(isMediaTypeText('text/plain'), true);
        Assert.equal(isMediaTypeText('text/html'), true);
    });

    Test.case('does not match non-text types', function() {
        Assert.equal(isMediaTypeText('application/json'), false);
    });
});
