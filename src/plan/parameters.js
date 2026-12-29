// This file is part of Tallykeet
// src/plan/parameters.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Checks the values that a caller passes for the parameters of a statement and gives each one an SQL type.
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

import { microsOfDate } from '../core/calendar.js';
import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { suggestNames } from '../core/names.js';
import { BIGINT, BOOLEAN, DOUBLE, INTEGER, MAX_EXACT_BIGINT, MAX_INTEGER, MIN_INTEGER, NULL_TYPE, TEXT, TIMESTAMP_WITH_TIME_ZONE } from '../core/type-rules.js';

/** @typedef {import('./bound.js').BoundConstant} BoundConstant */

/**
 * @param {string} message A full sentence that holds no value.
 * @param {string} [suggestion]
 * @param {unknown} [cause]
 * @returns {TallykeetError}
 */
function invalid(message, suggestion, cause) {
    return new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, message, { suggestion, cause });
}

/**
 * Writes the key of a parameter for a message.
 * @param {number|string} key
 * @returns {string} Such as "parameter 2" or 'parameter "site"'.
 */
function labelOf(key) {
    return typeof key === 'number' ? `parameter ${key}` : `parameter "${key}"`;
}

/**
 * Gives a JavaScript value the SQL type that a column of such values gets when a table is registered.
 * @param {number|string} key The key of the parameter.
 * @param {unknown} value
 * @returns {BoundConstant}
 * @throws {TallykeetError} For a value that has no SQL type yet. The message names the parameter and never the value.
 */
function constantOf(key, value) {
    const constant = (/** @type {number|string|boolean|null} */ held, /** @type {import('../core/types.js').SqlType} */ type) =>
        /** @type {BoundConstant} */ ({ kind: 'constant', value: held, type, parameter: key });
    if (value === null) {
        return constant(null, NULL_TYPE);
    }
    switch (typeof value) {
        case 'undefined':
            throw invalid(`The value of ${labelOf(key)} is undefined.`, 'Pass null when you mean NULL.');
        case 'boolean':
            return constant(value, BOOLEAN);
        case 'string':
            return constant(value, TEXT);
        case 'number':
            // Negative zero is a DOUBLE, because a whole number has no such value.
            if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
                return constant(value, DOUBLE);
            }
            return constant(value, value >= MIN_INTEGER && value <= MAX_INTEGER ? INTEGER : BIGINT);
        case 'bigint':
            if (value > MAX_EXACT_BIGINT || value < -MAX_EXACT_BIGINT) {
                throw notImplemented(`use a whole number above ${MAX_EXACT_BIGINT} as the value of ${labelOf(key)}`);
            }
            return constant(Number(value), value >= MIN_INTEGER && value <= MAX_INTEGER ? INTEGER : BIGINT);
        case 'object': {
            const instant = microsOfDate(value);
            if (instant === null) {
                throw invalid(`The value of ${labelOf(key)} is a JavaScript Date that is not valid or lies outside the years 1 to 9999.`, 'Pass null when there is no date.');
            }
            if (instant !== undefined) {
                return constant(instant, TIMESTAMP_WITH_TIME_ZONE);
            }
            const kind = readSafely(() => (Array.isArray(value) ? 'a list' : 'an object'));
            throw notImplemented(`use ${kind} as the value of ${labelOf(key)}`,
                { suggestion: kind === 'a list' ? 'Write one parameter for each item of the list, such as IN (?, ?, ?).' : undefined });
        }
        default:
            throw invalid(`The value of ${labelOf(key)} is a function or a symbol, which is no SQL value.`);
    }
}

/**
 * Runs a step that reads an object of the host. The object can be a Proxy or have a getter, and the
 * message of an error that such code throws can hold a value, so the error is kept only as the cause.
 * @template Result
 * @param {() => Result} read
 * @returns {Result}
 * @throws {TallykeetError} With the code INVALID_ARGUMENT when the step throws.
 */
function readSafely(read) {
    try {
        return read();
    } catch (error) {
        throw invalid('Reading the values of the parameters failed, because the object that holds them threw an error.', undefined, error);
    }
}

/**
 * Pairs the parameters of a statement with the values that the caller passed.
 *
 * A list has to hold exactly as many values as the statement uses, because a value too many or too
 * few usually means that every later value stands for the wrong parameter. An object may hold more
 * names than the statement uses. Only the object's own keys count.
 * @param {import('../sql/syntax.js').ParameterList} parameters The parameters of the statement.
 * @param {unknown} values The values: an array, an object, or nothing.
 * @returns {Map<number|string, BoundConstant>} The value of each parameter, by its key.
 * @throws {TallykeetError} With the code INVALID_ARGUMENT when a value is missing or the values have the wrong form,
 *     and NOT_IMPLEMENTED for a kind of value that the engine cannot compute with yet. No message holds a value.
 */
export function bindParameters(parameters, values) {
    const given = values === undefined ? null : values;
    if (given !== null && typeof given !== 'object') {
        throw invalid('The parameters of a statement must be an array or an object.');
    }
    const { style, keys } = parameters;
    const isList = readSafely(() => Array.isArray(given));
    if (style === 'name') {
        if (given === null || isList) {
            throw invalid('The statement has parameters with names, so their values must be in an object.', `Pass an object with these keys: ${keys.join(', ')}.`);
        }
        const record = /** @type {Record<string, unknown>} */ (given);
        return new Map(keys.map((key) => {
            const found = readSafely(() => (Object.prototype.hasOwnProperty.call(record, key) ? { value: record[key] } : null));
            if (found === null) {
                throw invalid(`The statement has the ${labelOf(key)}, and the object with the values has no such key.`,
                    suggestNames(String(key), readSafely(() => Object.keys(record))));
            }
            return [key, constantOf(key, found.value)];
        }));
    }
    const count = keys.reduce((/** @type {number} */ highest, key) => Math.max(highest, Number(key)), 0);
    const countText = `${count} ${count === 1 ? 'parameter' : 'parameters'}`;
    if (!isList) {
        if (count > 0) {
            throw invalid(`The statement has ${countText}, and the call gave no array of values.`, 'Pass the values in an array, in the order of the parameters.');
        }
        return new Map();
    }
    const list = /** @type {ReadonlyArray<unknown>} */ (given);
    const length = readSafely(() => list.length);
    if (length !== count) {
        throw invalid(`The statement has ${countText}, and the array holds ${length} ${length === 1 ? 'value' : 'values'}.`, 'Pass one value for each parameter.');
    }
    return new Map(keys.map((key) => [key, constantOf(key, readSafely(() => list[Number(key) - 1]))]));
}
