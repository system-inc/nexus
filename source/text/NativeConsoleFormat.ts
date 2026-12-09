// Dependencies - Node
import * as NodeUtil from 'node:util';

// Preserves Node's complete console rendering, including error stacks and inspect options such as %o's hidden fields.
export function formatNativeConsoleArguments(...values: unknown[]): string {
    return NodeUtil.format(...values);
}
