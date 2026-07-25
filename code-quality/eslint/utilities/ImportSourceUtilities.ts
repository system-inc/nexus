// Helpers for extracting the string source of an import — covering all three
// shapes ESLint visitors encounter:
//   - Static `import ... from 'foo'`
//   - CommonJS `require('foo')`
//   - Dynamic `import('foo')`
//
// Several rules (BoundaryNoNexusImport, ImportNoForbiddenSource, etc.) all
// need the same predicate-then-report flow over these three node types.
// `createImportSourceVisitors` packages the boilerplate so each rule only
// has to supply a predicate.

// Dependencies - Types
import type { TSESLint, TSESTree } from './CreateRule.ts';

// Function — getImportDeclarationSource
// Extract the string source from a static `import` declaration. The grammar
// guarantees the source is a string literal, but we still defensively check
// the runtime shape so unusual parser output cannot crash the rule.
export function getImportDeclarationSource(
    node: TSESTree.ImportDeclaration,
): string | null {
    if (
        node.source &&
        node.source.type === 'Literal' &&
        typeof node.source.value === 'string'
    ) {
        return node.source.value;
    }
    return null;
}

// Function — getRequireStringArgument
// Extract the string source from a `require('foo')` call expression. Returns
// null if the callee is not a bare `require` identifier or if the first
// argument is not a string literal.
export function getRequireStringArgument(
    node: TSESTree.CallExpression,
): string | null {
    if (node.callee.type !== 'Identifier' || node.callee.name !== 'require') {
        return null;
    }
    const argument = node.arguments[0];
    if (
        argument &&
        argument.type === 'Literal' &&
        typeof argument.value === 'string'
    ) {
        return argument.value;
    }
    return null;
}

// Function — getImportExpressionStringSource
// Extract the string source from a dynamic `import('foo')` expression.
// Returns null if the source is not a string literal (e.g., a template
// string or computed expression).
export function getImportExpressionStringSource(
    node: TSESTree.ImportExpression,
): string | null {
    if (
        node.source &&
        node.source.type === 'Literal' &&
        typeof node.source.value === 'string'
    ) {
        return node.source.value;
    }
    return null;
}

// Function — createImportSourceVisitors
// Bundles the three import-source visitors into a single visitor map. The
// supplied predicate is called with the extracted source string and the
// triggering node. If the predicate returns a messageId string, the factory
// calls `context.report({ node, messageId })` for that node. Returning null
// from the predicate skips reporting.
//
// This is intentionally a simple report-only helper — rules that need to
// supply `data` or a `fix` should use the individual extractor functions
// directly inside their own visitors.
export function createImportSourceVisitors<MessageIds extends string>(
    context: TSESLint.RuleContext<MessageIds, readonly unknown[]>,
    predicate: (source: string, node: TSESTree.Node) => MessageIds | null,
): TSESLint.RuleListener {
    return {
        ImportDeclaration(node: TSESTree.ImportDeclaration) {
            const source = getImportDeclarationSource(node);
            if (source === null) return;
            const messageId = predicate(source, node);
            if (messageId !== null) {
                context.report({ node, messageId });
            }
        },
        CallExpression(node: TSESTree.CallExpression) {
            const source = getRequireStringArgument(node);
            if (source === null) return;
            const messageId = predicate(source, node);
            if (messageId !== null) {
                context.report({ node, messageId });
            }
        },
        ImportExpression(node: TSESTree.ImportExpression) {
            const source = getImportExpressionStringSource(node);
            if (source === null) return;
            const messageId = predicate(source, node);
            if (messageId !== null) {
                context.report({ node, messageId });
            }
        },
    };
}
