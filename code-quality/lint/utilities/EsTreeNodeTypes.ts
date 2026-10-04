/*
 * ESTree's node types, reached through ESLint's own declarations rather than a bare `estree` import.
 *
 * ESLint's typings import @types/estree from ESLint's own dependencies, so any consumer that has eslint
 * resolves these. A Nexus rule writing `import type * as EsTree from 'estree'` instead asks every
 * consumer to install @types/estree itself, which Base and api did not: api's tsgo and cohere stopped
 * with TS2307 on two Nexus rules, and ESLint read their nodes as unresolved (#s9ke5yd, from api's bump
 * #bab6yg0). So a Nexus rule takes its node types from here.
 *
 * `Rule.Node` is not the same type: it adds `parent`, which a child read off another node (a binary
 * expression's `left`) does not carry. The plain node type is the one `getNodeByRangeIndex` returns.
 */

// Dependencies - Types
import type { SourceCode } from 'eslint';

// Any ESTree node, as ESLint's own signatures name it.
export type EsTreeNodeType = NonNullable<ReturnType<SourceCode['getNodeByRangeIndex']>>;

// The ESTree node of one type: `EsTreeNodeOfKindType<'CallExpression'>`.
export type EsTreeNodeOfKindType<NodeKind extends EsTreeNodeType['type']> = Extract<EsTreeNodeType, { type: NodeKind }>;
