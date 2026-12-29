// This file is part of Tallykeet
// src/core/type-rules.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Holds the rules that decide which SQL types fit together and how each type is stored.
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


import { ERROR_CODES, notImplemented, TallykeetError } from './errors.js';
import { MAX_DECIMAL_PRECISION, MAX_FLOAT_DECIMAL_PRECISION, SQL_TYPES } from './types.js';

/** @typedef {import('./types.js').SqlType} SqlType */

// One shared object for each type that has no parameters.
export const BOOLEAN = Object.freeze({ name: SQL_TYPES.BOOLEAN });
export const INTEGER = Object.freeze({ name: SQL_TYPES.INTEGER });
export const BIGINT = Object.freeze({ name: SQL_TYPES.BIGINT });
export const DOUBLE = Object.freeze({ name: SQL_TYPES.DOUBLE });
export const TEXT = Object.freeze({ name: SQL_TYPES.TEXT });
export const DATE = Object.freeze({ name: SQL_TYPES.DATE });
export const TIME = Object.freeze({ name: SQL_TYPES.TIME });
export const TIMESTAMP = Object.freeze({ name: SQL_TYPES.TIMESTAMP });
export const TIMESTAMP_WITH_TIME_ZONE = Object.freeze({ name: SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE });
export const INTERVAL = Object.freeze({ name: SQL_TYPES.INTERVAL });
export const NULL_TYPE = Object.freeze({ name: SQL_TYPES.NULL });

// The largest and smallest values of an INTEGER.
export const MAX_INTEGER = 2147483647;
export const MIN_INTEGER = -2147483648;

// A BIGINT is held in a 64-bit float, which is exact up to this size. A larger value
// needs the wider storage of decision 0001, which the engine does not have yet.
export const MAX_EXACT_BIGINT = Number.MAX_SAFE_INTEGER;

// The numeric types from the narrowest to the widest. A narrower value becomes a wider one without a cast.
/** @type {ReadonlyArray<string>} */
const NUMERIC_ORDER = Object.freeze([SQL_TYPES.INTEGER, SQL_TYPES.BIGINT, SQL_TYPES.DECIMAL, SQL_TYPES.DOUBLE]);

// The digits that a whole number can have when it stands next to a DECIMAL.
/** @type {ReadonlyMap<string, number>} */
const WHOLE_NUMBER_DIGITS = new Map([[SQL_TYPES.INTEGER, 10], [SQL_TYPES.BIGINT, 16]]);

// The types that name a point in time, from the narrowest to the widest. A date stands for its midnight,
// and a timestamp stands for the instant at which the clocks of the session show it. A TIME names no day,
// so it is not in the list.
/** @type {ReadonlyArray<string>} */
const POINT_IN_TIME_ORDER = Object.freeze([SQL_TYPES.DATE, SQL_TYPES.TIMESTAMP, SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE]);

/** @type {Map<string, SqlType>} */
const TYPES_BY_NAME = new Map([BOOLEAN, INTEGER, BIGINT, DOUBLE, TEXT, DATE, TIME, TIMESTAMP, TIMESTAMP_WITH_TIME_ZONE, INTERVAL, NULL_TYPE].map((type) => [type.name, type]));

/**
 * Finds the shared object of a type name that the engine can compute with.
 * @param {string} name A name from SQL_TYPES.
 * @param {import('./errors.js').ErrorDetails} [details] Details for the error.
 * @returns {SqlType}
 * @throws {import('./errors.js').TallykeetError} With the code NOT_IMPLEMENTED for a type that has no storage yet.
 */
export function typeNamed(name, details) {
    const type = TYPES_BY_NAME.get(name);
    if (type === undefined) {
        throw notImplemented(`compute with the type ${name}`, details);
    }
    return type;
}

/**
 * Creates the type DECIMAL with its number of digits.
 * @param {number} precision Digits in all.
 * @param {number} scale Digits after the decimal point.
 * @param {import('./errors.js').ErrorDetails} [details] Details for an error.
 * @returns {SqlType}
 * @throws {TallykeetError} With the code PARSE_ERROR for digits that no DECIMAL has, and NOT_IMPLEMENTED for more digits than the engine can store yet.
 */
export function decimalType(precision, scale, details) {
    if (precision < 1 || precision > MAX_DECIMAL_PRECISION || scale > precision) {
        throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `A DECIMAL has 1 to ${MAX_DECIMAL_PRECISION} digits in all, and no more digits after the decimal point than in all.`,
            { suggestion: 'Write the digits in all first, as in DECIMAL(9, 2) for amounts up to 9999999.99.', ...details });
    }
    if (precision > MAX_FLOAT_DECIMAL_PRECISION) {
        throw notImplemented(`compute with a DECIMAL of more than ${MAX_FLOAT_DECIMAL_PRECISION} digits`, details);
    }
    return Object.freeze({ name: SQL_TYPES.DECIMAL, precision, scale });
}

/**
 * Writes a type with its parameters, such as "DECIMAL(9, 2)".
 * @param {SqlType} type
 * @returns {string}
 */
export function typeText(type) {
    return isDecimal(type) ? `${type.name}(${type.precision}, ${type.scale})` : type.name;
}

/**
 * @param {SqlType} type
 * @returns {boolean} True for DECIMAL.
 */
export function isDecimal(type) {
    return type.name === SQL_TYPES.DECIMAL;
}

/**
 * @param {SqlType} type
 * @returns {boolean} True for INTEGER, BIGINT, DECIMAL, and DOUBLE.
 */
export function isNumeric(type) {
    return NUMERIC_ORDER.includes(type.name);
}

/**
 * @param {SqlType} type
 * @returns {boolean} True for DATE, TIME, TIMESTAMP, and TIMESTAMP WITH TIME ZONE.
 */
export function isTemporal(type) {
    return type.name === SQL_TYPES.TIME || POINT_IN_TIME_ORDER.includes(type.name);
}

/**
 * @param {SqlType} type
 * @returns {boolean} True for the type of a NULL that nothing else gives a type.
 */
export function isNullType(type) {
    return type.name === SQL_TYPES.NULL;
}

/**
 * Finds the DECIMAL that holds the values of two types. It has as many digits on each side of the decimal point as the type that
 * has more of them there. When that is more than the engine can store, the digits before the point are fewer, and a value that
 * needs them is an error when it is converted.
 * @param {SqlType} left DECIMAL, INTEGER, or BIGINT.
 * @param {SqlType} right
 * @param {number} [more] Digits to add before the point, for a sum.
 * @returns {SqlType}
 */
export function commonDecimal(left, right, more = 0) {
    const [leftScale, rightScale] = [left.scale ?? 0, right.scale ?? 0];
    const [leftDigits, rightDigits] = [left, right].map((type) => type.precision ?? WHOLE_NUMBER_DIGITS.get(type.name) ?? 0);
    const scale = Math.max(leftScale, rightScale);
    return decimalType(Math.min(Math.max(leftDigits - leftScale, rightDigits - rightScale) + scale + more, MAX_FLOAT_DECIMAL_PRECISION), scale);
}

/**
 * Says whether the values of a type are held as the same numbers in a wider type, so that no value has to be converted.
 * @param {SqlType} from
 * @param {SqlType} to The type of from, or a wider one that commonType found.
 * @returns {boolean}
 */
export function sharesNumbers(from, to) {
    if (isDecimal(from) || isDecimal(to)) {
        return from.name === to.name && from.scale === to.scale;
    }
    return from.name === to.name || !isTemporal(to);
}

/**
 * Finds the one type that two values can both take without a cast in the statement.
 * Two numbers take the wider numeric type, where two DECIMAL types take one that has room for the digits of both. Two points in time take the wider of their types, and an untyped
 * NULL takes the type of the other value. A number and a text value have no common type.
 * @param {SqlType} left
 * @param {SqlType} right
 * @returns {SqlType|null} The common type, or null when there is none.
 */
export function commonType(left, right) {
    if (isNullType(left)) {
        return right;
    }
    if (isNullType(right)) {
        return left;
    }
    if ((isDecimal(left) || isDecimal(right)) && isNumeric(left) && isNumeric(right) && left.name !== SQL_TYPES.DOUBLE && right.name !== SQL_TYPES.DOUBLE) {
        return commonDecimal(left, right);
    }
    if (left.name === right.name) {
        return left;
    }
    for (const order of [NUMERIC_ORDER, POINT_IN_TIME_ORDER]) {
        const leftRank = order.indexOf(left.name);
        const rightRank = order.indexOf(right.name);
        if (leftRank >= 0 && rightRank >= 0) {
            return leftRank > rightRank ? left : right;
        }
    }
    return null;
}

/**
 * Measures how far a value's type is from the type a function takes.
 * @param {SqlType} from The type of the value.
 * @param {string} to The type name in the function's signature. ANY takes every type.
 * @returns {number} 0 for the same type, a small number for a wider type of the same family, and -1 when the value does not fit.
 */
export function wideningDistance(from, to) {
    if (from.name === to || to === SQL_TYPES.ANY || isNullType(from)) {
        return 0;
    }
    if (isDecimal(from)) {
        // A function that takes a DOUBLE would get the scaled whole number, and a value that is converted without notice can round differently.
        return -1;
    }
    const order = isNumeric(from) ? NUMERIC_ORDER : POINT_IN_TIME_ORDER;
    const fromRank = order.indexOf(from.name);
    const toRank = order.indexOf(to);
    return fromRank >= 0 && toRank > fromRank ? toRank - fromRank : -1;
}

/**
 * Says how a type is held in memory. See docs/decisions/0001-value-types.md.
 * @param {SqlType} type
 * @returns {import('./types.js').StorageKind}
 * @throws {import('./errors.js').TallykeetError} With the code NOT_IMPLEMENTED for a type that has no storage yet.
 */
export function storageOf(type) {
    switch (type.name) {
        case SQL_TYPES.BOOLEAN:
        case SQL_TYPES.NULL:
            return 'uint8';
        case SQL_TYPES.INTEGER:
        case SQL_TYPES.DATE:
            return 'int32';
        case SQL_TYPES.BIGINT:
        case SQL_TYPES.DOUBLE:
        case SQL_TYPES.DECIMAL:
        case SQL_TYPES.TIME:
        case SQL_TYPES.TIMESTAMP:
        case SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE:
            return 'float64';
        case SQL_TYPES.TEXT:
            return 'strings';
        case SQL_TYPES.INTERVAL:
            return 'interval';
        default:
            throw notImplemented(`compute with the type ${type.name}`);
    }
}
