/*
 * A `YYYY-MM-DD` date as a query language without bound parameters takes it.
 *
 * SQL through pscale shell, Google Ads Query Language (GAQL) and the QuickBooks query language all write a date between single
 * quotes in the statement text. QueryDateType cannot hold a quote, and queryDateFromString is the one
 * path a string comes through to get it, so a quote typed into a date flag cannot end the string it
 * lands in.
 */

// Dependencies - Nexus
import { encodeJson } from '@nexus/source/serialization/Json';

// Type - QueryDate
export type QueryDateType = `${number}-${number}-${number}`;

// Narrow a date string to QueryDateType, refusing anything but digit groups split by dashes.
export function queryDateFromString(value: string): QueryDateType {
    if(!/^\d+-\d+-\d+$/.test(value)) {
        throw new Error(`Query date must be YYYY-MM-DD, got: ${encodeJson(value)}`);
    }
    return value as QueryDateType;
}
