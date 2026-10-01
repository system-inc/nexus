// Dependencies - Nexus
import type {
    NonTranslationTemplateObjectType,
    TranslationTemplateType,
} from '@nexus/source/localization/types/TranslationTemplate';
import { ArraySchema } from '@nexus/source/validation/schema/ArraySchema';
import type { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import { BooleanSchema } from '@nexus/source/validation/schema/BooleanSchema';
import { DateSchema } from '@nexus/source/validation/schema/DateSchema';
import { FileSchema } from '@nexus/source/validation/schema/FileSchema';
import { NumberSchema } from '@nexus/source/validation/schema/NumberSchema';
import { ObjectSchema, type ObjectShapeType } from '@nexus/source/validation/schema/ObjectSchema';
import { StringSchema } from '@nexus/source/validation/schema/StringSchema';

/*
 * Type - SchemaValidationMessageIdentifier
 * The union of validator identifiers the schema system can emit. Every
 * validator in this directory emits one of these, so this list is the
 * source of truth and lives beside the validators that produce it.
 *
 * A rendering layer that wants to translate these keys constrains its own
 * translation namespace against this union (see Structure's
 * `SchemaValidation` block, which is declared as
 * `Record<SchemaValidationMessageIdentifierType, ...>`). That direction
 * matters: the schema core has no idea a translation system exists, and a
 * renderer that forgets a key fails to compile in the renderer, not here.
 * Adding a validator means adding its identifier here first; every
 * downstream namespace then fails until it registers copy for it.
 *
 * Identifiers are scoped per schema family (`number*`, `string*`, `array*`,
 * `date*`, `file*`) where the same conceptual validator behaves differently
 * by type, since `numberMinimum` and `dateMinimum` want different copy.
 */
export type SchemaValidationMessageIdentifierType =
    // Common (BaseSchema)
    | 'required'
    | 'invalidType'
    | 'is'
    | 'not'
    | 'in'
    | 'notIn'
    | 'satisfies'
    // Number (NumberSchema)
    | 'numberMinimum'
    | 'numberMaximum'
    | 'integer'
    | 'positive'
    | 'negative'
    // String length (StringSchema)
    | 'stringMinimumLength'
    | 'stringMaximumLength'
    // String content (StringSchema)
    | 'emailAddress'
    | 'username'
    | 'currentUsername'
    | 'passwordUppercase'
    | 'passwordNumber'
    | 'passwordSpecial'
    | 'stringNotEmpty'
    // Remote uniqueness checks, emitted by whichever async validator a host
    // application attaches through `BaseSchema.addAsyncValidator`. The schema
    // core never performs the lookup, it only reserves the vocabulary so a
    // renderer can register copy for the outcomes.
    | 'available'
    | 'taken'
    | 'forbidden'
    | 'invalid'
    | 'uniquenessCheckFailed'
    // Boolean (BooleanSchema)
    | 'isTrue'
    | 'isFalse'
    // Array (ArraySchema)
    | 'arrayMinimumLength'
    | 'arrayMaximumLength'
    | 'arrayExactLength'
    | 'arrayNotEmpty'
    // Date (DateSchema)
    | 'dateMinimum'
    | 'dateMaximum'
    | 'past'
    | 'future'
    // File (FileSchema)
    | 'mimeType'
    | 'maximumSizeInBytes'
    | 'minimumSizeInBytes';

/*
 * Type - RenderableValidationMessage
 * A caller-supplied message that some rendering layer knows how to display,
 * but the schema core deliberately does not.
 *
 * In a React host this is a `React.ReactElement` (e.g. `<Translation ... />`),
 * which resolves its own locale at render time. The schema core cannot name
 * that type without importing React, and it gains nothing by trying: it never
 * inspects the value, it only carries it from the validator call site to the
 * renderer. The renderer narrows it with a runtime guard it already owns
 * (`React.isValidElement`), so a compile-time `React.ReactElement` annotation
 * here would be decoration rather than a check.
 *
 * `object` is the honest width. A host renderable is always an object (a React
 * element is a plain object, and so is every other framework's element), and
 * the string form of a message is listed separately wherever a message is
 * accepted, so nothing a caller can legitimately pass falls outside it. It
 * still forces the renderer to narrow before use, which is the discipline we
 * want at that boundary.
 *
 * The width is load-bearing for the slot check. The message types below are
 * unions of this type with `TranslationTemplateType<TSlots>`, and a union with
 * `unknown` collapses to `unknown`, which silently accepted a template with a
 * misspelled slot. A bare `object` is not enough either, because a branded
 * template is an intersection whose brand member is itself an object. So the
 * type is an object that is not a translation template: a template whose slots
 * do not fit the validator matches neither arm and fails to compile, which is
 * the guarantee the validator signatures advertise.
 */
export type RenderableValidationMessageType = NonTranslationTemplateObjectType;

// Type - Validator
// A validator function that can be sync or async and returns validation results
export type ValidatorType = (
    value: unknown,
    path: string[],
) => Promise<Partial<SchemaValidationResultInterface>> | Partial<SchemaValidationResultInterface>;

/*
 * Interface - ValidationResult
 * What a validator emits for a single error or success. The shape is
 * minimal on purpose: the validator owns the message (default English or a
 * caller-supplied translation), and `parameters` carries everything the
 * renderer needs to interpolate `{placeholder}` slots into that message.
 * There is no separate translation key — i18n happens at the call site
 * when the developer passes an already-translated string. The renderer
 * stays dumb: format `message` against `parameters`, render.
 */
export interface ValidationResultInterface {
    // Path to the field, e.g. ['user', 'email'] for nested.user.email.
    path: string[];

    // Validator identity. Constrained to the union of registered
    // SchemaValidation translation keys, so the compiler enforces "every
    // validator emission has a translation entry." A new validator can't
    // ship without translations across all locale files.
    identifier: SchemaValidationMessageIdentifierType;

    /*
     * Caller-supplied override. When set, the renderer uses this verbatim
     * (still interpolating `{placeholder}` slots from `parameters`) and
     * skips the SchemaValidation translation lookup. Two shapes accepted:
     *
     *   - A string (presumed already-localized at the call site, e.g.
     *     `notIn([25], toolsTranslations.SchemaErrors.portBlocked)`).
     *     Captured at schema-construction time, so the locale at that
     *     moment is the locale forever for that validator instance.
     *
     *   - A renderable message the host framework understands (in a React
     *     host, an element such as `<Translation source={ToolsTranslations}
     *     select={(translations) => translations.SchemaErrors.portBlocked} />`).
     *     The element is just a description; the framework instantiates and
     *     renders it fresh each time the renderer mounts it, so the live
     *     locale is read at *render* time. This is the path that
     *     survives mid-form locale switches without remounting the schema.
     *     The schema core never inspects this value, it only carries it.
     *
     * When absent, the renderer looks up its own translation for
     * `identifier` and interpolates parameters into that template.
     */
    message?: string | RenderableValidationMessageType;

    // Parameters the validator naturally exposes for interpolation.
    // Shape is stable per validator and documented at the validator's
    // method definition. The renderer always interpolates these into
    // whichever template wins (override or translation).
    parameters: Record<string, unknown>;
}

/*
 * Type - ValidatorMessageOverrides
 * Caller-supplied message overrides for a single validator. Both fields are
 * optional — most call sites only care about the error path, so passing a
 * bare string to a validator (the equivalent of `{ errorMessage: '...' }`)
 * is the ergonomic shorthand. Use the object form when you want to localize
 * the success affirmation as well, e.g. when rendering progressive password-
 * strength feedback. Each validator normalizes the input into this shape
 * internally so the rest of the validator code can read both fields off
 * one place.
 *
 * Generic TSlots is the validator's emitted parameter slot union (e.g.
 * `'value' | 'forbiddenValues'` for notIn). When a caller passes a
 * TranslationTemplate (annotated in a translation type file), TS checks
 * the template's slots against TSlots — typos fail to compile. Plain
 * string templates pass through (no slot info to check). Callers can also
 * pass a host-framework renderable (in React, an element such as
 * `<Translation source={...} select={...} />`) for live locale resolution —
 * the element is rendered by the message resolver fresh each time, so locale
 * switches survive without remounting the schema. Slot-checking on those
 * elements happens inside `<Translation>` itself, not at the validator
 * boundary, which is why the schema core does not need to name their type.
 */
export interface ValidatorMessageOverridesInterface<TSlots extends string = string> {
    // Override for the failure-path message. Either a translated string
    // captured at schema-construction time, or a host renderable that
    // resolves the translation at render time.
    errorMessage?: TranslationTemplateType<TSlots> | RenderableValidationMessageType;
    // Override for the success-path message. Same shape as `errorMessage`.
    // Most forms don't render success messages and can leave this unset.
    successMessage?: TranslationTemplateType<TSlots> | RenderableValidationMessageType;
}

/*
 * Type - ValidatorMessageOverridesArgument
 * What every validator accepts as its message-override argument: a bare
 * template string, a host renderable, or the full object form for both
 * error and success messages.
 *
 * The object form is listed first so TypeScript's excess-property checking
 * still fires on object literals: `{ errorMessage }` matches the interface
 * before it falls through to the renderable branch.
 */
export type ValidatorMessageOverridesArgumentType<TSlots extends string = string> =
    TranslationTemplateType<TSlots> | ValidatorMessageOverridesInterface<TSlots> | RenderableValidationMessageType;

/*
 * Function - normalizeValidatorMessageOverrides
 * Folds the bare-string and bare-renderable ergonomic shorthands into
 * the object form so the rest of the validator only has to read
 * `errorMessage` and `successMessage`. The object form is identified
 * structurally by the presence of `errorMessage` or `successMessage`
 * keys; everything else (a string, or a host renderable such as a React
 * element) is treated as a bare errorMessage shorthand. Detection runs as
 * a shape check precisely so the schema core stays framework-agnostic and
 * never needs to ask a framework whether a value is one of its elements.
 */
export function normalizeValidatorMessageOverrides<TSlots extends string = string>(
    overrides?: ValidatorMessageOverridesArgumentType<TSlots>,
): ValidatorMessageOverridesInterface<TSlots> {
    if(overrides === undefined) {
        return {};
    }
    if(typeof overrides === 'string') {
        return { errorMessage: overrides };
    }
    if(
        typeof overrides === 'object' &&
        overrides !== null &&
        ('errorMessage' in overrides || 'successMessage' in overrides)
    ) {
        return overrides as ValidatorMessageOverridesInterface<TSlots>;
    }
    // Anything else (host renderables, future bare-value shapes) is the
    // bare-errorMessage shorthand.
    return { errorMessage: overrides as ValidatorMessageOverridesInterface<TSlots>['errorMessage'] };
}

// Interface - SchemaValidationResult
// Complete validation result containing the validated value, validity status, and all errors/successes
export interface SchemaValidationResultInterface<T = unknown> {
    // Whether the validation passed (true) or failed (false)
    valid: boolean;
    // The validated/parsed value
    value: T;
    // All validation errors (empty array if valid)
    errors: ValidationResultInterface[];
    // All validation successes (useful for progressive validation UX)
    successes: ValidationResultInterface[];
}

/*
 * ============================================================================
 * Type helpers — extract runtime type information from schema instances
 * ============================================================================
 * Pure type-level operations that compose naturally in generics.
 * SchemaOutput<typeof s> is what the schema produces after validation (the common case).
 * SchemaInput<typeof s> is what it accepts before parsing (useful when parse transforms).
 *
 * Usage:
 *   const userSchema = Schema.object({ email: Schema.string(), age: Schema.number() });
 *   type User = SchemaOutput<typeof userSchema>;  // { email: string; age: number }
 *
 *   function validate<S extends BaseSchema>(s: S, value: SchemaOutput<S>) { ... }
 */

export type SchemaOutputType<S> = S extends BaseSchema<unknown, infer Output> ? Output : never;
export type SchemaInputType<S> = S extends BaseSchema<infer Input, unknown> ? Input : never;

// Schema - Main Namespace Export
// The primary API for defining validation schemas
export const Schema = {
    // Primitive types
    string: function(): StringSchema {
        return new StringSchema();
    },

    number: function(): NumberSchema {
        return new NumberSchema();
    },

    boolean: function(): BooleanSchema {
        return new BooleanSchema();
    },

    // Complex types
    array: function<T>(itemSchema: BaseSchema<T>): ArraySchema<T> {
        return new ArraySchema(itemSchema);
    },

    object: function<T extends ObjectShapeType>(shape: T): ObjectSchema<T> {
        return new ObjectSchema(shape);
    },

    date: function(): DateSchema {
        return new DateSchema();
    },

    // Special types
    file: function(): FileSchema {
        return new FileSchema();
    },

    // Utility functions — flag a schema as optional/nullable; returns the same schema
    // instance so subclass-specific methods remain chainable afterwards.
    optional: function<S extends BaseSchema>(schemaInstance: S): S {
        return schemaInstance.optional();
    },

    nullable: function<S extends BaseSchema>(schemaInstance: S): S {
        return schemaInstance.nullable();
    },
};
