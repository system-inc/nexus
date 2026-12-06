// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { TypedKey } from '@nexus/source/types/TypedKey';

class TestKey<T> extends TypedKey<T, 'test'> {
    static create<T>(name: string): TestKey<T> {
        return new TestKey<T>(name);
    }
}

Test.group('TypedKey', function() {
    Test.case('stores the identifier', function() {
        Assert.equal(TestKey.create<string>('alpha').identifier, 'alpha');
    });

    Test.case('permits duplicate names at the base level', function() {
        /*
         * TypedKey itself does not enforce uniqueness — subclasses that
         * write to keyed stores (RequestContextKey, WebSocketInfoKey)
         * do that themselves. Subclasses that read from shared stores
         * (BaseEnvironmentKey, ModuleKey) allow duplicates because
         * repeated lookups with the same name are benign and sometimes
         * required (dynamic bindings).
         */
        TestKey.create<string>('shared');
        TestKey.create<string>('shared');
    });
});
