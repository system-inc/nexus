// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { TestPageScript } from '@nexus/source/testing/TestPageScript';

Test.case('scripts share lexical bindings only within the same test page', function() {
    const globals = { value: 3 };
    new TestPageScript('const twice = value * 2;').run(globals);
    Assert.same(new TestPageScript('twice').run(globals), 6);
    Assert.same(new TestPageScript('typeof twice').run(), 'undefined');
});
