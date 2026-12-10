/*
 * The formats Base's rich content comes in, as its schema publishes them: a post's content, and a feedback or support
 * comment's. Base registers the enum under the GraphQL name `RichContentFormatKind`, and Structure's generated
 * GraphQlSchema.generated.ts mirrors it from that schema, so the browser's copy follows this one.
 */
export const BaseRichContentFormatKind = {
    Markdown: 'Markdown',
    Html: 'Html',
    PlainText: 'PlainText',
    Json: 'Json',
} as const;
export type BaseRichContentFormatKindType = (typeof BaseRichContentFormatKind)[keyof typeof BaseRichContentFormatKind];
