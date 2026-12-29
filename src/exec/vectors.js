// This file is part of Tallykeet
// src/exec/vectors.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Creates, slices, gathers, and joins column vectors and their validity bitmaps.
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


import { storageOf } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';

/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/columns.js').Batch} Batch */
/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {Uint8Array|Int32Array|Float64Array} NumberArray */

// Rows in one batch. The number is a multiple of 8, so that a batch of a stored column
// can share the column's validity bitmap without copying bits.
export const BATCH_ROWS = 2048;

// Rough cost of one text value in memory beyond its characters, in bytes.
const TEXT_OVERHEAD_BYTES = 16;

/* ### Validity bitmaps ### */

/**
 * Creates a validity bitmap in which every row has a value or every row is NULL.
 * @param {number} length Number of rows.
 * @param {boolean} valid True for a bitmap of values, false for a bitmap of NULLs.
 * @returns {Uint8Array}
 */
export function createValidity(length, valid) {
    const bitmap = new Uint8Array((length + 7) >> 3);
    if (valid) {
        bitmap.fill(0xFF);
    }
    return bitmap;
}

/**
 * @param {Uint8Array|null} validity A validity bitmap, or null when no row is NULL.
 * @param {number} row
 * @returns {boolean} True when the row has a value.
 */
export function isValid(validity, row) {
    return validity === null || ((validity[row >> 3] >> (row & 7)) & 1) === 1;
}

/**
 * Marks a row as NULL.
 * @param {Uint8Array} validity
 * @param {number} row
 */
export function setNull(validity, row) {
    validity[row >> 3] &= ~(1 << (row & 7));
}

/**
 * Marks a row as holding a value.
 * @param {Uint8Array} validity
 * @param {number} row
 */
export function setValid(validity, row) {
    validity[row >> 3] |= 1 << (row & 7);
}

/**
 * Combines two bitmaps so that a row has a value only when it has one in both.
 * @param {Uint8Array|null} left
 * @param {Uint8Array|null} right
 * @param {number} length Number of rows.
 * @returns {Uint8Array|null} One of the inputs when the other is null, a new bitmap otherwise.
 */
export function intersectValidity(left, right, length) {
    if (left === null) {
        return right;
    }
    if (right === null) {
        return left;
    }
    const byteCount = (length + 7) >> 3;
    const bitmap = new Uint8Array(byteCount);
    for (let index = 0; index < byteCount; index += 1) {
        bitmap[index] = left[index] & right[index];
    }
    return bitmap;
}

/* ### Vectors ### */

/**
 * Reads the values of a vector whose type is stored as numbers, which is every type but TEXT.
 * @param {ColumnVector} vector
 * @returns {NumberArray}
 */
export function numbersOf(vector) {
    return /** @type {NumberArray} */ (vector.values);
}

/**
 * Reads the values of a TEXT vector.
 * @param {ColumnVector} vector
 * @returns {Array<string>}
 */
export function textsOf(vector) {
    return /** @type {Array<string>} */ (vector.values);
}

/**
 * Creates the array that holds the values of a type.
 * @param {SqlType} type
 * @param {number} length Number of rows.
 * @returns {NumberArray|Array<string>} A typed array of zeros, or an array of empty text values.
 */
export function allocateValues(type, length) {
    switch (storageOf(type)) {
        case 'uint8':
            return new Uint8Array(length);
        case 'int32':
            return new Int32Array(length);
        case 'float64':
            return new Float64Array(length);
        default:
            return new Array(length).fill('');
    }
}

/**
 * Says what one slot of the array that allocateValues creates costs.
 * @param {SqlType} type
 * @returns {number} Bytes. A slot of an array of text holds a reference to the text, and the text itself does not count.
 */
export function slotBytes(type) {
    switch (storageOf(type)) {
        case 'uint8':
            return 1;
        case 'int32':
            return 4;
        default:
            return 8;
    }
}

/**
 * Wraps values and a validity bitmap as a column vector.
 * @param {SqlType} type
 * @param {NumberArray|Array<string>} values One slot for each row.
 * @param {Uint8Array|null} validity The validity bitmap, or null when no row is NULL.
 * @param {number} [length] Number of rows. Defaults to the length of the values.
 * @returns {ColumnVector}
 */
export function makeVector(type, values, validity, length = values.length) {
    return { type, storage: storageOf(type), length, values, validity };
}

/**
 * Creates a vector that holds the same value in every row.
 * @param {SqlType} type
 * @param {number|string|boolean|null} value The value, or null for a vector of NULLs.
 * @param {number} length Number of rows.
 * @returns {ColumnVector}
 */
export function constantVector(type, value, length) {
    const values = allocateValues(type, length);
    if (value === null) {
        return makeVector(type, values, createValidity(length, false), length);
    }
    if (typeof value === 'string') {
        /** @type {Array<string>} */ (values).fill(value);
    } else {
        /** @type {NumberArray} */ (values).fill(value === true ? 1 : value === false ? 0 : value);
    }
    return makeVector(type, values, null, length);
}

/**
 * Copies chosen rows of a vector into a new vector.
 * @param {ColumnVector} vector
 * @param {Int32Array} indexes The rows to copy, in the order of the result.
 * @param {number} count How many entries of indexes to use.
 * @returns {ColumnVector}
 */
export function gather(vector, indexes, count) {
    const values = allocateValues(vector.type, count);
    const source = /** @type {ArrayLike<number|string>} */ (vector.values);
    const target = /** @type {Array<number|string>} */ (/** @type {unknown} */ (values));
    for (let row = 0; row < count; row += 1) {
        target[row] = source[indexes[row]];
    }
    let validity = null;
    if (vector.validity !== null) {
        validity = createValidity(count, false);
        for (let row = 0; row < count; row += 1) {
            if (isValid(vector.validity, indexes[row])) {
                setValid(validity, row);
            }
        }
    }
    return makeVector(vector.type, values, validity, count);
}

/**
 * Copies chosen rows of a vector into a new vector, with NULL where no row is chosen.
 * @param {ColumnVector} vector
 * @param {Int32Array} indexes The rows to copy, in the order of the result. The number -1 gives NULL.
 * @param {number} count How many entries of indexes to use.
 * @returns {ColumnVector}
 */
export function gatherOrNull(vector, indexes, count) {
    const values = allocateValues(vector.type, count);
    const validity = createValidity(count, false);
    const source = /** @type {ArrayLike<number|string>} */ (vector.values);
    const target = /** @type {Array<number|string>} */ (/** @type {unknown} */ (values));
    for (let row = 0; row < count; row += 1) {
        const index = indexes[row];
        if (index >= 0 && isValid(vector.validity, index)) {
            target[row] = source[index];
            setValid(validity, row);
        }
    }
    return makeVector(vector.type, values, validity, count);
}

/**
 * Copies chosen rows of a batch into a new batch.
 * @param {Batch} batch
 * @param {Int32Array} indexes The rows to copy, in the order of the result.
 * @param {number} count How many entries of indexes to use.
 * @returns {Batch}
 */
export function gatherBatch(batch, indexes, count) {
    return { length: count, columns: batch.columns.map((column) => gather(column, indexes, count)) };
}

/**
 * Says how much memory a copy of some rows of vectors takes, before the copy is made.
 * The copy shares the text of a text vector, so such a vector costs one slot for each row.
 * @param {ReadonlyArray<ColumnVector>} vectors The vectors that gather or gatherBatch will copy from.
 * @param {number} count How many rows the copy holds.
 * @returns {number} Bytes.
 */
export function copyBytes(vectors, count) {
    let bytes = 0;
    for (const vector of vectors) {
        bytes += count * slotBytes(vector.type) + (vector.validity === null ? 0 : (count + 7) >> 3);
    }
    return bytes;
}

/**
 * Returns a run of rows of a vector. Number values are shared with the input and not copied.
 * @param {ColumnVector} vector
 * @param {number} start First row.
 * @param {number} end Row after the last one.
 * @returns {ColumnVector}
 */
export function sliceVector(vector, start, end) {
    const length = end - start;
    const values = Array.isArray(vector.values) ? /** @type {Array<string>} */ (vector.values.slice(start, end)) : numbersOf(vector).subarray(start, end);
    let validity = null;
    if (vector.validity !== null) {
        if ((start & 7) === 0) {
            validity = vector.validity.subarray(start >> 3, (end + 7) >> 3);
        } else {
            validity = createValidity(length, false);
            for (let row = 0; row < length; row += 1) {
                if (isValid(vector.validity, start + row)) {
                    setValid(validity, row);
                }
            }
        }
    }
    return makeVector(vector.type, values, validity, length);
}

/**
 * Returns a run of rows of a batch.
 * @param {Batch} batch
 * @param {number} start First row.
 * @param {number} end Row after the last one.
 * @returns {Batch}
 */
export function sliceBatch(batch, start, end) {
    return { length: end - start, columns: batch.columns.map((column) => sliceVector(column, start, end)) };
}

/**
 * Joins vectors of one type into one vector.
 * @param {SqlType} type The type of every vector.
 * @param {Array<ColumnVector>} vectors The vectors in order.
 * @returns {ColumnVector}
 */
export function concatVectors(type, vectors) {
    let length = 0;
    let hasNulls = false;
    for (const vector of vectors) {
        length += vector.length;
        hasNulls = hasNulls || vector.validity !== null;
    }
    const values = allocateValues(type, length);
    const validity = hasNulls ? createValidity(length, true) : null;
    let offset = 0;
    for (const vector of vectors) {
        if (Array.isArray(values)) {
            const source = textsOf(vector);
            for (let row = 0; row < vector.length; row += 1) {
                values[offset + row] = source[row];
            }
        } else {
            values.set(numbersOf(vector).subarray(0, vector.length), offset);
        }
        if (validity !== null && vector.validity !== null) {
            for (let row = 0; row < vector.length; row += 1) {
                if (!isValid(vector.validity, row)) {
                    setNull(validity, offset + row);
                }
            }
        }
        offset += vector.length;
    }
    return makeVector(type, values, validity, length);
}

/**
 * Writes the rows of a vector into chosen rows of a target that is being built.
 * @param {NumberArray|Array<string>} targetValues The values of the target.
 * @param {Uint8Array} targetValidity The validity bitmap of the target. A row is marked only when the source row has a value.
 * @param {Int32Array|null} indexes Row j of the source goes to row indexes[j] of the target, or to row j when indexes is null.
 * @param {ColumnVector} source
 */
export function scatter(targetValues, targetValidity, indexes, source) {
    const from = /** @type {ArrayLike<number|string>} */ (source.values);
    const to = /** @type {Array<number|string>} */ (/** @type {unknown} */ (targetValues));
    for (let row = 0; row < source.length; row += 1) {
        if (isValid(source.validity, row)) {
            const target = indexes === null ? row : indexes[row];
            to[target] = from[row];
            setValid(targetValidity, target);
        }
    }
}

/**
 * Estimates the memory a vector holds, for the statement's memory limit.
 * @param {ColumnVector} vector
 * @returns {number} Bytes.
 */
export function vectorBytes(vector) {
    let bytes = vector.validity === null ? 0 : vector.validity.byteLength;
    if (Array.isArray(vector.values)) {
        const texts = textsOf(vector);
        for (let row = 0; row < vector.length; row += 1) {
            bytes += TEXT_OVERHEAD_BYTES + 2 * texts[row].length;
        }
    } else {
        bytes += numbersOf(vector).BYTES_PER_ELEMENT * vector.length;
    }
    return bytes;
}

/**
 * Reads one row of a vector as the value that a built-in scalar function takes.
 * @param {ColumnVector} vector
 * @param {number} row
 * @returns {number|string|boolean|null} null for a NULL, true or false for a BOOLEAN, a text value for TEXT, and a number for
 *     every other type. A date is its count of days, and a time or a timestamp is its count of microseconds.
 */
export function valueAt(vector, row) {
    if (!isValid(vector.validity, row) || vector.type.name === SQL_TYPES.NULL) {
        return null;
    }
    const value = /** @type {ArrayLike<number|string>} */ (vector.values)[row];
    return vector.type.name === SQL_TYPES.BOOLEAN ? value === 1 : value;
}
