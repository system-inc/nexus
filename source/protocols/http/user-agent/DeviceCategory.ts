export const DeviceCategoryKind = {
    Desktop: 'Desktop',
    Mobile: 'Mobile',
    Tablet: 'Tablet',
    Unknown: 'Unknown',
} as const;
export type DeviceCategoryKindType = (typeof DeviceCategoryKind)[keyof typeof DeviceCategoryKind];
