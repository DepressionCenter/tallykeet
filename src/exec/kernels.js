// This file is part of Tallykeet
// src/exec/kernels.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Holds the small loops that compute one operator over whole column vectors.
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


// Each function here takes whole vectors and loops over the rows itself, so that a
// compiled expression makes one call for each batch and never one call for each row.
// A function computes every slot, including the slots of NULL rows, and the validity
// bitmap of the result says which slots count.

import { ERROR_CODES, TallykeetError } from '../core/errors.js';
import { isBlankText, MISSING_LEVELS } from '../core/missing-values.js';
import { largestDecimal } from '../core/decimals.js';
import { BOOLEAN, isDecimal, MAX_EXACT_BIGINT, MAX_INTEGER, MIN_INTEGER, typeText } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { allocateValues, createValidity, intersectValidity, isValid, makeVector, numbersOf, orderColumnsOf, setNull, setValid, textsOf } from './vectors.js';

/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/types.js').SqlType} SqlType */

/* ### Arithmetic ### */

/**
 * Creates the error for a result that does not fit its type.
 * @param {string} operator The operator as written in SQL.
 * @param {SqlType} type The type of the result.
 * @returns {TallykeetError}
 */
export function overflowError(operator, type) {
    return new TallykeetError(ERROR_CODES.NUMERIC_OVERFLOW,
        `A result of ${operator} is too large for the type ${typeText(type)}.`,
        { suggestion: isDecimal(type) ? 'To compute with larger numbers, convert one side with CAST(column_name AS DOUBLE).' : type.name === SQL_TYPES.INTEGER ? 'To compute with larger numbers, multiply one side by 1e0. The result is then a DOUBLE.' : undefined });
}

/**
 * Finds the range of whole numbers that a numeric type holds exactly.
 * @param {SqlType} type
 * @returns {number} The largest size of a value, or Infinity for DOUBLE.
 */
function exactLimitOf(type) {
    if (isDecimal(type)) {
        return largestDecimal(type);
    }
    return type.name === SQL_TYPES.INTEGER ? MAX_INTEGER : type.name === SQL_TYPES.BIGINT ? MAX_EXACT_BIGINT : Infinity;
}

/**
 * Adds, subtracts, or multiplies two numeric vectors. Two DECIMAL vectors have one scale, and they are only added or subtracted.
 * @param {'+'|'-'|'*'} operator
 * @param {ColumnVector} left
 * @param {ColumnVector} right
 * @param {SqlType} type The type of the result: INTEGER, BIGINT, DECIMAL, or DOUBLE.
 * @returns {ColumnVector}
 * @throws {TallykeetError} With the code NUMERIC_OVERFLOW when a row that is not NULL has a
 *     result outside the range of INTEGER or DECIMAL, or outside the range that BIGINT holds exactly.
 */
export function arithmetic(operator, left, right, type) {
    const length = left.length;
    const a = numbersOf(left);
    const b = numbersOf(right);
    const out = /** @type {Int32Array|Float64Array} */ (allocateValues(type, length));
    const validity = intersectValidity(left.validity, right.validity, length);
    const limit = exactLimitOf(type);
    // An INTEGER has one more negative value than positive values.
    const lowest = type.name === SQL_TYPES.INTEGER ? MIN_INTEGER : -limit;
    let outOfRange = false;
    if (operator === '+') {
        for (let row = 0; row < length; row += 1) {
            const result = a[row] + b[row];
            out[row] = result;
            outOfRange = outOfRange || result > limit || result < lowest;
        }
    } else if (operator === '-') {
        for (let row = 0; row < length; row += 1) {
            const result = a[row] - b[row];
            out[row] = result;
            outOfRange = outOfRange || result > limit || result < lowest;
        }
    } else {
        for (let row = 0; row < length; row += 1) {
            const result = a[row] * b[row];
            out[row] = result;
            outOfRange = outOfRange || result > limit || result < lowest;
        }
    }
    if (outOfRange) {
        // The slot of a NULL row can hold anything, so only a row with a value counts.
        for (let row = 0; row < length; row += 1) {
            const result = operator === '+' ? a[row] + b[row] : operator === '-' ? a[row] - b[row] : a[row] * b[row];
            if ((result > limit || result < lowest) && isValid(validity, row)) {
                throw overflowError(operator, type);
            }
        }
    }
    return makeVector(type, out, validity, length);
}

/**
 * Divides one numeric vector by another. The result is always a DOUBLE, and a division
 * by zero gives NULL, as the native profile rules.
 * @param {ColumnVector} left
 * @param {ColumnVector} right
 * @param {SqlType} type The type of the result, which is DOUBLE.
 * @returns {{vector: ColumnVector, zeroDivisors: number}} The result, and the number of rows
 *     that are not NULL on either side and have a divisor of zero.
 */
export function divide(left, right, type) {
    const length = left.length;
    const a = numbersOf(left);
    const b = numbersOf(right);
    const out = new Float64Array(length);
    let validity = intersectValidity(left.validity, right.validity, length);
    let zeroDivisors = 0;
    for (let row = 0; row < length; row += 1) {
        if (b[row] === 0) {
            if (isValid(validity, row)) {
                if (validity === null || validity === left.validity || validity === right.validity) {
                    // The bitmap so far belongs to an input or does not exist, so the result gets its own.
                    validity = validity === null ? createValidity(length, true) : validity.slice();
                }
                setNull(validity, row);
                zeroDivisors += 1;
            }
        } else {
            out[row] = a[row] / b[row];
        }
    }
    return { vector: makeVector(type, out, validity, length), zeroDivisors };
}

/**
 * Changes the sign of a numeric vector.
 * @param {ColumnVector} operand
 * @returns {ColumnVector}
 * @throws {TallykeetError} With the code NUMERIC_OVERFLOW for the one INTEGER that has no positive counterpart.
 */
export function negate(operand) {
    const length = operand.length;
    const values = numbersOf(operand);
    const out = /** @type {Int32Array|Float64Array} */ (allocateValues(operand.type, length));
    const isInteger = operand.type.name === SQL_TYPES.INTEGER;
    const isScaled = isDecimal(operand.type);
    for (let row = 0; row < length; row += 1) {
        if (isInteger && values[row] === MIN_INTEGER && isValid(operand.validity, row)) {
            throw overflowError('-', operand.type);
        }
        // A DECIMAL never holds a negative zero, and a subtraction from zero gives none.
        out[row] = isScaled ? 0 - values[row] : -values[row];
    }
    return makeVector(operand.type, out, operand.validity, length);
}

/**
 * Joins two text vectors row by row.
 * @param {ColumnVector} left
 * @param {ColumnVector} right
 * @param {SqlType} type The type of the result, which is TEXT.
 * @returns {ColumnVector}
 */
export function concatenate(left, right, type) {
    const length = left.length;
    const a = textsOf(left);
    const b = textsOf(right);
    const out = new Array(length);
    for (let row = 0; row < length; row += 1) {
        out[row] = a[row] + b[row];
    }
    return makeVector(type, out, intersectValidity(left.validity, right.validity, length), length);
}

/* ### Comparison ### */

// For each comparison operator, the answer when the left value is smaller than, equal
// to, or larger than the right value, in that order.
const COMPARISON_ANSWERS = Object.freeze({
    '=': Uint8Array.of(0, 1, 0),
    '<>': Uint8Array.of(1, 0, 1),
    '<': Uint8Array.of(1, 0, 0),
    '<=': Uint8Array.of(1, 1, 0),
    '>': Uint8Array.of(0, 0, 1),
    '>=': Uint8Array.of(0, 1, 1)
});

// The order of two values, as a position in a row of COMPARISON_ANSWERS.
const SMALLER = 0;
const EQUAL = 1;
const LARGER = 2;

/**
 * Compares two vectors of one type that has several parts, by the columns that order its values.
 * @param {'='|'<>'|'<'|'<='|'>'|'>='} operator
 * @param {ColumnVector} left
 * @param {ColumnVector} right
 * @returns {ColumnVector} A BOOLEAN vector that is NULL where either side is NULL.
 */
export function compareParts(operator, left, right) {
    const length = left.length;
    const answers = COMPARISON_ANSWERS[operator];
    const out = new Uint8Array(length).fill(EQUAL);
    const rightColumns = orderColumnsOf(right);
    orderColumnsOf(left).forEach((column, index) => {
        const a = numbersOf(column);
        const b = numbersOf(rightColumns[index]);
        for (let row = 0; row < length; row += 1) {
            // The first column that differs decides.
            if (out[row] === EQUAL && a[row] !== b[row]) {
                out[row] = a[row] < b[row] ? SMALLER : LARGER;
            }
        }
    });
    for (let row = 0; row < length; row += 1) {
        out[row] = answers[out[row]];
    }
    return makeVector(BOOLEAN, out, intersectValidity(left.validity, right.validity, length), length);
}

/**
 * Compares two vectors of one kind: both numeric, both TEXT, or both BOOLEAN.
 * Text is compared by code unit. A value that is not a number (NaN) is equal to itself
 * and larger than every number, so that every value has one place in an order.
 * @param {'='|'<>'|'<'|'<='|'>'|'>='} operator
 * @param {ColumnVector} left
 * @param {ColumnVector} right
 * @returns {ColumnVector} A BOOLEAN vector that is NULL where either side is NULL.
 */
export function compare(operator, left, right) {
    const length = left.length;
    // Both sides hold numbers or both hold text, and the operators below order either kind.
    const a = /** @type {ArrayLike<any>} */ (left.values);
    const b = /** @type {ArrayLike<any>} */ (right.values);
    const answers = COMPARISON_ANSWERS[operator];
    const out = new Uint8Array(length);
    for (let row = 0; row < length; row += 1) {
        const x = a[row];
        const y = b[row];
        // The last case is reached only when at least one side is NaN.
        const order = x < y ? 0 : x > y ? 2 : x === y ? 1 : x !== x ? (y !== y ? 1 : 2) : 0;
        out[row] = answers[order];
    }
    return makeVector(BOOLEAN, out, intersectValidity(left.validity, right.validity, length), length);
}

/* ### Three-valued logic ### */

/**
 * Computes AND or OR over two BOOLEAN vectors with the three-valued logic of SQL.
 * FALSE AND NULL is FALSE, and TRUE OR NULL is TRUE. Every other mix with NULL is NULL.
 * @param {'AND'|'OR'} operator
 * @param {ColumnVector} left
 * @param {ColumnVector} right
 * @returns {ColumnVector} A BOOLEAN vector.
 */
export function logic(operator, left, right) {
    const length = left.length;
    const a = numbersOf(left);
    const b = numbersOf(right);
    const out = new Uint8Array(length);
    if (left.validity === null && right.validity === null) {
        if (operator === 'AND') {
            for (let row = 0; row < length; row += 1) {
                out[row] = a[row] & b[row];
            }
        } else {
            for (let row = 0; row < length; row += 1) {
                out[row] = a[row] | b[row];
            }
        }
        return makeVector(BOOLEAN, out, null, length);
    }
    // The value that decides the answer whatever the other side holds: FALSE for AND, TRUE for OR.
    const deciding = operator === 'AND' ? 0 : 1;
    const validity = createValidity(length, false);
    for (let row = 0; row < length; row += 1) {
        const leftValid = isValid(left.validity, row);
        const rightValid = isValid(right.validity, row);
        if ((leftValid && a[row] === deciding) || (rightValid && b[row] === deciding)) {
            out[row] = deciding;
            setValid(validity, row);
        } else if (leftValid && rightValid) {
            out[row] = 1 - deciding;
            setValid(validity, row);
        }
    }
    return makeVector(BOOLEAN, out, validity, length);
}

/**
 * Computes NOT over a BOOLEAN vector. NOT NULL is NULL.
 * @param {ColumnVector} operand
 * @returns {ColumnVector} A BOOLEAN vector.
 */
export function not(operand) {
    const length = operand.length;
    const values = numbersOf(operand);
    const out = new Uint8Array(length);
    for (let row = 0; row < length; row += 1) {
        out[row] = values[row] === 0 ? 1 : 0;
    }
    return makeVector(BOOLEAN, out, operand.validity, length);
}

/**
 * Tests each row for NULL.
 * @param {ColumnVector} operand A vector of any type.
 * @param {boolean} negated True for IS NOT NULL.
 * @returns {ColumnVector} A BOOLEAN vector with no NULLs.
 */
export function isNull(operand, negated) {
    const length = operand.length;
    const out = new Uint8Array(length);
    if (operand.validity === null) {
        out.fill(negated ? 1 : 0);
    } else {
        for (let row = 0; row < length; row += 1) {
            out[row] = isValid(operand.validity, row) === negated ? 1 : 0;
        }
    }
    return makeVector(BOOLEAN, out, null, length);
}

/**
 * Turns the empty or the blank values of a vector into NULL, and keeps every other row.
 * @param {ColumnVector} operand A vector of any type.
 * @param {import('../core/missing-values.js').MissingLevel} level
 * @returns {ColumnVector} The operand itself when no row changes, and otherwise a vector that shares its values.
 */
export function nullIfMissing(operand, level) {
    const blankCounts = level === MISSING_LEVELS.BLANK;
    const isText = operand.type.name === SQL_TYPES.TEXT;
    if (!isText && !(blankCounts && operand.type.name === SQL_TYPES.DOUBLE)) {
        // A whole number and a BOOLEAN are missing only when they are NULL.
        return operand;
    }
    /** @type {Uint8Array|null} */
    let validity = null;
    for (let row = 0; row < operand.length; row += 1) {
        if (!isValid(operand.validity, row)) {
            continue;
        }
        const missing = isText
            ? (blankCounts ? isBlankText(textsOf(operand)[row]) : textsOf(operand)[row].length === 0)
            : Number.isNaN(numbersOf(operand)[row]);
        if (missing) {
            if (validity === null) {
                validity = operand.validity === null ? createValidity(operand.length, true) : operand.validity.slice();
            }
            setNull(validity, row);
        }
    }
    return validity === null ? operand : { ...operand, validity };
}

/**
 * Lists the rows of a BOOLEAN vector that are TRUE. A NULL row is not listed, which is
 * the rule of WHERE, HAVING, and the WHEN of a CASE.
 * @param {ColumnVector} condition A BOOLEAN vector.
 * @returns {{trueRows: Int32Array, trueCount: number, otherRows: Int32Array, otherCount: number}}
 *     The rows that are TRUE, and the rows that are FALSE or NULL, each in rising order.
 */
export function splitByTruth(condition) {
    const length = condition.length;
    const values = numbersOf(condition);
    const trueRows = new Int32Array(length);
    const otherRows = new Int32Array(length);
    let trueCount = 0;
    let otherCount = 0;
    for (let row = 0; row < length; row += 1) {
        if (values[row] === 1 && isValid(condition.validity, row)) {
            trueRows[trueCount] = row;
            trueCount += 1;
        } else {
            otherRows[otherCount] = row;
            otherCount += 1;
        }
    }
    return { trueRows, trueCount, otherRows, otherCount };
}
