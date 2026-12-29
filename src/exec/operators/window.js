// This file is part of Tallykeet
// src/exec/operators/window.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Computes window functions over the rows of each partition and adds their results as columns.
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


// The operator adds columns and changes neither the rows nor their order. It works on a list of row numbers:
// it groups the list by partition, sorts each partition, and walks through it. The work is written as
// a generator that pauses after each piece, so that the driver can check for cancellation and the time
// limit also in the middle of one large partition. The page docs/design/window-frames.md describes the
// steps, and which of them a frame other than the one built here will change.

import { DIAGNOSTIC_CODES, DIAGNOSTIC_SEVERITIES } from '../../core/diagnostics.js';
import { NOT_READY } from '../../core/operators.js';
import { GroupTable } from '../group-table.js';
import { PIECE_ROWS, sortRows } from '../sort-rows.js';
import { concatVectors, copyBytes, orderBytes, orderColumnsOf, sliceVector, vectorBytes } from '../vectors.js';
import { resultBytes, runningFunction } from '../window-functions.js';
import { comparatorOf } from './sort.js';

/** @typedef {import('../../core/columns.js').Batch} Batch */
/** @typedef {import('../../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../../core/operators.js').ExecutionContext} ExecutionContext */
/** @typedef {import('../expressions.js').CompiledExpression} CompiledExpression */

/**
 * One window function, ready to run.
 * @typedef {object} WindowCall
 * @property {import('../../core/functions.js').FunctionEntry} entry A window function, or an aggregate with the part overFrame.
 * @property {Array<CompiledExpression>} args The arguments, over the input's columns.
 * @property {import('../../core/types.js').SqlType} type The type of the result.
 * @property {boolean} nullable False only when the result is never NULL.
 */

/**
 * What a window operator computes. Every call has the same partition and the same order, so one sort serves all of them.
 * @typedef {object} WindowPlan
 * @property {import('../../core/operators.js').Operator} input The operator that supplies the rows.
 * @property {Array<CompiledExpression>} partitionBy Empty when all rows are one partition. Two NULLs fall into one partition.
 * @property {Array<{expression: CompiledExpression, descending: boolean, nullsFirst: boolean}>} orderBy Empty when every row of a partition is a peer of every other.
 * @property {Array<WindowCall>} calls
 */

/**
 * Creates the window operator.
 *
 * Grain of the output: one row for each row of the input, in the order of the input. Its columns are those of the
 * input and one for each call. Rows that tie in the order of the window count in the order in which they arrived.
 * @param {WindowPlan} plan
 * @returns {import('../../core/operators.js').Operator}
 */
export function windowOperator(plan) {
    const { input, partitionBy, orderBy, calls } = plan;
    // Every expression whose values the operator keeps: first the sort keys, then the arguments of each call.
    const kept = [...orderBy.map((key) => key.expression), ...calls.flatMap((call) => call.args)];
    /** @type {ExecutionContext|null} */
    let context = null;
    /** @type {Generator<void, Array<ColumnVector>, void>|null} */
    let work = null;
    /** @type {Array<Batch>} */
    let batches = [];
    /** @type {Array<ColumnVector>|null} */
    let results = null;
    let nextBatch = 0;
    let nextRow = 0;
    let reservedBytes = 0;

    /**
     * Counts memory that the operator holds until it closes.
     * @param {ExecutionContext} executionContext
     * @param {number} bytes
     */
    const hold = (executionContext, bytes) => {
        executionContext.reserve(bytes);
        reservedBytes += bytes;
    };

    /**
     * Reads the input and computes every call. It pauses after each piece of work.
     * @param {ExecutionContext} executionContext
     * @returns {Generator<void, Array<ColumnVector>, void>} It ends with one column for each call, in the order of the input.
     */
    function* compute(executionContext) {
        /* ### Read the input ### */

        const table = partitionBy.length === 0 ? null : new GroupTable(partitionBy.map((key) => key.type));
        let tableBytes = 0;
        // For each batch, the partition number of each of its rows.
        /** @type {Array<Int32Array>} */
        const partitions = [];
        /** @type {Array<Array<ColumnVector>>} */
        const pieces = kept.map(() => []);
        let length = 0;
        for (let batch = input.next(); batch !== null; batch = input.next()) {
            if (batch !== NOT_READY) {
                const current = batch;
                const vectors = kept.map((expression) => expression.evaluate(current, executionContext));
                // An expression that is a plain column gives the vector of the batch itself, which counts once.
                const held = [...new Set([...batch.columns, ...vectors])].reduce((bytes, vector) => bytes + vectorBytes(vector), 0);
                // Each kept expression is copied into one long column later. Two lists of row numbers take four bytes for each row.
                hold(executionContext, held + copyBytes(vectors, batch.length) + 8 * batch.length);
                if (table !== null) {
                    hold(executionContext, 4 * batch.length);
                    // The table uses the array again for the next batch.
                    partitions.push(table.assign(partitionBy.map((key) => key.evaluate(current, executionContext)), batch.length).slice(0, batch.length));
                    hold(executionContext, table.bytes - tableBytes);
                    tableBytes = table.bytes;
                }
                vectors.forEach((vector, index) => {
                    pieces[index].push(vector);
                });
                batches.push(batch);
                length += batch.length;
            }
            yield;
        }
        /** @type {Array<ColumnVector>} */
        const columns = [];
        for (let index = 0; index < kept.length; index += 1) {
            columns.push(concatVectors(kept[index].type, pieces[index]));
            pieces[index] = [];
            yield;
        }

        /* ### Put the rows of each partition next to each other ### */

        const partitionCount = table === null ? Math.min(length, 1) : table.count;
        hold(executionContext, 8 * (partitionCount + 1));
        // Partition p has the positions from starts[p] up to and without starts[p + 1].
        const starts = new Int32Array(partitionCount + 1);
        const rows = new Int32Array(length);
        if (table === null) {
            starts[partitionCount] = length;
            for (let row = 0; row < length; row += 1) {
                rows[row] = row;
            }
        } else {
            for (const numbers of partitions) {
                for (let row = 0; row < numbers.length; row += 1) {
                    starts[numbers[row] + 1] += 1;
                }
            }
            for (let partition = 0; partition < partitionCount; partition += 1) {
                starts[partition + 1] += starts[partition];
            }
            yield;
            const free = starts.slice();
            let row = 0;
            for (const numbers of partitions) {
                for (let index = 0; index < numbers.length; index += 1) {
                    rows[free[numbers[index]]] = row;
                    free[numbers[index]] += 1;
                    row += 1;
                }
            }
        }
        yield;

        /* ### Compute the functions ### */

        hold(executionContext, length * orderBy.reduce((bytes, key) => bytes + orderBytes(key.expression.type), 0));
        const comparators = orderBy.flatMap((key, index) => orderColumnsOf(columns[index]).map((vector) => comparatorOf(vector, key)));
        const compare = (/** @type {number} */ left, /** @type {number} */ right) => {
            for (const comparator of comparators) {
                const outcome = comparator(left, right);
                if (outcome !== 0) {
                    return outcome;
                }
            }
            return 0;
        };
        const scratch = new Int32Array(orderBy.length === 0 ? 0 : length);
        const place = { row: 0, partitionStart: 0, partitionEnd: 0, peerStart: 0, peerEnd: 0, peerNumber: 0 };
        calls.forEach((call) => {
            hold(executionContext, resultBytes(call.type, length));
        });
        let firstArgument = orderBy.length;
        const functions = calls.map((call) => {
            const args = columns.slice(firstArgument, firstArgument + call.args.length);
            firstArgument += call.args.length;
            return runningFunction(call, args, { rows, place, length });
        });
        let tiedRows = 0;
        let budget = PIECE_ROWS;
        for (let partition = 0; partition < partitionCount; partition += 1) {
            const start = starts[partition];
            const end = starts[partition + 1];
            if (orderBy.length > 0 && end - start > 1) {
                yield* sortRows(rows, start, end, compare, scratch);
            }
            place.partitionStart = start;
            place.partitionEnd = end;
            place.peerNumber = 0;
            functions.forEach((running) => running.startPartition());
            for (let peerStart = start; peerStart < end; peerStart = place.peerEnd) {
                let peerEnd = orderBy.length === 0 ? end : peerStart + 1;
                while (peerEnd < end && compare(rows[peerStart], rows[peerEnd]) === 0) {
                    peerEnd += 1;
                    budget -= 1;
                    if (budget <= 0) {
                        budget = PIECE_ROWS;
                        yield;
                    }
                }
                place.peerStart = peerStart;
                place.peerEnd = peerEnd;
                place.peerNumber += 1;
                tiedRows += peerEnd - peerStart > 1 ? peerEnd - peerStart : 0;
                // The frame ends with the last peer, so all of them are added before the first result is read.
                for (const part of /** @type {const} */ (['add', 'write'])) {
                    for (let from = peerStart; from < peerEnd; from += PIECE_ROWS) {
                        const to = Math.min(from + PIECE_ROWS, peerEnd);
                        for (const running of functions) {
                            running[part](from, to);
                        }
                        budget -= to - from;
                        if (budget <= 0) {
                            budget = PIECE_ROWS;
                            yield;
                        }
                    }
                }
            }
        }
        const counting = calls.filter((call) => 'countsRows' in call.entry.implementation && call.entry.implementation.countsRows);
        if (tiedRows > 0 && counting.length > 0) {
            executionContext.report({
                code: DIAGNOSTIC_CODES.UNSTABLE_FRAME_ORDER,
                severity: DIAGNOSTIC_SEVERITIES.WARNING,
                count: tiedRows,
                operator: 'window',
                message: 'A window function that counts rows, such as ROW_NUMBER or LAG, met rows that tie in the order of its window. It took them in the order in which they arrived, so the result can change when the rows arrive in another order. To fix the order, add a column to the ORDER BY of the window that tells such rows apart.'
            });
        }
        return functions.map((running) => running.result());
    }

    return {
        name: 'window',
        schema: [...input.schema, ...calls.map((call) => ({ name: '', type: call.type, nullable: call.nullable }))],
        open(executionContext) {
            context = executionContext;
            batches = [];
            results = null;
            nextBatch = 0;
            nextRow = 0;
            input.open(executionContext);
            work = compute(executionContext);
        },
        next() {
            if (context === null || work === null) {
                return null;
            }
            if (results === null) {
                const step = work.next();
                if (step.done !== true) {
                    return NOT_READY;
                }
                results = step.value;
            }
            if (nextBatch >= batches.length) {
                return null;
            }
            const batch = batches[nextBatch];
            const start = nextRow;
            nextBatch += 1;
            nextRow += batch.length;
            return { length: batch.length, columns: [...batch.columns, ...results.map((column) => sliceVector(column, start, start + batch.length))] };
        },
        close() {
            input.close();
            if (context !== null && reservedBytes > 0) {
                context.release(reservedBytes);
            }
            reservedBytes = 0;
            work = null;
            batches = [];
            results = null;
        }
    };
}
