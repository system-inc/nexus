/*
 * The formats a piece of rich content can be written in, as Base's posts publish them in its GraphQL schema. Base
 * builds its schema's fields from these, and Structure's generated GraphQL types mirror them, so this is the one
 * source both sides agree on.
 */

export const BaseRichContentFormatKind = {
    Markdown: 'Markdown',
    Html: 'Html',
    PlainText: 'PlainText',
    Json: 'Json',
} as const;
export type BaseRichContentFormatKindType = (typeof BaseRichContentFormatKind)[keyof typeof BaseRichContentFormatKind];
