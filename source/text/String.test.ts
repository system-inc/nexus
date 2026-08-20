// Dependencies - Nexus
import { pluralize } from '@nexus/source/text/String';

describe('pluralize', function() {
    /*
     * Zero is the case this exists for. Four hand-rolled sites in the tree used
     * `count > 1 ? 's' : ''` and rendered "0 Day", which is not English.
     */
    it('pluralizes zero', function() {
        expect(pluralize(0, 'day')).toBe('0 days');
    });

    it('keeps one singular', function() {
        expect(pluralize(1, 'day')).toBe('1 day');
    });

    it('pluralizes anything above one', function() {
        expect(pluralize(2, 'day')).toBe('2 days');
        expect(pluralize(99, 'order')).toBe('99 orders');
    });

    it('takes an explicit plural for an irregular noun', function() {
        expect(pluralize(2, 'entry', 'entries')).toBe('2 entries');
        expect(pluralize(1, 'entry', 'entries')).toBe('1 entry');
    });

    it('pluralizes a negative count, which is not one', function() {
        expect(pluralize(-1, 'day')).toBe('-1 days');
    });
});
