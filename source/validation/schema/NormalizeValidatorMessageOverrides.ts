// Dependencies - Nexus
import type {
    ValidatorMessageOverridesArgumentType,
    ValidatorMessageOverridesInterface,
} from '@nexus/source/validation/schema/Schema';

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
 *
 * It lives apart from Schema.ts because BaseSchema and every concrete schema
 * call it, and Schema.ts imports those schema classes. Keeping it there made
 * BaseSchema import Schema.ts at load, closing a cycle through each schema.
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
