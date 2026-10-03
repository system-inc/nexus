/*
 * A plugin's recommended set at error, its options kept.
 *
 * The React Hooks, Next.js and Tailwind plugins recommend rules at warn, and cohere runs the same
 * rules at error: a warning at a gate is a finding nobody acts on, ruled by @system_cohere for both
 * engines (#mnmx9s4). Raising the severity rather than restating each rule keeps every rule the
 * plugin adds later in the set.
 */
export function atError(rules: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(rules ?? {}).map(function([ruleName, setting]): [string, unknown] {
            if(Array.isArray(setting)) {
                const values: unknown[] = setting;
                const severity = values[0];
                return [ruleName, severity === 'off' || severity === 0 ? values : ['error', ...values.slice(1)]];
            }
            return [ruleName, setting === 'off' || setting === 0 ? setting : 'error'];
        }),
    );
}
