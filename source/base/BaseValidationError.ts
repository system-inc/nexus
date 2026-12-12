// The data a Base validation error carries, as JSON. No DOM, no framework, no transport assumptions.

// Dependencies - Nexus
import { BaseErrorIdentifierKeys } from '@nexus/source/base/BaseErrorIdentifiers';
import { isErrorData } from '@nexus/source/errors/ErrorData';
import type { ErrorDataInterface } from '@nexus/source/errors/ErrorData';
import type { JsonObjectInterface, JsonType } from '@nexus/source/serialization/JsonTypes';

// Interface - BaseValidationErrorConstraintInterface
export interface BaseValidationErrorConstraintInterface {
    isUnique?: boolean;
    [constraintKey: string]: JsonType | undefined;
}

// Interface - BaseValidationErrorDataInterface
// A validation error as JSON, since it travels inside an error's JSON extensions
export interface BaseValidationErrorDataInterface extends JsonObjectInterface {
    // Object that was validated (optional).
    target?: string;

    // Object's property that haven't pass validation.
    property: string;

    // Value that haven't pass a validation (optional).
    value?: JsonType;

    // Constraints that failed validation with error messages.
    constraints?: BaseValidationErrorConstraintInterface;

    // Contains all nested validation errors of the property.
    children?: BaseValidationErrorDataInterface[];
}

// Interface - BaseArgumentValidationErrorDataInterface
// A JSON-serializable representation of an argument validation error
export interface BaseArgumentValidationErrorDataInterface extends ErrorDataInterface {
    readonly identifier: 'ArgumentValidationFailed';
    readonly extensions: JsonObjectInterface & {
        readonly validationErrors: readonly Readonly<BaseValidationErrorDataInterface>[];
    };
}

/*
 * There is deliberately no union of every error data shape here, and no guard
 * over it. Such a union has to name every module that narrows the base shape,
 * which points the dependency the wrong way: the framework would import from
 * the modules built on it, and adding a module would mean editing base. A
 * caller that needs a specific shape reaches for that module's own guard.
 */

// Type Guard - isBaseArgumentValidationErrorData
// Determines if the given error data is a BaseArgumentValidationErrorData
export function isBaseArgumentValidationErrorData(error: unknown): error is BaseArgumentValidationErrorDataInterface {
    if(!isErrorData(error)) {
        return false;
    }
    const argumentError = error as BaseArgumentValidationErrorDataInterface;
    return (
        argumentError.identifier === BaseErrorIdentifierKeys.ArgumentValidationFailed &&
        typeof argumentError.extensions === 'object' &&
        argumentError.extensions !== null &&
        'validationErrors' in argumentError.extensions &&
        Array.isArray(argumentError.extensions.validationErrors)
    );
}
