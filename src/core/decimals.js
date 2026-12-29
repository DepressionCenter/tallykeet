// This file is part of Tallykeet
// src/core/decimals.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Reads, writes, and converts values of the type DECIMAL, which are held as scaled whole numbers.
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


// A value of the type DECIMAL(p, s) is held as the whole number that it gives when it is multiplied by 10 to the power s. The amount
// 12.50 of the type DECIMAL(9, 2) is held as 1250. Such a number has at most 15 digits here, so a 64-bit float holds it exactly, and
// so is every power of ten in this file. No function returns negative zero. Decision 0016 has the rules.

import { withoutSpaces } from './calendar.js';
import { MAX_INTEGER, MIN_INTEGER } from './type-rules.js';
import { MAX_FLOAT_DECIMAL_PRECISION, SQL_TYPES } from './types.js';

/** @typedef {import('./types.js').SqlType} SqlType */

// A sign, digits, and a decimal point with more digits. A digit has to stand on one side of the point at least.
const WRITTEN_NUMBER = /^([+-]?)(\d*)(?:\.(\d*))?$/;

/**
 * Says how many digits after the decimal point a type has.
 * @param {SqlType} type DECIMAL, INTEGER, or BIGINT.
 * @returns {number}
 */
const scaleOf = (type) => type.scale ?? 0;

/**
 * Finds the largest number that the array of a DECIMAL column can hold, which is a nine for each digit of its type.
 * @param {SqlType} type
 * @returns {number}
 */
export function largestDecimal(type) {
    return 10 ** /** @type {number} */ (type.precision) - 1;
}

/**
 * @param {number} value A scaled whole number.
 * @param {SqlType} type
 * @returns {number|undefined} The number, or undefined when it has more digits than the type.
 */
function fitted(value, type) {
    return Math.abs(value) <= largestDecimal(type) ? value : undefined;
}

/**
 * Reads the digits of a number that has a sign, digits, and a decimal point.
 * @param {string} written Text such as "-12.50", ".5", or "7.".
 * @returns {{digits: string, scale: number, negative: boolean}|undefined} The digits without zeros in front of the first digit before the
 *     point, and how many of them stand after the point. Undefined for a text of another form.
 */
function digitsOf(written) {
    const parts = WRITTEN_NUMBER.exec(written);
    const fraction = parts?.[3] ?? '';
    if (parts === null || parts[2].length + fraction.length === 0) {
        return undefined;
    }
    return { digits: parts[2].replace(/^0+/, '') + fraction, scale: fraction.length, negative: parts[1] === '-' };
}

/**
 * Reads a number that a statement writes with a decimal point. Every digit that it writes after the point belongs to its type, so 1.50 has the type DECIMAL(3, 2).
 * @param {string} written Digits and a decimal point.
 * @returns {{value: number, precision: number, scale: number}|undefined} Undefined for a number with more than 15 digits.
 */
export function readDecimalLiteral(written) {
    const read = digitsOf(written);
    if (read === undefined || read.digits.length > MAX_FLOAT_DECIMAL_PRECISION) {
        return undefined;
    }
    return { value: Number(read.digits), precision: Math.max(read.digits.length, 1), scale: read.scale };
}

/**
 * Reads a text as a DECIMAL. Spaces at both ends are left out.
 * @param {string} text
 * @param {SqlType} type
 * @returns {number|undefined} Undefined for a text that is no number, that has more digits than the type, or that has
 *     another digit than zero after the last place of the type.
 */
function decimalFromText(text, type) {
    const read = digitsOf(withoutSpaces(text));
    if (read === undefined) {
        return undefined;
    }
    const kept = read.digits.length - Math.max(read.scale - scaleOf(type), 0);
    if (/[1-9]/.test(read.digits.slice(kept))) {
        return undefined;
    }
    const digits = (read.digits.slice(0, kept) + '0'.repeat(Math.max(scaleOf(type) - read.scale, 0))).replace(/^0+/, '');
    if (digits.length > /** @type {number} */ (type.precision)) {
        return undefined;
    }
    const size = Number(digits);
    return read.negative && size !== 0 ? -size : size;
}

/**
 * Rounds a DOUBLE to a DECIMAL. The DOUBLE is first read as a number with 15 digits, which are the digits that a DOUBLE keeps for
 * certain. The value 1.005 is stored as a DOUBLE slightly below 1.005, and it still becomes 1.01. A value in the middle moves away from zero.
 * @param {number} value
 * @param {SqlType} type
 * @returns {number|undefined} Undefined for NaN, for an infinity, and for a number with too many digits before the decimal point.
 */
function decimalFromDouble(value, type) {
    if (!Number.isFinite(value)) {
        return undefined;
    }
    // Text such as "1.00500000000000e+0", with one digit before the point and 14 after it.
    const [written, exponent] = Math.abs(value).toExponential(MAX_FLOAT_DECIMAL_PRECISION - 1).split('e');
    const digits = Number(written.replace('.', ''));
    // The scaled number is the 15 digits times 10 to the power of this shift.
    const shift = Number(exponent) - (MAX_FLOAT_DECIMAL_PRECISION - 1) + scaleOf(type);
    if (digits === 0 || shift < -MAX_FLOAT_DECIMAL_PRECISION) {
        return 0;
    }
    if (shift > 0) {
        // The first of the 15 digits is not zero, so the number has at least 16 digits.
        return undefined;
    }
    const divisor = 10 ** -shift;
    const rest = digits % divisor;
    const size = (digits - rest) / divisor + (2 * rest >= divisor ? 1 : 0);
    return fitted(value < 0 && size !== 0 ? -size : size, type);
}

/**
 * Gives a scaled whole number another scale.
 * @param {number} value
 * @param {number} from The scale of the value.
 * @param {number} to
 * @returns {number|undefined} Undefined when a digit other than zero would be lost, and for a number that needs more than 15 digits.
 */
function rescaled(value, from, to) {
    if (to < from) {
        const divisor = 10 ** (from - to);
        return value % divisor === 0 ? value / divisor + 0 : undefined;
    }
    // A product with up to 15 digits is exact. A larger one can be rounded, and it never becomes smaller than the limit. Adding zero removes the sign of a zero.
    const product = value * 10 ** (to - from) + 0;
    return Math.abs(product) < 10 ** MAX_FLOAT_DECIMAL_PRECISION ? product : undefined;
}

/**
 * Writes a DECIMAL as text with every digit of its scale, such as "12.50".
 * @param {number} value The scaled whole number.
 * @param {number} scale
 * @returns {string}
 */
export function writeDecimal(value, scale) {
    const digits = String(Math.abs(value)).padStart(scale + 1, '0');
    const point = digits.length - scale;
    return `${value < 0 ? '-' : ''}${digits.slice(0, point)}${scale === 0 ? '' : `.${digits.slice(point)}`}`;
}

/**
 * Finds the converter between a DECIMAL and another type.
 * @param {SqlType} from
 * @param {SqlType} to One of the two types, or both, are a DECIMAL.
 * @returns {((value: any) => number|string|undefined)|null} Null when the engine has no conversion between the types.
 */
export function decimalConverter(from, to) {
    if (to.name === SQL_TYPES.DECIMAL) {
        switch (from.name) {
            case SQL_TYPES.TEXT:
                return (text) => decimalFromText(text, to);
            case SQL_TYPES.DOUBLE:
                return (value) => decimalFromDouble(value, to);
            case SQL_TYPES.INTEGER:
            case SQL_TYPES.BIGINT:
            case SQL_TYPES.DECIMAL:
                return (value) => {
                    const scaled = rescaled(value, scaleOf(from), scaleOf(to));
                    return scaled === undefined ? undefined : fitted(scaled, to);
                };
            default:
                return null;
        }
    }
    const scale = scaleOf(from);
    switch (to.name) {
        case SQL_TYPES.DOUBLE:
            // Both numbers are exact, so the division rounds once, to the nearest DOUBLE.
            return (value) => value / 10 ** scale;
        case SQL_TYPES.TEXT:
            return (value) => writeDecimal(value, scale);
        case SQL_TYPES.INTEGER:
            return (value) => {
                const whole = rescaled(value, scale, 0);
                return whole === undefined || whole < MIN_INTEGER || whole > MAX_INTEGER ? undefined : whole;
            };
        default:
            return null;
    }
}
