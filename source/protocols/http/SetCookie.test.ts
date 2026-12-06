// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { SetCookie } from '@nexus/source/protocols/http/SetCookie';
import { Test } from '@nexus/source/testing/Test';

Test.group('SetCookie.toString', function() {
    Test.case('emits Max-Age=0 (the delete-immediately value)', function() {
        const cookie = new SetCookie({ name: 'sid', value: '', maximumAge: 0 });
        Assert.contains(cookie.toString(), 'Max-Age=0');
    });

    Test.case('emits a positive Max-Age', function() {
        const cookie = new SetCookie({ name: 'sid', value: 'x', maximumAge: 3600 });
        Assert.contains(cookie.toString(), 'Max-Age=3600');
    });

    Test.case('omits Max-Age when not set', function() {
        const cookie = new SetCookie({ name: 'sid', value: 'x' });
        Assert.doesNotContain(cookie.toString(), 'Max-Age');
    });
});
