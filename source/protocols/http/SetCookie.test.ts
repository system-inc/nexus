// Dependencies - Nexus
import { SetCookie } from '@nexus/source/protocols/http/SetCookie';

describe('SetCookie.toString', function() {
    it('emits Max-Age=0 (the delete-immediately value)', function() {
        const cookie = new SetCookie({ name: 'sid', value: '', maximumAge: 0 });
        expect(cookie.toString()).toContain('Max-Age=0');
    });

    it('emits a positive Max-Age', function() {
        const cookie = new SetCookie({ name: 'sid', value: 'x', maximumAge: 3600 });
        expect(cookie.toString()).toContain('Max-Age=3600');
    });

    it('omits Max-Age when not set', function() {
        const cookie = new SetCookie({ name: 'sid', value: 'x' });
        expect(cookie.toString()).not.toContain('Max-Age');
    });
});
