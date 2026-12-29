// This file is part of Tallykeet
// src/exec/window-functions.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Computes one window function for the rows of a partition, from its entry in the function registry.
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
import { FUNCTION_KINDS } from '../core/functions.js';
import { constantVector, isValid, setValid, setValue, slotBytes, valueAt } from './vectors.js';

/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/functions.js').WindowPlace} WindowPlace */

/**
 * One window function while it runs. The operator goes through the partitions and through the groups of peers of
 * each one. For every group it first adds the rows, in one or more pieces, and then writes their results, in one or more pieces.
 * @typedef {object} RunningFunction
 * @property {() => void} startPartition Forgets the rows of the partition before.
 * @property {(from: number, to: number) => void} add Adds the rows at these positions, up to and without the last one, to the frame.
 * @property {(from: number, to: number) => void} write Writes the results of the rows at these positions.
 * @property {() => ColumnVector} result Returns the finished column. Row i belongs to row i of the input, not to position i of the window.
 */

/**
 * What a window function works on.
 * @typedef {object} WindowData
 * @property {Int32Array} rows For each position in the order of the window, the number of the row in the input.
 * @property {WindowPlace} place The place of the current row. The operator sets everything but the row itself.
 * @property {number} length Number of rows.
 */

/**
 * Says how much memory the finished column of a window function takes.
 * @param {import('../core/types.js').SqlType} type
 * @param {number} length Number of rows.
 * @returns {number} Bytes. A text is a value of an argument, which is counted there, so it costs one slot.
 */
export function resultBytes(type, length) {
    return length * slotBytes(type) + ((length + 7) >> 3);
}

/**
 * Prepares a window function to run.
 * @param {import('./operators/window.js').WindowCall} call
 * @param {ReadonlyArray<ColumnVector>} args The arguments, each for every row of the input.
 * @param {WindowData} data
 * @returns {RunningFunction}
 */
export function runningFunction(call, args, data) {
    const { entry, type } = call;
    const { rows, place, length } = data;
    // The column starts with NULL in every row.
    const column = constantVector(type, null, length);
    const values = /** @type {Array<unknown>} */ (/** @type {unknown} */ (column.values));
    const validity = /** @type {Uint8Array} */ (column.validity);
    const nothing = () => {};
    const result = () => (call.nullable ? column : { ...column, validity: null });

    if (entry.kind === FUNCTION_KINDS.AGGREGATE) {
        const { overFrame } = /** @type {import('../core/functions.js').GroupedAggregate<any>} */ (entry.implementation);
        if (overFrame === undefined) {
            throw internalError(`The aggregate ${entry.name} reached a window without the part that computes a frame.`);
        }
        const argument = args.length === 0 ? null : args[0];
        /** @type {unknown} */
        let state = null;
        return {
            startPartition() {
                state = overFrame.init();
            },
            add(from, to) {
                for (let position = from; position < to; position += 1) {
                    if (argument === null) {
                        overFrame.step(state);
                        continue;
                    }
                    const value = valueAt(argument, rows[position]);
                    if (value !== null) {
                        overFrame.step(state, value);
                    }
                }
            },
            write(from, to) {
                // Peers share one frame, so they share its result.
                const value = overFrame.final(state);
                if (value === null) {
                    return;
                }
                const stored = typeof value === 'boolean' ? Number(value) : value;
                for (let position = from; position < to; position += 1) {
                    values[rows[position]] = stored;
                    setValid(validity, rows[position]);
                }
            },
            result
        };
    }

    const definition = /** @type {import('../core/functions.js').RankingFunction|import('../core/functions.js').OffsetFunction} */ (entry.implementation);
    if (definition.form === 'ranking') {
        return {
            startPartition: nothing,
            add: nothing,
            write(from, to) {
                for (let position = from; position < to; position += 1) {
                    place.row = position;
                    values[rows[position]] = definition.value(place);
                    setValid(validity, rows[position]);
                }
            },
            result
        };
    }

    const [source, offsets, defaults] = args;
    const copy = (/** @type {ColumnVector} */ vector, /** @type {number} */ from, /** @type {number} */ to) => {
        if (!isValid(vector.validity, from)) {
            return;
        }
        if (vector.children !== undefined) {
            // A type with several arrays, such as INTERVAL.
            setValue(column, to, valueAt(vector, from));
        } else {
            values[to] = vector.values[from];
            setValid(validity, to);
        }
    };
    return {
        startPartition: nothing,
        add: nothing,
        write(from, to) {
            for (let position = from; position < to; position += 1) {
                const row = rows[position];
                const offset = offsets === undefined ? 1 : /** @type {number|null} */ (valueAt(offsets, row));
                if (offset === null) {
                    continue;
                }
                place.row = position;
                const target = definition.position(place, offset);
                if (target >= place.partitionStart && target < place.partitionEnd) {
                    copy(source, rows[target], row);
                } else if (defaults !== undefined) {
                    copy(defaults, row, row);
                }
            }
        },
        result
    };
}
