/**
 * Mirrors the Fetch API so that we can inject a custom fetch implementation if needed
 * (e.g. for testing or in environments where fetch isn't available).
 */
export interface FetchableInterface {
    fetch: (input: RequestInfo | URL, initial?: RequestInit) => Promise<Response>;
}
