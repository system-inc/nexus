/*
 * TranslationTemplate — branded string type that carries a slot contract.
 *
 * At runtime: just a string. The brand exists only at the type level.
 * At the type level: "this template has these named `{slot}` placeholders."
 *
 * Why this lives in the localization domain (not in schema): slot-checking is
 * a property of the translation/interpolation system. Validators emit
 * `parameters`; renderers interpolate them into templates; the translator
 * owns "which slots does this template have." Once the brand is in place,
 * any consumer of a translation — `formatTranslation`, schema validator
 * overrides, ad-hoc string formatting — gets the same compile-time check
 * without a parallel registry to maintain.
 *
 * Usage in translation type files:
 *
 *   // Declare the slot contract on the field
 *   SchemaErrors: {
 *       portBlocked: TranslationTemplateType<'value'>;  // has a {value} slot
 *       welcome: TranslationTemplateType<'name' | 'count'>;
 *   };
 *
 *   // Or use plain `string` for templates with no slots — both forms work
 *   // because TranslationTemplate is structurally a string.
 *   ErrorMessages: {
 *       genericFailure: string;  // no slots
 *       blocked: TranslationTemplate;  // also no slots, type-level explicit
 *   };
 *
 * Locale files write plain string literals as before — `'Port {value} blocked'`.
 * They assign to the branded type because the brand is an *optional* symbol
 * property on a string, and structural typing treats optional brands as
 * nominally absent on plain strings. No `as const satisfies` needed.
 *
 * Consumers (formatTranslation, validator messages, anything that interpolates)
 * declare their parameter as `TranslationTemplateType<TSlots>` or accept any
 * `TranslationTemplateType<infer TSlots>` and use `TSlots` to constrain the
 * values record.
 */

declare const translationSlotsBrand: unique symbol;

/*
 * The brand is a function-typed phantom property so the slot union flows
 * *covariantly* across assignment. A plain `?: TSlots` brand made TS treat
 * `<'value'>` as assignable to `<'fakeSlot'>` (optional union members are
 * bivariantly compatible). Wrapping in a `(s: TSlots) => TSlots` made it
 * invariant — which over-corrected: a narrow template `<'value'>` couldn't
 * flow into a wider validator `<'value' | 'forbiddenValues'>` even though
 * it should (the template uses fewer slots than the validator allows).
 *
 * `() => TSlots` (return-only, no parameter) puts TSlots in pure covariant
 * position. `() => 'value'` is assignable to `() => 'value' | 'forbiddenValues'`
 * because return types are covariant — exactly the subset semantics we
 * want. Strict function-types prevents the bivariance hole on optional
 * function-valued properties. Plain `string` (no brand) still flows
 * everywhere because the brand is an *optional* property and an absent
 * optional property satisfies any required-shape.
 */
export type TranslationTemplateType<TSlots extends string = never> = string & {
    readonly [translationSlotsBrand]?: () => TSlots;
};

/*
 * Any object that is not a translation template. A branded template is an
 * intersection, and an intersection is assignable wherever one of its members
 * is, so its brand object alone would satisfy a plain `object` and smuggle a
 * template with the wrong slots past a `TranslationTemplateType<TSlots> | object`
 * union. Pinning the brand to `never` here closes that path: a template's brand
 * carries a slot function, which `never` refuses, while an ordinary object (a
 * React element, say) has no brand at all and passes.
 */
export type NonTranslationTemplateObjectType = object & { readonly [translationSlotsBrand]?: never };

// Helper - extract the slot union from a TranslationTemplate.
// `ExtractTranslationSlotsType<TranslationTemplateType<'a' | 'b'>>` → `'a' | 'b'`.
// `ExtractTranslationSlotsType<string>` → `never`. Plain strings carry no
// slot information, so consumers degrade gracefully.
export type ExtractTranslationSlotsType<T> = T extends TranslationTemplateType<infer TSlots> ? TSlots : never;

/*
 * Helper - extract `{slot}` placeholder names from a literal-string type.
 * `ExtractTemplatePlaceholdersType<'Port {value} blocked at {time}'>`
 * → `'value' | 'time'`. Returns `never` for templates with no slots, and
 * for plain `string` (TS can't recurse into a non-literal). Used by
 * `ValidatedLocaleType` to compare a locale file's literal slots against
 * its contract's declared slots.
 */
export type ExtractTemplatePlaceholdersType<T extends string> = T extends `${string}{${infer Slot}}${infer Rest}`
    ? Slot | ExtractTemplatePlaceholdersType<Rest>
    : never;

/*
 * Helper - validate locale data against a contract. Two-parameter walker:
 * TData is the locale's literal-typed shape (preserved via `as const`),
 * TContract is the type contract. For every field where the contract is
 * `TranslationTemplateType<TSlots>`, check that the locale's literal-string
 * placeholders are a subset of `TSlots`. Mismatches produce a structured
 * error-string type that TS surfaces in the "not assignable" diagnostic,
 * naming the offending key and the slot delta. Plain-string contract
 * fields pass through. Nested objects recurse. Usage:
 *
 *   const Locale = { ... } as const;
 *   const _check: ValidatedLocaleDataType<typeof Locale, ContractType> = Locale;
 *   export default Locale as ContractType;
 *
 * Or in one expression with `satisfies`:
 *
 *   const Locale = ({ ... } as const) satisfies ContractType;
 *   const _check: ValidatedLocaleDataType<typeof Locale, ContractType> = Locale;
 *
 * The `_check` line is where the slot-validation errors appear. ICU plural
 * syntax (`{count, plural, ...}`) extracts a noisy slot name, which is fine in
 * practice because `count` is the only useful identifier and the contract
 * would already declare it.
 */
export type ValidatedLocaleDataType<TData, TContract> = {
    [K in keyof TContract]: K extends keyof TData
        ? TContract[K] extends TranslationTemplateType<infer TSlots>
            ? TData[K] extends string
                ? ExtractTemplatePlaceholdersType<TData[K]> extends TSlots
                    ? TData[K]
                    : `❌ Locale key "${K & string}" uses {${ExtractTemplatePlaceholdersType<TData[K]>}}, contract allows {${TSlots}}`
                : TData[K]
            : TContract[K] extends Record<string, unknown>
              ? TData[K] extends Record<string, unknown>
                  ? ValidatedLocaleDataType<TData[K], TContract[K]>
                  : TData[K]
              : TData[K]
        : never;
};
