/*
 * ESLint's own implementation of a core rule, for a nexus twin that runs it with a ruling cohere makes.
 *
 * ESLint offers no other way to reach a core rule's implementation than its `builtinRules` map, which
 * typescript-eslint's own extension rules read too. The map is read by name off the module and checked,
 * rather than imported by name, because it is marked deprecated in some ESLint releases and not others: a
 * suppression for that warning is needed in one consumer and reported as unused in the next (api's ESLint,
 * #cn8sthd). Reading it this way names no deprecated symbol, so it reads the same under every release.
 */

// Dependencies - Third-party
import * as EsLintUseAtYourOwnRisk from 'eslint/use-at-your-own-risk';

// Dependencies - Types
import type { Rule } from 'eslint';

// Whether a value is a rule module: something with a `create` that ESLint can run
function isRuleModule(value: unknown): value is Rule.RuleModule {
    return value instanceof Object && 'create' in value && typeof value.create === 'function';
}

const builtinRules: unknown = Reflect.get(EsLintUseAtYourOwnRisk, 'builtinRules');

// The core rule ESLint ships under this name, refused at load if it stops shipping one, since a missing
// rule would leave the twin running it silently reporting nothing
export function esLintCoreRule(name: string, twinName: string): Rule.RuleModule {
    const rule: unknown = builtinRules instanceof Map ? builtinRules.get(name) : undefined;
    if(!isRuleModule(rule)) {
        throw new Error(`ESLint has no core rule named ${name}, so ${twinName} has nothing to run`);
    }
    return rule;
}
