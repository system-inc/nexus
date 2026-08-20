// Dependencies - Nexus
import { TypedKey } from '@nexus/source/types/TypedKey';

class TestKey<T> extends TypedKey<T, 'test'> {
    static create<T>(name: string): TestKey<T> {
        return new TestKey<T>(name);
    }
}

describe('TypedKey', function() {
    it('stores the identifier', function() {
        expect(TestKey.create<string>('alpha').identifier).toBe('alpha');
    });

    it('permits duplicate names at the base level', function() {
        /*
         * TypedKey itself does not enforce uniqueness — subclasses that
         * write to keyed stores (RequestContextKey, WebSocketInfoKey)
         * do that themselves. Subclasses that read from shared stores
         * (BaseEnvironmentKey, ModuleKey) allow duplicates because
         * repeated lookups with the same name are benign and sometimes
         * required (dynamic bindings).
         */
        expect(() => TestKey.create<string>('shared')).not.toThrow();
        expect(() => TestKey.create<string>('shared')).not.toThrow();
    });
});
