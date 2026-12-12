// Dependencies - Nexus
import { hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { V8Serialization } from '@nexus/source/serialization/V8Serialization';
import { Test } from '@nexus/source/testing/Test';

Test.case('reads a Map and Date recorded by Node 24.14.1', function() {
    const previous = hexToBytes('ff0f3b22047768656e440080c85c43f676423a02');
    const value = new Map([['when', new Date('2020-01-02T03:04:05Z')]]);
    Assert.equal(V8Serialization.decode(previous), value);
    Assert.equal(V8Serialization.decode(V8Serialization.encode(value)), value);
});
