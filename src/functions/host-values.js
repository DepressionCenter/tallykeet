// This file is part of Tallykeet
// src/functions/host-values.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Gives values to a function of the host, and checks the values that it returns.
// Notes: See README file for documentation and full license information.
//
// Copyright © 2026-2027 The Regents of the University of Michigan
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.


// Inside the engine a value has the form that valueAt in src/exec/vectors.js describes: a
// date is a count of days, and a timestamp is a count of microseconds. The code of a host
// sees the form that a result has: text for a date, and a JavaScript Date for an instant.
// Nothing that such code returns is trusted. Each value is checked against its declared type.

import { microsOfDate, readDate, readTime } from '../core/calendar.js';
import { hostConverterOf, readTimestamp } from '../core/conversions.js';
import { internalError } from '../core/errors.js';
import { MAX_EXACT_BIGINT, MAX_INTEGER, MIN_INTEGER } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';

/** @typedef {import('../core/types.js').SqlType} SqlType */

/**
 * A value inside the engine. NULL is null.
 * @typedef {number|string|boolean|null} EngineValue
 */

// The types that a function of the host can take and return, each with the values that it can return, for error messages.
/** @type {ReadonlyMap<string, string>} */
export const HOST_FORMS = new Map([
    [SQL_TYPES.BOOLEAN, 'true or false'],
    [SQL_TYPES.INTEGER, 'a whole number from -2147483648 to 2147483647'],
    [SQL_TYPES.BIGINT, 'a whole number of at most 9007199254740991 in size'],
    [SQL_TYPES.DOUBLE, 'a number'],
    [SQL_TYPES.TEXT, 'a text'],
    [SQL_TYPES.DATE, 'a text such as 2026-12-31'],
    [SQL_TYPES.TIME, 'a text such as 14:30:00'],
    [SQL_TYPES.TIMESTAMP, 'a text such as 2026-12-31 14:30:00, without an offset'],
    [SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE, 'a JavaScript Date from the years 1 to 9999']
]);

/**
 * Finds how a value of a type is given to a function of the host.
 * @param {SqlType} type
 * @returns {((value: any) => unknown)|null} Null for a type whose values are given as they are.
 */
export function hostArgumentOf(type) {
    // A BOOLEAN outside a vector is true or false already.
    return type.name === SQL_TYPES.BOOLEAN ? null : hostConverterOf(type);
}

/**
 * Reads a whole number.
 * @param {unknown} value
 * @param {number} lowest
 * @param {number} highest
 * @returns {number|undefined} The number, with zero in place of negative zero, or undefined when the value is not one in the range.
 */
function readWhole(value, lowest, highest) {
    if (typeof value === 'bigint') {
        return value >= lowest && value <= highest ? Number(value) : undefined;
    }
    return typeof value === 'number' && Number.isInteger(value) && value >= lowest && value <= highest ? value + 0 : undefined;
}

/**
 * Finds the check of a value that a function of the host returns.
 * @param {SqlType} type The declared type, which is one of HOST_FORMS.
 * @returns {(value: unknown) => EngineValue|undefined} Returns the value as the engine holds it, null for null and
 *     undefined, and undefined for a value that does not fit the type. It runs no code of the value.
 */
export function resultReaderOf(type) {
    /** @type {(value: unknown) => EngineValue|undefined} */
    let read;
    switch (type.name) {
        case SQL_TYPES.BOOLEAN:
            read = (value) => (typeof value === 'boolean' ? value : undefined);
            break;
        case SQL_TYPES.INTEGER:
            read = (value) => readWhole(value, MIN_INTEGER, MAX_INTEGER);
            break;
        case SQL_TYPES.BIGINT:
            read = (value) => readWhole(value, -MAX_EXACT_BIGINT, MAX_EXACT_BIGINT);
            break;
        case SQL_TYPES.DOUBLE:
            // NaN and the infinities are values of the type DOUBLE.
            read = (value) => (typeof value === 'number' ? value : readWhole(value, -MAX_EXACT_BIGINT, MAX_EXACT_BIGINT));
            break;
        case SQL_TYPES.TEXT:
            read = (value) => (typeof value === 'string' ? value : undefined);
            break;
        case SQL_TYPES.DATE:
            read = (value) => (typeof value === 'string' ? readDate(value) : undefined);
            break;
        case SQL_TYPES.TIME:
            read = (value) => (typeof value === 'string' ? readTime(value) : undefined);
            break;
        case SQL_TYPES.TIMESTAMP:
            read = (value) => (typeof value === 'string' ? readTimestamp(value) : undefined);
            break;
        case SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE:
            read = (value) => (typeof value === 'object' && value !== null ? microsOfDate(value) ?? undefined : undefined);
            break;
        default:
            throw internalError(`No function of the host can return the type ${type.name}.`);
    }
    return (value) => (value === null || value === undefined ? null : read(value));
}
