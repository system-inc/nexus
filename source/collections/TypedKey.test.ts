// Dependencies - Nexus
import { TypedKey } from '@nexus/source/collections/TypedKey';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// A store keyed by text, of the Settings scope, answering each key's own value type.
function settingsStore(): {
    readonly set: <Value>(key: TypedKey<Value, 'Settings'>, value: Value) => void;
    readonly has: (key: TypedKey<unknown, 'Settings'>) => boolean;
} {
    const values = new Map<string, unknown>();
    return {
        set: function(key, value) {
            values.set(key.identifier, value);
        },
        has: function(key) {
            return values.has(key.identifier);
        },
    };
}

Test.group('TypedKey', function() {
    Test.case('holds the identifier a store looks its value up by', function() {
        Assert.equal(new TypedKey<string, 'Settings'>('theme').identifier, 'theme');
    });

    Test.case('allows two keys with one identifier, leaving uniqueness to the store', function() {
        const first = new TypedKey<string, 'Settings'>('shared');
        const second = new TypedKey<string, 'Settings'>('shared');
        Assert.notSame(first, second);
        Assert.equal(first.identifier, second.identifier);
    });

    Test.case('holds its value type and scope in the type alone, adding no field', function() {
        const key = new TypedKey<number, 'Settings'>('count');
        Assert.equal(Object.keys(key), ['identifier']);
        Assert.missing(key.valueType);
        Assert.missing(key.scope);
    });

    Test.case("refuses, in the types, a key of another store's scope or another value's type", function() {
        const store = settingsStore();
        const theme = new TypedKey<'Light' | 'Dark', 'Settings'>('theme');
        store.set(theme, 'Dark');
        Assert.true(store.has(theme));

        const locale = new TypedKey<string, 'Context'>('locale');
        // @ts-expect-error a context's key is not a settings key, though both are keyed by text
        Assert.false(store.has(locale));
        // @ts-expect-error the theme key finds 'Light' or 'Dark', not a number
        store.set(theme, 3);
    });
});
