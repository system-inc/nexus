// Dependencies - Third-party
import EsLintPluginReact from 'eslint-plugin-react';
import EsLintPluginReactHooks from 'eslint-plugin-react-hooks';

// Dependencies - Nexus
import type { LintEngineDifferenceReasonType } from '@nexus/code-quality/lint/LintEngineParity';
import { ReactButtonHasTypeRule } from '@nexus/code-quality/lint/rules/ReactButtonHasTypeRule.ts';
import ReactComponentNoDisplayNameRule from '@nexus/code-quality/lint/rules/ReactComponentNoDisplayNameRule.ts';
import ReactComponentNoSeparateNamedExportRule from '@nexus/code-quality/lint/rules/ReactComponentNoSeparateNamedExportRule.ts';
import ReactComponentRequireNamedExportRule from '@nexus/code-quality/lint/rules/ReactComponentRequireNamedExportRule.ts';
import ReactComponentRequirePropertiesParameterRule from '@nexus/code-quality/lint/rules/ReactComponentRequirePropertiesParameterRule.ts';
import ReactHookNoDestructuringRule from '@nexus/code-quality/lint/rules/ReactHookNoDestructuringRule.ts';
import ReactHookNoPropertiesInDependenciesRule from '@nexus/code-quality/lint/rules/ReactHookNoPropertiesInDependenciesRule.ts';
import ReactHookRequireEffectCommentRule from '@nexus/code-quality/lint/rules/ReactHookRequireEffectCommentRule.ts';
import { ReactIframeMissingSandboxRule } from '@nexus/code-quality/lint/rules/ReactIframeMissingSandboxRule.ts';
import { atError } from '@nexus/code-quality/lint/utilities/LintRuleSeverityUtilities.ts';

/*
 * The React tier, the ESLint twin of cohere:react.
 *
 * It lives in Nexus because cohere:react is a tier of its own beside the system sets, and every
 * consumer that renders React takes it: Structure's apps and Base's email templates alike, and both
 * vendor Nexus (#kj4892w). It is a file of its own rather than part of NexusLintConfiguration because
 * it imports the React plugins, which a consumer without React need not install.
 */

/*
 * The house's React doctrine, under the `structure` namespace because that is each rule's name in both
 * engines: Structure wrote them, and a rule keeps its name when its implementation moves. ESLint holds
 * one object per plugin name, so a consumer with a `structure` plugin of its own merges these into it
 * rather than registering two.
 */
export const NexusReactStructurePluginRules = {
    'react-component-no-display-name': ReactComponentNoDisplayNameRule,
    'react-component-no-separate-named-export': ReactComponentNoSeparateNamedExportRule,
    'react-component-require-named-export': ReactComponentRequireNamedExportRule,
    'react-component-require-properties-parameter': ReactComponentRequirePropertiesParameterRule,
    'react-hook-no-destructuring': ReactHookNoDestructuringRule,
    'react-hook-no-properties-in-dependencies': ReactHookNoPropertiesInDependenciesRule,
    'react-hook-require-effect-comment': ReactHookRequireEffectCommentRule,
};

/*
 * ESLint React plugins. eslint-plugin-react with two rules taught a ruling cohere makes, each registered under
 * its own name: react/button-has-type trusts a type the checker proves permitted (see ReactButtonHasTypeRule.ts),
 * and react/iframe-missing-sandbox reports the scripts and same-origin pair only on a frame provably in the
 * page's own origin (see ReactIframeMissingSandboxRule.ts).
 * Flat config refuses a second plugin object under one name, so this is the only place `react` is registered
 */
export const NexusReactPlugins = {
    react: {
        ...EsLintPluginReact,
        rules: {
            ...EsLintPluginReact.rules,
            'button-has-type': ReactButtonHasTypeRule,
            'iframe-missing-sandbox': ReactIframeMissingSandboxRule,
        },
    },
    'react-hooks': EsLintPluginReactHooks,
};

/*
 * ESLint React settings. eslint-plugin-react reads the React version to decide which APIs count as
 * deprecated or available, and guesses (with a warning) when none is given. The version is the lowest
 * release any consumer installs (ahra, www and api are on 19.2, www-ahra-ai on 19.3), so no rule assumes an
 * API a consumer lacks. 'detect' would follow each consumer, but eslint-plugin-react 7.37.5 detects through
 * context.getFilename, which ESLint 10 removed, so it throws while loading the first React rule. Raise this
 * when every consumer is past it, and switch to 'detect' once the plugin ships an ESLint 10 compatible release.
 */
export const NexusReactSettings = {
    react: { version: '19.2' },
};

// ESLint React rules, the same rulings as cohere:react
export const NexusReactRules: Record<string, unknown> = {
    ...EsLintPluginReact.configs['jsx-runtime'].rules,
    ...atError(EsLintPluginReactHooks.configs.recommended.rules),

    // The house's React doctrine
    ...Object.fromEntries(
        Object.keys(NexusReactStructurePluginRules).map(function(ruleName): [string, string] {
            return [`structure/${ruleName}`, 'error'];
        }),
    ),

    'react/no-string-refs': 'error',
    'react/no-unescaped-entities': 'error',
    'react/require-render-return': 'error',
    'react-hooks/no-deriving-state-in-effects': 'error',
    'react/no-deprecated': 'error',
    'react/jsx-no-target-blank': 'error',

    // React correctness: hooks and renders that silently do the wrong thing
    'react/jsx-key': 'error',
    'react-hooks/preserve-manual-memoization': 'error',
    'react/jsx-no-constructed-context-values': 'error',
    'react/no-unstable-nested-components': 'error',
    'react/no-array-index-key': 'error',
    'react/display-name': 'error',
    'react/no-typos': 'error',
    'react/no-unknown-property': 'error',
    'react-hooks/void-use-memo': 'error',

    // JSX that does not mean what it looks like. A duplicated prop silently keeps the last one, an
    // undefined component renders nothing rather than failing, repeated spreads make the winning
    // value depend on argument order, and `children` passed as a prop fights the nesting beside it
    'react/jsx-no-duplicate-props': 'error',
    'react/jsx-no-undef': 'error',
    'react/jsx-props-no-spread-multi': 'error',
    'react/no-children-prop': 'error',

    // `dangerouslySetInnerHTML` and children both write the same slot, so together one is discarded.
    // A void element cannot hold children at all, and React drops them without a word
    'react/no-danger-with-children': 'error',
    'react/void-dom-elements-no-children': 'error',

    /*
     * `react/forward-ref-uses-ref` belongs in the group above and is deliberately absent.
     * eslint-plugin-react 7.37.5 implements it against `context.getSourceCode()`, removed in
     * ESLint 10, so enabling it does not report a finding, it throws while loading the rule and
     * takes the whole run down. cohere enforces it, which is the right outcome for now: the rule
     * is real, and the gap is the plugin's, not the rule's. Restore this the moment
     * eslint-plugin-react ships an ESLint 10 compatible release.
     */

    // Markup that is a security or accessibility hazard
    'react/no-invalid-html-attribute': 'error',
    'react/no-danger': 'error',
    'react/jsx-no-script-url': 'error',
    'react/iframe-missing-sandbox': 'error',
    'react/forbid-dom-props': 'error',
    'react/forbid-elements': 'error',
    'react/style-prop-object': 'error',
    'react/no-adjacent-inline-elements': 'error',
    'react/checked-requires-onchange-or-readonly': 'error',

    // Say it the shorter way, or not at all
    'react/self-closing-comp': 'error',
    'react/jsx-fragments': 'error',
    'react/jsx-no-useless-fragment': 'error',
    'react/jsx-curly-brace-presence': 'error',
    'react/jsx-no-comment-textnodes': 'error',
    'react/no-namespace': 'error',
    'react/no-multi-comp': 'error',

    // Class components: the shape we do not write any more, held to its own rules where it survives
    'react/prefer-es6-class': 'error',
    'react/prefer-stateless-function': 'error',
    'react/no-set-state': 'error',
    'react/state-in-constructor': 'error',
    'react/static-property-placement': 'error',
    'react/no-access-state-in-setstate': 'error',
    'react/no-unused-state': 'error',
    'react/no-unused-class-component-methods': 'error',
    'react/no-arrow-function-lifecycle': 'error',
    'react/no-direct-mutation-state': 'error',
    'react/no-this-in-sfc': 'error',
    'react/no-is-mounted': 'error',
    'react/no-render-return-value': 'error',
    'react/no-find-dom-node': 'error',

    // Setting state from a lifecycle hook triggers a second render pass before the first has
    // painted, and the deprecated lifecycles are the ones React will stop calling
    'react/no-did-mount-set-state': 'error',
    'react/no-did-update-set-state': 'error',
    'react/no-will-update-set-state': 'error',
    'react/no-unsafe': 'error',
    'react/no-redundant-should-component-update': 'error',
    'react/require-optimization': 'error',
    'react/forbid-prop-types': 'error',
    'react/forbid-foreign-prop-types': 'error',
    'react/default-props-match-prop-types': 'error',
    'react/sort-default-props': 'error',
    'react/no-object-type-as-default-prop': 'error',
    'react/button-has-type': 'error',
};

// Where cohere and ESLint differ on purpose in the React tier, each rule with why. Read by the engine
// parity check through each consumer's table
const cohereOnlyReason = "cohere's own rule, with no ESLint implementation to enable";
export const NexusReactLintEngineDifferenceReasons: Record<string, LintEngineDifferenceReasonType> = {
    'structure/consistency-require-matching-file-name': cohereOnlyReason,
    'structure/react-hook-no-any-type': cohereOnlyReason,
    'react/forward-ref-uses-ref':
        'eslint-plugin-react 7.37.5 calls context.getSourceCode, which ESLint 10 removed, so enabling it crashes the run; see the comment where the React rules are listed',
};
