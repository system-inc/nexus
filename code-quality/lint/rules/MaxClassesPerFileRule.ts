/*
 * Max Classes Per File — ESLint's core `max-classes-per-file`, taught the ruling cohere makes on where a
 * class counts
 *
 * The core rule counts every class in a file. cohere counts a class declaration only outside every
 * function body, by Kirk's ruling on #mbbg6js: one class per file names the design unit a reader greps for
 * and whose history they read, and a class declared inside a function, the shape a test's `describe` or
 * `it` fixture takes, is not one. A class in a namespace or a static block still counts, since neither is a
 * function (cohere's core/max_classes_per_file.go). ESLint has no option for it, so on ahra it reported
 * three nexus type tests that hold nothing but such fixtures (#cn8sthd).
 *
 * This rule runs the core rule's own implementation, its options, message and location included, and
 * withholds from its count only a class declaration that sits inside a function. A class expression is
 * passed through untouched, so the core rule's own `ignoreExpressions` decides it, as in cohere. The core
 * rule is turned off beside it, and the engine parity check pairs this rule with cohere's
 * `max-classes-per-file`.
 */

// Dependencies - Nexus
import { esLintCoreRule } from '@nexus/code-quality/lint/utilities/EsLintCoreRuleUtilities';

// Dependencies - Types
import type { Rule } from 'eslint';

const coreMaxClassesPerFile = esLintCoreRule('max-classes-per-file', 'nexus/max-classes-per-file');

// The function kinds, a method's body included, since a method's value is a function expression
const functionTypes = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

// Whether a node sits inside any function body
function isInsideFunction(node: Rule.Node): boolean {
    for(let current: Rule.Node | null = node.parent; current !== null; current = current.parent) {
        if(functionTypes.has(current.type)) return true;
    }
    return false;
}

// The core rule, with a class declaration inside a function left out of its count
export const MaxClassesPerFileRule: Rule.RuleModule = {
    meta: coreMaxClassesPerFile.meta,
    create: function(context) {
        const listeners = coreMaxClassesPerFile.create(context);
        return {
            ...listeners,
            ClassDeclaration: function(node) {
                if(isInsideFunction(node)) return;
                listeners.ClassDeclaration?.(node);
            },
        };
    },
};
