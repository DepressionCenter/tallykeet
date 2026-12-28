// This file is part of Tallykeet
// src/core/type-rules.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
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


import { notImplemented } from './errors.js';
import { SQL_TYPES } from './types.js';

/** @typedef {import('./types.js').SqlType} SqlType */

// One shared object for each type that has no parameters.
export const BOOLEAN = Object.freeze({ name: SQL_TYPES.BOOLEAN });
export const INTEGER = Object.freeze({ name: SQL_TYPES.INTEGER });
export const BIGINT = Object.freeze({ name: SQL_TYPES.BIGINT });
export const DOUBLE = Object.freeze({ name: SQL_TYPES.DOUBLE });
export const TEXT = Object.freeze({ name: SQL_TYPES.TEXT });
export const NULL_TYPE = Object.freeze({ name: SQL_TYPES.NULL });

// The largest and smallest values of an INTEGER.
export const MAX_INTEGER = 2147483647;
export const MIN_INTEGER = -2147483648;

// A BIGINT is held in a 64-bit float, which is exact up to this size. A larger value
// needs the wider storage of decision 0001, which the engine does not have yet.
export const MAX_EXACT_BIGINT = Number.MAX_SAFE_INTEGER;

// The numeric types from the narrowest to the widest. A narrower value becomes a wider one without a cast.
/** @type {ReadonlyArray<string>} */
const NUMERIC_ORDER = Object.freeze([SQL_TYPES.INTEGER, SQL_TYPES.BIGINT, SQL_TYPES.DOUBLE]);

/** @type {Map<string, SqlType>} */
const TYPES_BY_NAME = new Map([BOOLEAN, INTEGER, BIGINT, DOUBLE, TEXT, NULL_TYPE].map((type) => [type.name, type]));

/**
 * Finds the shared object of a type name that the engine can compute with.
 * @param {string} name A name from SQL_TYPES.
 * @returns {SqlType}
 * @throws {import('./errors.js').TallykeetError} With the code NOT_IMPLEMENTED for a type that has no storage yet.
 */
export function typeNamed(name) {
    const type = TYPES_BY_NAME.get(name);
    if (type === undefined) {
        throw notImplemented(`compute with the type ${name}`);
    }
    return type;
}

/**
 * @param {SqlType} type
 * @returns {boolean} True for INTEGER, BIGINT, and DOUBLE.
 */
export function isNumeric(type) {
    return NUMERIC_ORDER.includes(type.name);
}

/**
 * @param {SqlType} type
 * @returns {boolean} True for the type of a NULL that nothing else gives a type.
 */
export function isNullType(type) {
    return type.name === SQL_TYPES.NULL;
}

/**
 * Finds the one type that two values can both take without a cast in the statement.
 * Two numbers take the wider numeric type, and an untyped NULL takes the type of the other value.
 * A number and a text value have no common type.
 * @param {SqlType} left
 * @param {SqlType} right
 * @returns {SqlType|null} The common type, or null when there is none.
 */
export function commonType(left, right) {
    if (isNullType(left)) {
        return right;
    }
    if (isNullType(right) || left.name === right.name) {
        return left;
    }
    if (isNumeric(left) && isNumeric(right)) {
        return NUMERIC_ORDER.indexOf(left.name) > NUMERIC_ORDER.indexOf(right.name) ? left : right;
    }
    return null;
}

/**
 * Measures how far a value's type is from the type a function takes.
 * @param {SqlType} from The type of the value.
 * @param {string} to The type name in the function's signature. ANY takes every type.
 * @returns {number} 0 for the same type, a small number for a wider numeric type, and -1 when the value does not fit.
 */
export function wideningDistance(from, to) {
    if (from.name === to || to === SQL_TYPES.ANY || isNullType(from)) {
        return 0;
    }
    const fromRank = NUMERIC_ORDER.indexOf(from.name);
    const toRank = NUMERIC_ORDER.indexOf(to);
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
            return 'int32';
        case SQL_TYPES.BIGINT:
        case SQL_TYPES.DOUBLE:
            return 'float64';
        case SQL_TYPES.TEXT:
            return 'strings';
        default:
            throw notImplemented(`compute with the type ${type.name}`);
    }
}
