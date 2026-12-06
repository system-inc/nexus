// An enum and an enum-like object of the same shape, so a test of the type functions hands each the construct it
// claims to handle.

// eslint-disable-next-line nexus/consistency-no-enum -- Each enum case pairs with an `as const` case below; only a declared enum proves TypeFunctionType accepts one.
export enum TestEnum {
    VALUE1 = 'value1',
    VALUE2 = 'value2',
    VALUE3 = 'value3',
}

export const TestEnumLike = {
    OPTION_A: 'optionA',
    OPTION_B: 'optionB',
    OPTION_C: 'optionC',
} as const;
