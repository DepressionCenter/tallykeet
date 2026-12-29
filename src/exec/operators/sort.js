// This file is part of Tallykeet
// src/exec/operators/sort.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: The plan operator that returns its input in the order of a list of sort keys.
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


import { NOT_READY } from '../../core/operators.js';
import { BATCH_ROWS, concatVectors, gather, isValid, orderBytes, orderColumnsOf, sliceBatch, vectorBytes } from '../vectors.js';

/** @typedef {import('../../core/columns.js').Batch} Batch */
/** @typedef {import('../../core/columns.js').ColumnVector} ColumnVector */

/**
 * One sort key.
 * @typedef {object} SortKey
 * @property {number} column Position of the input column to sort by.
 * @property {boolean} descending True to sort from the largest value to the smallest.
 * @property {boolean} nullsFirst True to place NULLs before every value, false to place them after.
 */

/**
 * Creates the function that orders two rows by one key. Text is ordered by code unit. A
 * value that is not a number (NaN) is ordered after every number, as in a comparison.
 * @param {ColumnVector} vector One of the columns that order the key values of every row. It has one array.
 * @param {Pick<SortKey, 'descending'|'nullsFirst'>} key
 * @returns {(left: number, right: number) => number} Negative when the left row comes first, positive when the right row does, zero for a tie.
 */
export function comparatorOf(vector, key) {
    // The column holds numbers or text, and the operators below order either kind.
    const values = /** @type {ArrayLike<any>} */ (vector.values);
    const validity = vector.validity;
    const direction = key.descending ? -1 : 1;
    const nullRank = key.nullsFirst ? -1 : 1;
    return (left, right) => {
        const leftValid = isValid(validity, left);
        const rightValid = isValid(validity, right);
        if (!leftValid || !rightValid) {
            return leftValid === rightValid ? 0 : leftValid ? -nullRank : nullRank;
        }
        const x = values[left];
        const y = values[right];
        if (x < y) {
            return -direction;
        }
        if (x > y) {
            return direction;
        }
        if (x === y) {
            return 0;
        }
        const leftIsNaN = x !== x;
        return leftIsNaN === (y !== y) ? 0 : leftIsNaN ? direction : -direction;
    };
}

/**
 * Creates the sort operator.
 *
 * The operator reads all of its input, one batch in each call of next, and then sorts
 * in one step. Rows that tie on every key keep the order in which they arrived.
 * @param {import('../../core/operators.js').Operator} input The operator that supplies the rows.
 * @param {Array<SortKey>} keys The sort keys, the most important first.
 * @returns {import('../../core/operators.js').Operator}
 */
export function sortOperator(input, keys) {
    /** @type {import('../../core/operators.js').ExecutionContext|null} */
    let context = null;
    /** @type {Array<Batch>} */
    let batches = [];
    /** @type {Batch|null} */
    let output = null;
    let emitted = 0;
    let reservedBytes = 0;
    // What the columns that are computed for the keys take for each row.
    const keyBytes = keys.reduce((bytes, key) => bytes + orderBytes(input.schema[key.column].type), 0);

    /**
     * Joins the batches and puts the rows in order.
     * @returns {Batch}
     */
    const sortAll = () => {
        const columns = input.schema.map((column, index) => concatVectors(column.type, batches.map((batch) => batch.columns[index])));
        const length = batches.reduce((total, batch) => total + batch.length, 0);
        batches = [];
        const comparators = keys.flatMap((key) => orderColumnsOf(columns[key.column]).map((vector) => comparatorOf(vector, key)));
        const order = new Int32Array(length);
        for (let row = 0; row < length; row += 1) {
            order[row] = row;
        }
        // TODO: sort in pieces between which the driver can check for cancellation. The whole sort is one call today.
        order.sort((left, right) => {
            for (const compare of comparators) {
                const result = compare(left, right);
                if (result !== 0) {
                    return result;
                }
            }
            // The row number settles a tie, which keeps the order of arrival.
            return left - right;
        });
        return { length, columns: columns.map((column) => gather(column, order, length)) };
    };

    return {
        name: 'sort',
        schema: input.schema,
        open(executionContext) {
            context = executionContext;
            batches = [];
            output = null;
            emitted = 0;
            input.open(executionContext);
        },
        next() {
            if (context === null) {
                return null;
            }
            if (output === null) {
                const batch = input.next();
                if (batch === NOT_READY) {
                    return NOT_READY;
                }
                if (batch !== null) {
                    // The sorted copy needs as much memory again as the input, so each batch counts twice.
                    // The list of row numbers that is sorted needs four bytes for each row.
                    const bytes = 2 * batch.columns.reduce((total, column) => total + vectorBytes(column), 0) + (4 + keyBytes) * batch.length;
                    context.reserve(bytes);
                    reservedBytes += bytes;
                    batches.push(batch);
                    return NOT_READY;
                }
                output = sortAll();
            }
            if (emitted >= output.length) {
                return null;
            }
            const end = Math.min(emitted + BATCH_ROWS, output.length);
            const batch = sliceBatch(output, emitted, end);
            emitted = end;
            return batch;
        },
        close() {
            input.close();
            if (context !== null && reservedBytes > 0) {
                context.release(reservedBytes);
            }
            reservedBytes = 0;
            batches = [];
            output = null;
        }
    };
}
