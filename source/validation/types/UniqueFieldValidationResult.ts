export const UniqueFieldValidationResultKind = {
    Available: 'Available',
    Taken: 'Taken',
    Invalid: 'Invalid',
    Forbidden: 'Forbidden',
} as const;
export type UniqueFieldValidationResultKindType =
    (typeof UniqueFieldValidationResultKind)[keyof typeof UniqueFieldValidationResultKind];
