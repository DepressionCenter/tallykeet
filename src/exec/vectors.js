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


import { internalError } from '../core/errors.js';
import { isNullType, storageOf } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { describeStorage } from './storage.js';

/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/columns.js').Batch} Batch */
/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {import('./storage.js').NumberArray} NumberArray */

// Rows in one batch. The number is a multiple of 8, so that a batch of a stored column
// can share the column's validity bitmap without copying bits.
export const BATCH_ROWS = 2048;

// Rough cost of one text value in memory beyond its characters, in bytes.
const TEXT_OVERHEAD_BYTES = 16;

// What stands in the place of the one array in a vector whose type has several parts.
/** @type {Array<string>} */
const NO_VALUES = [];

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
 * Refuses a vector whose type has several parts, where code reads the one array of a vector.
 * @param {ColumnVector} vector
 * @throws {import('../core/errors.js').TallykeetError} With the code INTERNAL_ERROR.
 */
function requireOneArray(vector) {
    if (vector.children !== undefined) {
        throw internalError(`Code that reads one array met a column of the type ${vector.type.name}, which has several.`);
    }
}

/**
 * Reads the values of a vector whose type is stored as one array of numbers, which is every type but TEXT and the types with several parts.
 * @param {ColumnVector} vector
 * @returns {NumberArray}
 */
export function numbersOf(vector) {
    requireOneArray(vector);
    return /** @type {NumberArray} */ (vector.values);
}

/**
 * Reads the values of a TEXT vector.
 * @param {ColumnVector} vector
 * @returns {Array<string>}
 */
export function textsOf(vector) {
    requireOneArray(vector);
    return /** @type {Array<string>} */ (vector.values);
}

/**
 * Creates the array that holds the values of a type with one array.
 * @param {SqlType} type
 * @param {number} length Number of rows.
 * @returns {NumberArray|Array<string>} A typed array of zeros, or an array of empty text values.
 */
export function allocateValues(type, length) {
    const { allocate } = describeStorage(type);
    if (allocate === null) {
        throw internalError(`Code that creates one array met the type ${type.name}, which has several.`);
    }
    return allocate(length);
}

/**
 * Says what one row costs in the arrays of a type.
 * @param {SqlType} type
 * @returns {number} Bytes. A slot of an array of text holds a reference to the text, and the text itself does not count.
 */
export function slotBytes(type) {
    return describeStorage(type).slotBytes;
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
 * Wraps the columns of the parts of a type as a column vector.
 * @param {SqlType} type A type with several parts.
 * @param {Array<ColumnVector>} children One vector for each part.
 * @param {Uint8Array|null} validity The validity bitmap of the whole values, or null when no row is NULL.
 * @param {number} length Number of rows.
 * @returns {ColumnVector}
 */
function makeVectorOfParts(type, children, validity, length) {
    return { type, storage: storageOf(type), length, values: NO_VALUES, validity, children };
}

/**
 * Creates a vector that holds the same value in every row.
 * @param {SqlType} type
 * @param {import('../plan/bound.js').ConstantValue} value The value, or null for a vector of NULLs. Such a vector is also a target for scatter and setValue.
 * @param {number} length Number of rows.
 * @returns {ColumnVector}
 */
export function constantVector(type, value, length) {
    const { parts } = describeStorage(type);
    const validity = value === null ? createValidity(length, false) : null;
    if (parts !== null) {
        const children = value === null
            ? parts.types.map((part) => makeVector(part, allocateValues(part, length), null, length))
            : parts.split(value).map((part, index) => constantVector(parts.types[index], part, length));
        return makeVectorOfParts(type, children, validity, length);
    }
    const values = allocateValues(type, length);
    if (typeof value === 'string') {
        /** @type {Array<string>} */ (values).fill(value);
    } else if (value !== null) {
        /** @type {NumberArray} */ (values).fill(value === true ? 1 : value === false ? 0 : /** @type {number} */ (value));
    }
    return makeVector(type, values, validity, length);
}

/**
 * Copies the validity of chosen rows.
 * @param {Uint8Array|null} source
 * @param {Int32Array} indexes
 * @param {number} count
 * @returns {Uint8Array|null}
 */
function gatherValidity(source, indexes, count) {
    if (source === null) {
        return null;
    }
    const validity = createValidity(count, false);
    for (let row = 0; row < count; row += 1) {
        if (isValid(source, indexes[row])) {
            setValid(validity, row);
        }
    }
    return validity;
}

/**
 * Copies chosen rows of a vector into a new vector.
 * @param {ColumnVector} vector
 * @param {Int32Array} indexes The rows to copy, in the order of the result.
 * @param {number} count How many entries of indexes to use.
 * @returns {ColumnVector}
 */
export function gather(vector, indexes, count) {
    const validity = gatherValidity(vector.validity, indexes, count);
    if (vector.children !== undefined) {
        return makeVectorOfParts(vector.type, vector.children.map((child) => gather(child, indexes, count)), validity, count);
    }
    const values = allocateValues(vector.type, count);
    const source = /** @type {ArrayLike<number|string>} */ (vector.values);
    const target = /** @type {Array<number|string>} */ (/** @type {unknown} */ (values));
    for (let row = 0; row < count; row += 1) {
        target[row] = source[indexes[row]];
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
    const validity = createValidity(count, false);
    if (vector.children !== undefined) {
        for (let row = 0; row < count; row += 1) {
            if (indexes[row] >= 0 && isValid(vector.validity, indexes[row])) {
                setValid(validity, row);
            }
        }
        // The bitmap of the whole value marks a row that no index chose. A part that had no bitmap of its own needs none.
        const children = vector.children.map((child) => {
            const copy = gatherOrNull(child, indexes, count);
            return child.validity === null ? { ...copy, validity: null } : copy;
        });
        return makeVectorOfParts(vector.type, children, validity, count);
    }
    const values = allocateValues(vector.type, count);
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
    if (vector.children !== undefined) {
        return makeVectorOfParts(vector.type, vector.children.map((child) => sliceVector(child, start, end)), validity, length);
    }
    const values = Array.isArray(vector.values) ? /** @type {Array<string>} */ (vector.values.slice(start, end)) : numbersOf(vector).subarray(start, end);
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
    const { parts } = describeStorage(type);
    const children = parts === null ? undefined
        : parts.types.map((part, index) => concatVectors(part, vectors.map((vector) => /** @type {Array<ColumnVector>} */ (vector.children)[index])));
    const values = parts === null ? allocateValues(type, length) : NO_VALUES;
    const validity = hasNulls ? createValidity(length, true) : null;
    let offset = 0;
    for (const vector of vectors) {
        if (!Array.isArray(values)) {
            values.set(numbersOf(vector).subarray(0, vector.length), offset);
        } else if (parts === null) {
            const source = textsOf(vector);
            for (let row = 0; row < vector.length; row += 1) {
                values[offset + row] = source[row];
            }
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
    return children === undefined ? makeVector(type, values, validity, length) : makeVectorOfParts(type, children, validity, length);
}

/**
 * Writes the rows of a vector into chosen rows of a target that is being built.
 * @param {ColumnVector} target A vector that constantVector created with NULL in every row. A row gets a value only when the source row has one.
 * @param {Int32Array|null} indexes Row j of the source goes to row indexes[j] of the target, or to row j when indexes is null.
 * @param {ColumnVector} source A vector of the type of the target, of a narrower type that is stored as the same numbers, or of the type NULL.
 */
export function scatter(target, indexes, source) {
    if (isNullType(source.type)) {
        return;
    }
    scatterRows(target, indexes, source, source.validity);
}

/**
 * Writes the values of a vector, or of one part of it, and marks the rows that get one.
 * @param {ColumnVector} target
 * @param {Int32Array|null} indexes
 * @param {ColumnVector} source
 * @param {Uint8Array|null} validity The validity bitmap of the whole values of the source.
 */
function scatterRows(target, indexes, source, validity) {
    if (target.children !== undefined) {
        const parts = /** @type {Array<ColumnVector>} */ (source.children);
        target.children.forEach((child, index) => scatterRows(child, indexes, parts[index], validity));
    }
    const from = /** @type {ArrayLike<number|string>} */ (source.values);
    const to = target.children === undefined ? /** @type {Array<number|string>} */ (/** @type {unknown} */ (target.values)) : null;
    // A part has no bitmap here, because the bitmap of the whole value decides.
    const targetValidity = target.validity;
    for (let row = 0; row < source.length; row += 1) {
        if (isValid(validity, row)) {
            const place = indexes === null ? row : indexes[row];
            if (to !== null) {
                to[place] = from[row];
            }
            if (targetValidity !== null) {
                setValid(targetValidity, place);
            }
        }
    }
}

/**
 * Estimates the memory of one text value.
 * @param {string} text
 * @returns {number} Bytes.
 */
export function textBytes(text) {
    return TEXT_OVERHEAD_BYTES + 2 * text.length;
}

/**
 * Lists the columns by which the values of a vector are compared, sorted, and grouped.
 * @param {ColumnVector} vector
 * @returns {ReadonlyArray<ColumnVector>} The vector itself for a type with one array, and new columns for a type with several parts.
 */
export function orderColumnsOf(vector) {
    return vector.children === undefined ? [vector] : /** @type {import('./storage.js').PartStorage} */ (describeStorage(vector.type).parts).orderColumns(vector);
}

/**
 * Says what the columns of orderColumnsOf cost for each row.
 * @param {SqlType} type
 * @returns {number} Bytes. Zero for a type with one array, because no column is created for it.
 */
export function orderBytes(type) {
    const { parts } = describeStorage(type);
    return parts === null ? 0 : parts.orderTypes.reduce((bytes, part) => bytes + slotBytes(part), 0);
}

/**
 * Estimates the memory a vector holds, for the statement's memory limit.
 * @param {ColumnVector} vector
 * @returns {number} Bytes.
 */
export function vectorBytes(vector) {
    let bytes = vector.validity === null ? 0 : vector.validity.byteLength;
    if (vector.children !== undefined) {
        return vector.children.reduce((total, child) => total + vectorBytes(child), bytes);
    }
    if (Array.isArray(vector.values)) {
        const texts = textsOf(vector);
        for (let row = 0; row < vector.length; row += 1) {
            bytes += textBytes(texts[row]);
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
 * @returns {unknown} null for a NULL, true or false for a BOOLEAN, a text value for TEXT, an object with the counts of its parts for an
 *     INTERVAL, and a number for every other type. A date is its count of days, and a time or a timestamp is its count of microseconds.
 */
export function valueAt(vector, row) {
    if (!isValid(vector.validity, row) || vector.type.name === SQL_TYPES.NULL) {
        return null;
    }
    if (vector.children !== undefined) {
        const parts = /** @type {import('./storage.js').PartStorage} */ (describeStorage(vector.type).parts);
        return parts.join(vector.children.map((child) => valueAt(child, row)));
    }
    const value = /** @type {ArrayLike<number|string>} */ (vector.values)[row];
    return vector.type.name === SQL_TYPES.BOOLEAN ? value === 1 : value;
}

/**
 * Writes one value into a row of a vector that is being built. It is the reverse of valueAt.
 * @param {ColumnVector} vector A vector that constantVector created with NULL in every row.
 * @param {number} row
 * @param {unknown} value A value that is not NULL, in the form that valueAt returns.
 */
export function setValue(vector, row, value) {
    if (vector.children !== undefined) {
        const parts = /** @type {import('./storage.js').PartStorage} */ (describeStorage(vector.type).parts);
        const values = parts.split(value);
        vector.children.forEach((child, index) => setValue(child, row, values[index]));
    } else {
        /** @type {Array<unknown>} */ (vector.values)[row] = value === true ? 1 : value === false ? 0 : value;
    }
    if (vector.validity !== null) {
        setValid(vector.validity, row);
    }
}
