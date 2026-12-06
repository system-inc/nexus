// Stand-ins made by a test and passed to the code under test: a fake function that records every call it takes, and a
// fake object of an interface made of them. They replace nothing: code reaches a fake only because the test handed it one.

// Dependencies - Nexus
import { AssertionError } from '@nexus/source/errors/Assert';

// A callable that answers as its implementation does and keeps each call's arguments, oldest first.
export type TestFakeType<Arguments extends readonly unknown[], Result> = ((...values: Arguments) => Result) & {
    readonly calls: readonly Arguments[];
};

// Makes a fake answering with implementation. A call that throws is still recorded, before the throw.
export function testFake<Arguments extends readonly unknown[], Result>(
    implementation: (...values: Arguments) => Result,
): TestFakeType<Arguments, Result> {
    const calls: Arguments[] = [];
    return Object.assign(
        function(...values: Arguments): Result {
            calls.push(values);
            return implementation(...values);
        },
        { calls },
    );
}

// What a fake of Interface is made from: any of its members, each typed as the interface types it, so a member the
// interface doesn't name is refused as an excess property, and a method's parameters and result are held to its own.
export type TestFakeGivenType<Interface> = { readonly [Member in keyof Interface]?: Interface[Member] };

// The arguments of each call a fake of Interface took, by method, oldest first. A method never called has none.
export type TestFakeCallsType<Interface> = {
    readonly [
        Member in keyof Interface as NonNullable<Interface[Member]> extends (...values: never[]) => unknown
            ? Member
            : never
    ]: NonNullable<Interface[Member]> extends (...values: infer Arguments) => unknown ? readonly Arguments[] : never;
};

// A fake of Interface: passed where Interface is taken, with the calls each of its methods took beside them.
export type TestFakeOfType<Interface> = Interface & { readonly calls: TestFakeCallsType<Interface> };

// Members every object answers, from Object.prototype, and members code reads on any object to ask what it is: then,
// which await and a promise's resolution read, and toJSON, which JSON.stringify reads. Each answers as it would on a
// plain object, since a fake that failed the case when it was awaited or printed would fail for no call the code made.
function isMemberOfEveryObject(member: string): boolean {
    return member === 'then' || member === 'toJSON' || member in Object.prototype;
}

/*
 * Makes a fake of Interface named name, from the members given. Each given method is a fake as testFake makes one,
 * recording its calls; any other method is a fake too, which fails when called, saying which method of which fake, its
 * failure handed to recordFailure before it throws, so code under test that catches the throw still fails the case.
 * A given member that isn't a function answers as given.
 */
export function testFakeOf<Interface extends object>(
    name: string,
    given: TestFakeGivenType<Interface>,
    recordFailure: (failure: AssertionError) => void,
): TestFakeOfType<Interface> {
    // The fake's own copy, so the test changing what it gave changes nothing here.
    const members: TestFakeGivenType<Interface> = { ...given };
    // Each method's fake, made the first time the method is reached, so a method is the same function every time.
    const fakes = new Map<string, TestFakeType<unknown[], unknown>>();
    const calls = new Proxy(
        {},
        {
            get: function(target, member) {
                return typeof member === 'string' ? methodFake(member).calls : undefined;
            },
        },
    );
    // The fake answers every method a reader reaches, given or not, which is what lets it stand in for an interface
    // whose members are known only to the compiler; the proxy's target holds the given members so printing it shows them.
    const fakeObject = new Proxy(members, {
        get: function(target, member) {
            if(member === 'calls') {
                return calls;
            }
            if(typeof member !== 'string') {
                return Reflect.get(target, member);
            }
            const value: unknown = Reflect.get(target, member);
            if(Object.hasOwn(target, member) && typeof value !== 'function') {
                return value;
            }
            if(!Object.hasOwn(target, member) && isMemberOfEveryObject(member)) {
                return value;
            }
            return methodFake(member);
        },
    });
    // The fake of one method: a given method's, recording its calls, or one that fails the case when called.
    function methodFake(method: string): TestFakeType<unknown[], unknown> {
        const made = fakes.get(method);
        if(made !== undefined) {
            return made;
        }
        const implementation: unknown = Object.hasOwn(members, method) ? Reflect.get(members, method) : undefined;
        const fake =
            typeof implementation === 'function'
                ? testFake(function(...values: unknown[]): unknown {
                      return Reflect.apply(implementation, fakeObject, values);
                  })
                : testFake(function(): never {
                      const failure = new AssertionError(
                          `\`${name}.${method}\` was called, and the fake doesn't have it`,
                      );
                      recordFailure(failure);
                      throw failure;
                  });
        fakes.set(method, fake);
        return fake;
    }
    /*
     * The proxy answers each method of Interface with a fake, and calls with each method's calls, which is the type
     * this names. The compiler can't follow a proxy's traps to the members they answer, so this is the one place the
     * two are joined.
     */
    return fakeObject as TestFakeOfType<Interface>;
}
