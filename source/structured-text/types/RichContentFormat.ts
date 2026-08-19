export const RichContentFormatKind = {
    Markdown: 'Markdown',
    Html: 'Html',
    PlainText: 'PlainText',
    Json: 'Json',
} as const;
export type RichContentFormatKindType = (typeof RichContentFormatKind)[keyof typeof RichContentFormatKind];
