export const ClientCategoryKind = {
    WebBrowser: 'WebBrowser',
    App: 'App',
    Unknown: 'Unknown',
} as const;
export type ClientCategoryKindType = (typeof ClientCategoryKind)[keyof typeof ClientCategoryKind];
