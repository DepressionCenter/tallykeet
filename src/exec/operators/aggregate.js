// This file is part of Tallykeet
// src/exec/operators/aggregate.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: The plan operator that groups rows by key values and computes aggregates for each group.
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


// This file is the pattern for an operator that has to read all of its input before it
// can answer. It reads one batch in each call of next and returns NOT_READY, so that the
// driver can check for cancellation between batches. It reserves the memory it holds,
// which is the group table and the state of every aggregate, and close gives the memory back.

import { NOT_READY } from '../../core/operators.js';
import { checkStatement } from '../driver.js';
import { GroupTable } from '../group-table.js';
import { BATCH_ROWS, sliceBatch, slotBytes } from '../vectors.js';

/** @typedef {import('../../core/columns.js').Batch} Batch */
/** @typedef {import('../expressions.js').CompiledExpression} CompiledExpression */

/**
 * One aggregate call, ready to run.
 * @typedef {object} AggregateStep
 * @property {import('../../core/functions.js').GroupedAggregate<any>} aggregate The five parts of the aggregate.
 * @property {Array<CompiledExpression>} args The arguments, over the input's columns. Empty for COUNT(*).
 */

/**
 * Creates the hash aggregation operator.
 *
 * Grain of the output: one row for each distinct combination of key values, in the
 * order in which the combinations first appear. Without keys the output is one row,
 * also when the input has no rows, as the SQL standard rules for an aggregate without GROUP BY.
 * @param {import('../../core/operators.js').Operator} input The operator that supplies the rows.
 * @param {Array<CompiledExpression>} keys The GROUP BY expressions. Two NULLs fall into one group.
 * @param {Array<AggregateStep>} steps The aggregate calls.
 * @param {Array<import('../../core/columns.js').ColumnSchema>} schema The output columns: one for each key, then one for each aggregate.
 * @returns {import('../../core/operators.js').Operator}
 */
export function aggregateOperator(input, keys, steps, schema) {
    /** @type {import('../../core/operators.js').ExecutionContext|null} */
    let context = null;
    /** @type {GroupTable|null} */
    let table = null;
    /** @type {Array<unknown>} */
    let states = [];
    // Without keys every row belongs to group 0.
    let noGroups = new Int32Array(BATCH_ROWS);
    /** @type {Batch|null} */
    let output = null;
    let emitted = 0;
    let reservedBytes = 0;

    /**
     * Reserves the memory that the group table and the aggregate states gained since the last call.
     * @param {import('../../core/operators.js').ExecutionContext} executionContext
     * @throws {import('../../core/errors.js').TallykeetError} With the code RESOURCE_LIMIT when the statement's memory limit would be passed.
     */
    const reserveGrowth = (executionContext) => {
        let heldBytes = table === null ? 0 : table.bytes;
        steps.forEach((step, index) => {
            heldBytes += step.aggregate.bytes(states[index]);
        });
        if (heldBytes > reservedBytes) {
            executionContext.reserve(heldBytes - reservedBytes);
            reservedBytes = heldBytes;
        }
    };

    /**
     * Adds one batch to the groups.
     * @param {Batch} batch
     * @param {import('../../core/operators.js').ExecutionContext} executionContext
     */
    const consume = (batch, executionContext) => {
        const length = batch.length;
        /** @type {Int32Array} */
        let groups = noGroups;
        let groupCount = 1;
        if (table !== null) {
            groups = table.assign(keys.map((key) => key.evaluate(batch, executionContext)), length);
            groupCount = table.count;
        } else if (noGroups.length < length) {
            noGroups = new Int32Array(length);
            groups = noGroups;
        }
        steps.forEach((step, index) => {
            step.aggregate.step(states[index], groupCount, groups, length, step.args.map((arg) => arg.evaluate(batch, executionContext)));
        });
        reserveGrowth(executionContext);
    };

    return {
        name: 'hash aggregate',
        schema,
        open(executionContext) {
            context = executionContext;
            table = keys.length === 0 ? null : new GroupTable(keys.map((key) => key.type));
            states = steps.map((step) => step.aggregate.init());
            output = null;
            emitted = 0;
            input.open(executionContext);
            reserveGrowth(executionContext);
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
                    consume(batch, context);
                    return NOT_READY;
                }
                const groupCount = table === null ? 1 : table.count;
                // The result holds one slot for each group in every column, and a validity bitmap at most.
                // It stays until its last batch is handed on, so it is counted before it is built.
                const outputBytes = schema.reduce((bytes, column) => bytes + groupCount * slotBytes(column.type) + ((groupCount + 7) >> 3), 0);
                const executionContext = context;
                executionContext.reserve(outputBytes);
                reservedBytes += outputBytes;
                const keyColumns = table === null ? [] : table.keyVectors();
                const work = {
                    check: () => checkStatement(executionContext),
                    reserve(/** @type {number} */ bytes) {
                        executionContext.reserve(bytes);
                        reservedBytes += bytes;
                    }
                };
                output = { length: groupCount, columns: [...keyColumns, ...steps.map((step, index) => step.aggregate.final(states[index], groupCount, work))] };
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
            table = null;
            states = [];
            output = null;
        }
    };
}
