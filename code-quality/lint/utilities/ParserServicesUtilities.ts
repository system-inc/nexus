/*
 * Guards for what a rule reads off typescript-eslint's parser services, typed `unknown` until checked,
 * because a rule written against ESLint's own types sees the services as an untyped record.
 */

// Dependencies - Types
import type * as TypeScript from 'typescript';

// Whether a value read off the parser services is the TypeScript program typescript-eslint attaches
export function isTypeScriptProgram(value: unknown): value is TypeScript.Program {
    return value instanceof Object && 'getTypeChecker' in value && typeof value.getTypeChecker === 'function';
}

// Whether a value read from typescript-eslint's node map is a TypeScript node
export function isTypeScriptNode(value: unknown): value is TypeScript.Node {
    return value instanceof Object && 'kind' in value && typeof value.kind === 'number' && 'parent' in value;
}
