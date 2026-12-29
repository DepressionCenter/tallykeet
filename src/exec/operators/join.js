// This file is part of Tallykeet
// src/exec/operators/join.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Joins the rows of two operators by equal keys and by a condition.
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

// The operator reads its whole right input first and groups the rows by their keys in a
// hash table. It then reads the left input batch by batch and looks up the partners of each
// row. Without keys, every row of the right input is a possible partner of every left row.
//
// The rows keep a fixed order, so that a statement gives the same rows in the same order each
// time: the left rows in their order, each with its partners in the order of the right input,
// and last the right rows without a partner.

import { NOT_READY } from '../../core/operators.js';
import { GroupTable } from '../group-table.js';
import { splitByTruth } from '../kernels.js';
import { missingSubquery } from '../subqueries.js';
import { BATCH_ROWS, concatVectors, constantVector, copyBytes, gather, gatherOrNull, isValid, slotBytes, vectorBytes } from '../vectors.js';

/** @typedef {import('../../core/columns.js').Batch} Batch */
/** @typedef {import('../../core/operators.js').Operator} Operator */
/** @typedef {import('../../core/operators.js').ExecutionContext} ExecutionContext */
/** @typedef {import('../expressions.js').CompiledExpression} CompiledExpression */

// How many rows of the right input one call looks at when it searches for rows without a partner.
const ROWS_PER_SEARCH = 65536;

/**
 * @typedef {object} JoinPlan
 * @property {Operator} left
 * @property {Operator} right The input that the operator holds in memory.
 * @property {Array<{left: CompiledExpression, right: CompiledExpression, type: import('../../core/types.js').SqlType}>} keys The
 *     equalities between the two inputs, each with the type in which the two values are compared. NULL equals nothing.
 * @property {CompiledExpression|null} rest The rest of the condition, over the output columns. It is computed only for rows with equal keys.
 * @property {ReadonlyArray<import('../subqueries.js').SubqueryRun>} restRuns The subqueries that the rest of the condition reads.
 * @property {boolean} keepLeft True to return the left rows without a partner, with NULL in the columns of the right input.
 * @property {boolean} keepRight True to return the right rows without a partner.
 * @property {Array<{fromLeft: boolean, column: number}>} outputs Where each output column comes from.
 * @property {Array<import('../../core/columns.js').ColumnSchema>} schema The output columns.
 */

/**
 * Pairs of rows whose keys are equal. The rest of the condition decides which of them the join returns.
 * @typedef {object} PossiblePairs
 * @property {number} firstRow The left row at which the search for the pairs started.
 * @property {number} count
 * @property {Int32Array} leftRows
 * @property {Int32Array} rightRows
 */

/**
 * Creates the join operator.
 *
 * Grain of the output: one row for each pair of rows that meets the condition, and one for
 * each row without a partner that the join keeps.
 * @param {JoinPlan} plan
 * @returns {Operator}
 */
export function joinOperator(plan) {
    const { left, right, keys, rest, restRuns, keepLeft, keepRight, outputs, schema } = plan;
    /** @type {ExecutionContext|null} */
    let context = null;
    /** @type {'build'|'match'|'unpaired'|'done'} */
    let phase = 'done';
    let reservedBytes = 0;

    // The right input: its batches while they arrive, then its columns, and the rows of each key.
    /** @type {GroupTable|null} */
    let table = null;
    /** @type {Array<{batch: Batch, groups: Int32Array|null}>} */
    let batches = [];
    let tableBytes = 0;
    /** @type {Batch} */
    let held = { length: 0, columns: [] };
    // The rows of group g are the entries of rowsByGroup from starts[g] up to starts[g + 1].
    let starts = new Int32Array(0);
    let rowsByGroup = new Int32Array(0);
    // For each row of the right input: 1 once it has a partner.
    let matchedRight = new Uint8Array(0);
    let searched = 0;

    // The left batch that is being matched, and the place in it.
    /** @type {Batch|null} */
    let current = null;
    let currentBytes = 0;
    /** @type {Int32Array} */
    let currentGroups = new Int32Array(0);
    let leftRow = 0;
    // The next partner of the row, as a position in rowsByGroup, or -1 when the row has not been looked at.
    let cursor = -1;
    let rowHasPartner = false;
    // Possible pairs that wait for a subquery in the rest of the condition, and the subquery that runs.
    /** @type {{pairs: PossiblePairs, run: import('../subqueries.js').SubqueryRun}|null} */
    let waiting = null;

    /**
     * @param {ExecutionContext} executionContext
     * @param {number} bytes
     */
    const hold = (executionContext, bytes) => {
        executionContext.reserve(bytes);
        reservedBytes += bytes;
    };

    /**
     * Finds the rows in which every key has a value. NULL equals nothing, so any other row has no partner.
     * @param {Int32Array} groups The group of each row. A row with a NULL key gets -1.
     * @param {ReadonlyArray<import('../../core/columns.js').ColumnVector>} vectors
     * @param {number} length
     */
    const dropNullKeys = (groups, vectors, length) => {
        for (const { validity } of vectors) {
            if (validity !== null) {
                for (let row = 0; row < length; row += 1) {
                    if (!isValid(validity, row)) {
                        groups[row] = -1;
                    }
                }
            }
        }
    };

    /* ### Read the right input ### */

    /**
     * @param {Batch} batch
     * @param {ExecutionContext} executionContext
     */
    const keepBatch = (batch, executionContext) => {
        hold(executionContext, batch.columns.reduce((bytes, column) => bytes + vectorBytes(column), 0));
        /** @type {Int32Array|null} */
        let groups = null;
        if (table !== null) {
            const vectors = keys.map((key) => key.right.evaluate(batch, executionContext));
            hold(executionContext, 4 * batch.length);
            groups = table.assign(vectors, batch.length).slice(0, batch.length);
            dropNullKeys(groups, vectors, batch.length);
            hold(executionContext, table.bytes - tableBytes);
            tableBytes = table.bytes;
        }
        batches.push({ batch, groups });
    };

    /** @param {ExecutionContext} executionContext */
    const finishRight = (executionContext) => {
        const length = batches.reduce((total, { batch }) => total + batch.length, 0);
        const groupCount = table === null ? 1 : table.count;
        // The columns exist twice while the batches are joined into one.
        const columnBytes = right.schema.reduce((bytes, column) => bytes + length * slotBytes(column.type) + ((length + 7) >> 3), 0);
        hold(executionContext, columnBytes + 4 * (groupCount + 1 + length) + (keepRight ? length : 0));
        held = { length, columns: right.schema.map((column, index) => concatVectors(column.type, batches.map(({ batch }) => batch.columns[index]))) };
        starts = new Int32Array(groupCount + 1);
        for (const { batch, groups } of batches) {
            if (groups === null) {
                starts[1] += batch.length;
            } else {
                for (let row = 0; row < batch.length; row += 1) {
                    if (groups[row] >= 0) {
                        starts[groups[row] + 1] += 1;
                    }
                }
            }
        }
        for (let group = 0; group < groupCount; group += 1) {
            starts[group + 1] += starts[group];
        }
        const next = starts.slice();
        rowsByGroup = new Int32Array(starts[groupCount]);
        let offset = 0;
        for (const { batch, groups } of batches) {
            for (let row = 0; row < batch.length; row += 1) {
                const group = groups === null ? 0 : groups[row];
                if (group >= 0) {
                    rowsByGroup[next[group]] = offset + row;
                    next[group] += 1;
                }
            }
            offset += batch.length;
        }
        matchedRight = new Uint8Array(keepRight ? length : 0);
        batches = [];
        executionContext.release(columnBytes);
        reservedBytes -= columnBytes;
    };

    /* ### Match the left input ### */

    /**
     * Copies the output columns of some pairs of rows.
     * @param {Batch} batch The left rows.
     * @param {Int32Array} leftRows
     * @param {Int32Array} rightRows The right row of each pair, or -1 for none.
     * @param {number} count
     * @param {boolean} hasUnpaired True when a right row can be -1.
     * @param {ExecutionContext} executionContext
     * @returns {Batch}
     */
    const pairs = (batch, leftRows, rightRows, count, hasUnpaired, executionContext) => {
        executionContext.reserveTemporary(copyBytes(outputs.map(({ fromLeft, column }) => (fromLeft ? batch : held).columns[column]), count));
        return {
            length: count,
            columns: outputs.map(({ fromLeft, column }) => (fromLeft ? gather(batch.columns[column], leftRows, count)
                : hasUnpaired ? gatherOrNull(held.columns[column], rightRows, count) : gather(held.columns[column], rightRows, count)))
        };
    };

    /**
     * Lists the next possible pairs, at most one batch of them.
     * @param {Batch} batch
     * @returns {PossiblePairs}
     */
    const listPairs = (batch) => {
        const leftRows = new Int32Array(BATCH_ROWS);
        const rightRows = new Int32Array(BATCH_ROWS);
        let count = 0;
        const firstRow = leftRow;
        while (leftRow < batch.length) {
            const group = currentGroups[leftRow];
            const end = group < 0 ? 0 : starts[group + 1];
            if (cursor < 0) {
                cursor = group < 0 ? 0 : starts[group];
            }
            while (cursor < end && count < BATCH_ROWS) {
                leftRows[count] = leftRow;
                rightRows[count] = rowsByGroup[cursor];
                count += 1;
                cursor += 1;
            }
            if (cursor < end) {
                break;
            }
            leftRow += 1;
            cursor = -1;
        }
        return { firstRow, count, leftRows, rightRows };
    };

    /**
     * Looks at the next possible pairs.
     * @param {Batch} batch
     * @param {ExecutionContext} executionContext
     * @returns {Batch|typeof NOT_READY}
     */
    const matchNext = (batch, executionContext) => {
        if (waiting !== null && !waiting.run.isDone()) {
            waiting.run.step(executionContext);
            return NOT_READY;
        }
        const possible = waiting === null ? listPairs(batch) : waiting.pairs;
        waiting = null;
        const { firstRow, count, leftRows, rightRows } = possible;

        /* ### Test the rest of the condition ### */

        /** @type {Batch|null} */
        let candidates = null;
        /** @type {Uint8Array|null} */
        let passes = null;
        if (rest !== null && count > 0) {
            candidates = pairs(batch, leftRows, rightRows, count, false, executionContext);
            const run = missingSubquery([rest], restRuns, candidates, executionContext);
            if (run !== null) {
                waiting = { pairs: possible, run };
                return NOT_READY;
            }
            const split = splitByTruth(rest.evaluate(candidates, executionContext));
            if (split.trueCount < count) {
                passes = new Uint8Array(count);
                for (let index = 0; index < split.trueCount; index += 1) {
                    passes[split.trueRows[index]] = 1;
                }
            }
        }
        if (keepRight) {
            for (let index = 0; index < count; index += 1) {
                if (passes === null || passes[index] === 1) {
                    matchedRight[rightRows[index]] = 1;
                }
            }
        }
        if (passes === null && !keepLeft) {
            return count === 0 ? NOT_READY : candidates ?? pairs(batch, leftRows, rightRows, count, false, executionContext);
        }

        /* ### Keep the pairs that pass, and put each left row without a partner in its place ### */

        const lastRow = Math.min(leftRow, batch.length - 1);
        const keptLeft = new Int32Array(count + lastRow - firstRow + 1);
        const keptRight = new Int32Array(keptLeft.length);
        let kept = 0;
        let index = 0;
        let unpaired = false;
        for (let row = firstRow; row <= lastRow; row += 1) {
            for (; index < count && leftRows[index] === row; index += 1) {
                if (passes === null || passes[index] === 1) {
                    keptLeft[kept] = row;
                    keptRight[kept] = rightRows[index];
                    kept += 1;
                    rowHasPartner = true;
                }
            }
            // The last row can have more possible partners, which the next call looks at.
            if (row < leftRow) {
                if (keepLeft && !rowHasPartner) {
                    keptLeft[kept] = row;
                    keptRight[kept] = -1;
                    kept += 1;
                    unpaired = true;
                }
                rowHasPartner = false;
            }
        }
        return kept === 0 ? NOT_READY : pairs(batch, keptLeft, keptRight, kept, unpaired, executionContext);
    };

    /**
     * Returns the next right rows without a partner.
     * @param {ExecutionContext} executionContext
     * @returns {Batch|typeof NOT_READY|null}
     */
    const nextUnpairedRight = (executionContext) => {
        if (searched >= held.length) {
            return null;
        }
        const rows = new Int32Array(BATCH_ROWS);
        let count = 0;
        const end = Math.min(searched + ROWS_PER_SEARCH, held.length);
        for (; searched < end && count < BATCH_ROWS; searched += 1) {
            if (matchedRight[searched] === 0) {
                rows[count] = searched;
                count += 1;
            }
        }
        if (count === 0) {
            return NOT_READY;
        }
        executionContext.reserveTemporary(schema.reduce((bytes, column) => bytes + count * slotBytes(column.type) + ((count + 7) >> 3), 0));
        return {
            length: count,
            columns: outputs.map(({ fromLeft, column }, index) => (fromLeft ? constantVector(schema[index].type, null, count) : gather(held.columns[column], rows, count)))
        };
    };

    return {
        name: keys.length === 0 ? 'nested loop join' : 'hash join',
        schema,
        open(executionContext) {
            context = executionContext;
            phase = 'build';
            table = keys.length === 0 ? null : new GroupTable(keys.map((key) => key.type));
            tableBytes = 0;
            searched = 0;
            current = null;
            waiting = null;
            right.open(executionContext);
            left.open(executionContext);
        },
        next() {
            if (context === null || phase === 'done') {
                return null;
            }
            if (phase === 'build') {
                const batch = right.next();
                if (batch === null) {
                    finishRight(context);
                    phase = 'match';
                } else if (batch !== NOT_READY) {
                    keepBatch(batch, context);
                }
                return NOT_READY;
            }
            if (phase === 'match') {
                if (current !== null) {
                    const joined = matchNext(current, context);
                    if (leftRow >= current.length && waiting === null) {
                        current = null;
                        context.release(currentBytes);
                        reservedBytes -= currentBytes;
                    }
                    return joined;
                }
                const batch = left.next();
                if (batch === NOT_READY) {
                    return NOT_READY;
                }
                if (batch !== null) {
                    if (batch.length > 0) {
                        // The batch stays for several steps of the driver, so it counts for as long.
                        currentBytes = copyBytes(batch.columns, batch.length);
                        hold(context, currentBytes);
                        current = batch;
                        leftRow = 0;
                        cursor = -1;
                        rowHasPartner = false;
                        if (table === null) {
                            currentGroups = new Int32Array(batch.length);
                        } else {
                            const vectors = keys.map((key) => key.left.evaluate(batch, /** @type {ExecutionContext} */ (context)));
                            // The table reuses the array, and it answers this batch only until the next one.
                            currentGroups = table.find(vectors, batch.length);
                            dropNullKeys(currentGroups, vectors, batch.length);
                        }
                    }
                    return NOT_READY;
                }
                phase = keepRight ? 'unpaired' : 'done';
                return keepRight ? NOT_READY : null;
            }
            const batch = nextUnpairedRight(context);
            if (batch === null) {
                phase = 'done';
            }
            return batch;
        },
        close() {
            left.close();
            right.close();
            if (context !== null && reservedBytes > 0) {
                context.release(reservedBytes);
            }
            context = null;
            reservedBytes = 0;
            phase = 'done';
            table = null;
            batches = [];
            held = { length: 0, columns: [] };
            starts = new Int32Array(0);
            rowsByGroup = new Int32Array(0);
            matchedRight = new Uint8Array(0);
            current = null;
            waiting = null;
        }
    };
}
