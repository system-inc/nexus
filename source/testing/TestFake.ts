// A stand-in for a function, made by a test and passed to the code under test, that records every call it takes. It
// replaces nothing: code reaches a fake only because the test handed it one.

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
