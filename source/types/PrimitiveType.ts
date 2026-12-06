/*
 * The system's primitive types as constructors (String, Number, Boolean, BigInt, Symbol and Date): which
 * constructor is one, and how a value is made into one.
 */

// Dependencies - Nexus
import type { ConstructorType } from '@nexus/source/types/Constructor';

/**
 * Determines whether a constructor is a system primitive type or not.
 *
 * @param classType The constructor to check.
 */
export function isPrimitiveType(classType: ConstructorType): boolean {
    switch(classType.name) {
        case 'String':
        case 'Number':
        case 'Boolean':
        case 'BigInt':
        case 'Symbol':
        case 'Date':
            return true;
        default:
            return false;
    }
}

/**
 * Creates a primitive type value from a constructor and a value.
 *
 * @param classType The constructor of the primitive type.
 * @param value The value to convert to the primitive type.
 */
export function primitiveTypeCreate(classType: ConstructorType, value: unknown): unknown {
    switch(classType.name) {
        case 'String':
            return String(value);
        case 'Number':
            return Number(value);
        case 'Boolean':
            return Boolean(value);
        case 'BigInt': {
            if(
                typeof value !== 'string' &&
                typeof value !== 'number' &&
                typeof value !== 'bigint' &&
                typeof value !== 'boolean'
            ) {
                throw new TypeError(`BigInt value must be a string or number, got ${typeof value}`);
            }
            return BigInt(value);
        }
        case 'Symbol': {
            if(typeof value !== 'string' && typeof value !== 'number') {
                throw new TypeError(`Symbol value must be a string or symbol, got ${typeof value}`);
            }
            return Symbol(value);
        }
        case 'Date': {
            if(typeof value !== 'string' && !(value instanceof Date)) {
                throw new TypeError(`Date value must be a string or Date object, got ${typeof value}`);
            }
            return new Date(value);
        }
        default:
            throw new TypeError(`Unsupported primitive type: ${classType.name}`);
    }
}
