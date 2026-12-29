// This file is part of Tallykeet
// src/exec/storage.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Describes how the values of each SQL type lie in arrays, so that the code for column vectors works for every type.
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


// This file is the one place that says which arrays hold the values of a type. A type with
// one array has one slot for each row. A type with several parts has a column of its own for
// each part, and those columns are the children of its vector. To give a type storage, add
// its kind to storageOf in src/core/type-rules.js and its description here. The functions of
// src/exec/vectors.js, the group table, the comparison, and the sort then work for it.

import { MICROS_PER_DAY } from '../core/calendar.js';
import { DAYS_PER_COMPARED_MONTH } from '../core/date-units.js';
import { BIGINT, INTEGER, storageOf } from '../core/type-rules.js';

/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {Uint8Array|Int32Array|Float64Array} NumberArray */

/**
 * The parts of a type that needs more than one array.
 * @typedef {object} PartStorage
 * @property {ReadonlyArray<SqlType>} types The type of the column that holds each part.
 * @property {(value: any) => ReadonlyArray<any>} split Takes one value apart, into the value of each part.
 * @property {(parts: ReadonlyArray<any>) => unknown} join Puts the values of the parts together into one value. It is the reverse of split.
 * @property {ReadonlyArray<SqlType>} orderTypes The types of the columns that orderColumns returns.
 * @property {(vector: ColumnVector) => Array<ColumnVector>} orderColumns Computes the columns by which values are compared, sorted, and
 *     grouped. Two values are equal when they are equal in every column, and otherwise the first column that differs orders them. Each
 *     column has one array and the validity bitmap of the vector.
 */

/**
 * How the values of a type are held.
 * @typedef {object} Storage
 * @property {number} slotBytes The bytes that one row takes in all arrays of the type together. A slot of an array of text holds a
 *     reference to the text, and the text itself does not count.
 * @property {((length: number) => NumberArray|Array<string>)|null} allocate Creates the array of a type that has one array, with zeros
 *     or empty text in it. Null for a type with several parts.
 * @property {PartStorage|null} parts Null for a type with one array.
 */

/** @type {(slotBytes: number, allocate: (length: number) => NumberArray|Array<string>) => Readonly<Storage>} */
const oneArray = (slotBytes, allocate) => Object.freeze({ slotBytes, allocate, parts: null });

const BYTES = oneArray(1, (length) => new Uint8Array(length));
const WHOLE_NUMBERS = oneArray(4, (length) => new Int32Array(length));
const NUMBERS = oneArray(8, (length) => new Float64Array(length));
const TEXTS = oneArray(8, (length) => new Array(length).fill(''));

/**
 * Computes the two columns that order intervals: a whole number of days, with a month counted as a fixed number of
 * days, and the microseconds that are left, from 0 to one less than a day. Both are exact for every interval.
 * @param {ColumnVector} vector An INTERVAL vector.
 * @returns {Array<ColumnVector>}
 */
function orderOfIntervals(vector) {
    const [months, days, micros] = /** @type {Array<ColumnVector>} */ (vector.children).map((child) => /** @type {NumberArray} */ (child.values));
    const { length, validity } = vector;
    const wholeDays = new Float64Array(length);
    const restOfDay = new Float64Array(length);
    for (let row = 0; row < length; row += 1) {
        // The operator % is exact, and so is the division below, because its first number is a multiple of a day.
        const passed = micros[row] % MICROS_PER_DAY;
        const rest = passed < 0 ? passed + MICROS_PER_DAY : passed;
        wholeDays[row] = months[row] * DAYS_PER_COMPARED_MONTH + days[row] + (micros[row] - rest) / MICROS_PER_DAY;
        restOfDay[row] = rest;
    }
    return [wholeDays, restOfDay].map((values) => ({ type: BIGINT, storage: storageOf(BIGINT), length, values, validity }));
}

/** @type {Readonly<Storage>} */
const INTERVALS = Object.freeze({
    slotBytes: WHOLE_NUMBERS.slotBytes + WHOLE_NUMBERS.slotBytes + NUMBERS.slotBytes,
    allocate: null,
    parts: Object.freeze({
        types: Object.freeze([INTEGER, INTEGER, BIGINT]),
        split: (/** @type {import('../core/date-units.js').IntervalValue} */ { months, days, micros }) => [months, days, micros],
        join: (/** @type {ReadonlyArray<number>} */ [months, days, micros]) => ({ months, days, micros }),
        orderTypes: Object.freeze([BIGINT, BIGINT]),
        orderColumns: orderOfIntervals
    })
});

/**
 * Finds the description of the storage of a type.
 * @param {SqlType} type
 * @returns {Readonly<Storage>}
 * @throws {import('../core/errors.js').TallykeetError} With the code NOT_IMPLEMENTED for a type that has no storage yet.
 */
export function describeStorage(type) {
    switch (storageOf(type)) {
        case 'uint8':
            return BYTES;
        case 'int32':
            return WHOLE_NUMBERS;
        case 'float64':
            return NUMBERS;
        case 'interval':
            return INTERVALS;
        default:
            return TEXTS;
    }
}
