// Dependencies - Nexus
import type {
    NonTranslationTemplateObjectType,
    TranslationTemplateType,
} from '@nexus/source/localization/types/TranslationTemplate';
import type { GuardLiteralType, GuardType } from '@nexus/source/validation/Guard';
import { ArraySchema } from '@nexus/source/validation/schema/ArraySchema';
import type { BaseSchema } from '@nexus/source/validation/schema/BaseSchema';
import { BooleanSchema } from '@nexus/source/validation/schema/BooleanSchema';
import { CustomSchema } from '@nexus/source/validation/schema/CustomSchema';
import { DateSchema } from '@nexus/source/validation/schema/DateSchema';
import { FileSchema } from '@nexus/source/validation/schema/FileSchema';
import { LiteralSchema } from '@nexus/source/validation/schema/LiteralSchema';
import { NumberSchema } from '@nexus/source/validation/schema/NumberSchema';
import { ObjectSchema, type ObjectShapeType } from '@nexus/source/validation/schema/ObjectSchema';
import { RecordSchema } from '@nexus/source/validation/schema/RecordSchema';
import { StringSchema } from '@nexus/source/validation/schema/StringSchema';
import { UnionSchema } from '@nexus/source/validation/schema/UnionSchema';
import { UnknownSchema } from '@nexus/source/validation/schema/UnknownSchema';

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
    // application attaches through `BaseSchema.addAsynchronousValidator`. The schema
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
 * Schema - Main Namespace Export
 * The primary API for defining validation schemas. A schema is the shape's one declaration: take its type with
 * `SchemaOutputType<typeof schema>` (from BaseSchema), check a value with `schema.check(value)`, and validate a
 * form field with `schema.validate(value)`.
 *
 * @example
 * export const RedditApiErrorResponseSchema = Schema.object({
 *     error: Schema.union(Schema.number(), Schema.string()),
 *     message: Schema.string(),
 * }).partial();
 * export type RedditApiErrorResponseType = SchemaOutputType<typeof RedditApiErrorResponseSchema>;
 */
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

    // Exactly one of the given values, typed as their union
    literal: function<const TValues extends readonly GuardLiteralType[]>(...values: TValues): LiteralSchema<TValues> {
        return new LiteralSchema(values);
    },

    // Any value at all, typed unknown, for a field carried without being read
    unknown: function(): UnknownSchema {
        return new UnknownSchema();
    },

    // A value only a guard of its own can recognize, typed as the guard narrows: Schema.custom(isSqliteBlob, 'blob')
    custom: function<TValue>(guard: GuardType<TValue>, typeName?: string): CustomSchema<TValue> {
        return new CustomSchema(guard, typeName);
    },

    // Complex types
    array: function<TItemSchema extends BaseSchema<unknown>>(itemSchema: TItemSchema): ArraySchema<TItemSchema> {
        return new ArraySchema(itemSchema);
    },

    object: function<T extends ObjectShapeType>(shape: T): ObjectSchema<T> {
        return new ObjectSchema(shape);
    },

    // An object used as a map: any string keys, every value passing one schema
    record: function<TValueSchema extends BaseSchema<unknown>>(valueSchema: TValueSchema): RecordSchema<TValueSchema> {
        return new RecordSchema(valueSchema);
    },

    // A value passing any one of the given schemas, typed as the union of theirs
    union: function<const TMembers extends readonly BaseSchema<unknown>[]>(
        ...members: TMembers
    ): UnionSchema<TMembers> {
        return new UnionSchema(members);
    },

    date: function(): DateSchema {
        return new DateSchema();
    },

    // Special types
    file: function(): FileSchema {
        return new FileSchema();
    },
};
