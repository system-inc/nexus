// Classifies a filename by what kind of React source it is, for the React rules that decide from the
// file whether they apply. Next.js's convention files are part of it, because a `page.tsx` or a
// `layout.tsx` is a React file whose export shape the framework fixes, and the component rules must
// leave that shape alone. Results are cached per filename, so a lookup per visited node is free.

// Type — ReactFileContext
// Structured metadata describing what kind of React source file we are looking at.
export interface ReactFileContextInterface {
    filename: string;
    normalizedPath: string; // forward slashes
    isPageFile: boolean; // ends with /page.tsx or /page.jsx
    isLayoutFile: boolean; // ends with /layout.tsx or /layout.jsx
    isErrorFile: boolean; // ends with /error.tsx, /error.jsx, /global-error.tsx, /global-error.jsx
    isNotFoundFile: boolean; // ends with /not-found.tsx or /not-found.jsx
    isLoadingFile: boolean; // ends with /loading.tsx or /loading.jsx
    isRouteFile: boolean; // ends with /route.ts or /route.tsx (Next.js API route)
    isSpecialNextJsFile: boolean; // any of the Next.js special-file flags above
    isReactFile: boolean; // ends with .tsx or .jsx
    isTypeScriptFile: boolean; // ends with .ts or .tsx
}

// Cache — keyed by raw filename so callers do not have to normalize
const reactFileContextCache = new Map<string, ReactFileContextInterface>();

// Function — getReactFileContext
// Returns (and caches) the ReactFileContext for a given filename.
export function getReactFileContext(filename: string): ReactFileContextInterface {
    const cached = reactFileContextCache.get(filename);
    if(cached) {
        return cached;
    }

    const normalizedPath = filename.replace(/\\/g, '/');

    const isPageFile = normalizedPath.endsWith('/page.tsx') || normalizedPath.endsWith('/page.jsx');
    const isLayoutFile = normalizedPath.endsWith('/layout.tsx') || normalizedPath.endsWith('/layout.jsx');
    const isErrorFile =
        normalizedPath.endsWith('/error.tsx') ||
        normalizedPath.endsWith('/error.jsx') ||
        normalizedPath.endsWith('/global-error.tsx') ||
        normalizedPath.endsWith('/global-error.jsx');
    const isNotFoundFile = normalizedPath.endsWith('/not-found.tsx') || normalizedPath.endsWith('/not-found.jsx');
    const isLoadingFile = normalizedPath.endsWith('/loading.tsx') || normalizedPath.endsWith('/loading.jsx');
    const isRouteFile = normalizedPath.endsWith('/route.ts') || normalizedPath.endsWith('/route.tsx');
    const isSpecialNextJsFile =
        isPageFile || isLayoutFile || isErrorFile || isNotFoundFile || isLoadingFile || isRouteFile;

    const isReactFile = normalizedPath.endsWith('.tsx') || normalizedPath.endsWith('.jsx');
    const isTypeScriptFile = normalizedPath.endsWith('.ts') || normalizedPath.endsWith('.tsx');

    const reactFileContext: ReactFileContextInterface = {
        filename,
        normalizedPath,
        isPageFile,
        isLayoutFile,
        isErrorFile,
        isNotFoundFile,
        isLoadingFile,
        isRouteFile,
        isSpecialNextJsFile,
        isReactFile,
        isTypeScriptFile,
    };

    reactFileContextCache.set(filename, reactFileContext);
    return reactFileContext;
}
