// This file is part of Tallykeet
// src/exec/operators/table-function.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: The plan operator that calls a table function and reads its rows as batches.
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


import { NULL_HANDLING } from '../../core/functions.js';
import { checkStatement } from '../driver.js';
import { allocateValues, BATCH_ROWS, createValidity, makeVector, setNull, sliceVector, slotBytes, textBytes, valueAt } from '../vectors.js';

/** @typedef {import('../../core/columns.js').ColumnVector} ColumnVector */

/**
 * Creates the operator that reads the rows of a table function.
 *
 * The function is called once, when the first batch is asked for. An argument that is NULL gives no rows, and the
 * function is then not called, unless its signature asks for NULL. The operator reads at most one batch of rows ahead.
 * Between two rows it checks the time limit and a request to cancel, because the code of a host can take any time for a row.
 * Closing the operator closes the iterator, so a function that holds something can release it.
 *
 * Grain: one row for each row of the function, in the order in which the function gives them.
 * @param {import('../../core/functions.js').FunctionEntry} entry A function of the kind TABLE.
 * @param {Array<import('../expressions.js').CompiledExpression>} args The arguments. None of them reads a column.
 * @param {Array<import('../../core/columns.js').ColumnSchema>} schema The columns of the function.
 * @returns {import('../../core/operators.js').Operator}
 */
export function tableFunctionOperator(entry, args, schema) {
    const implementation = /** @type {import('../../core/functions.js').TableFunction} */ (entry.implementation);
    const batchBytes = schema.reduce((bytes, column) => bytes + BATCH_ROWS * slotBytes(column.type) + (BATCH_ROWS >> 3), 0);
    /** @type {import('../../core/operators.js').ExecutionContext|null} */
    let context = null;
    /** @type {Iterator<ReadonlyArray<number|string|boolean|null>>|null} */
    let rows = null;
    let ended = false;

    /**
     * Calls the function.
     * @param {import('../../core/operators.js').ExecutionContext} executionContext
     * @returns {typeof rows} Null when an argument is NULL and the function does not ask for NULL.
     */
    const start = (executionContext) => {
        const values = args.map((arg) => valueAt(arg.evaluate({ length: 1, columns: [] }, executionContext), 0));
        return values.includes(null) && entry.signature.onNull !== NULL_HANDLING.CALL ? null : implementation(...values)[Symbol.iterator]();
    };

    return {
        name: 'table function',
        schema,
        open(executionContext) {
            context = executionContext;
            rows = null;
            ended = false;
        },
        next() {
            if (context === null || ended) {
                return null;
            }
            rows = rows ?? start(context);
            if (rows === null) {
                ended = true;
                return null;
            }
            context.reserveTemporary(batchBytes);
            const values = schema.map((column) => /** @type {Array<number|string>} */ (/** @type {unknown} */ (allocateValues(column.type, BATCH_ROWS))));
            /** @type {Array<Uint8Array|null>} */
            const validity = schema.map(() => null);
            let length = 0;
            while (length < BATCH_ROWS) {
                checkStatement(context);
                const step = rows.next();
                if (step.done === true) {
                    ended = true;
                    break;
                }
                for (let column = 0; column < schema.length; column += 1) {
                    const value = step.value[column];
                    if (value === null) {
                        const bitmap = validity[column] ?? createValidity(BATCH_ROWS, true);
                        setNull(bitmap, length);
                        validity[column] = bitmap;
                    } else {
                        if (typeof value === 'string') {
                            // New text is counted as it arrives, so that a few large values cannot pass the limit unseen.
                            context.reserveTemporary(textBytes(value));
                        }
                        values[column][length] = typeof value === 'boolean' ? Number(value) : value;
                    }
                }
                length += 1;
            }
            if (length === 0) {
                return null;
            }
            return {
                length,
                columns: schema.map((column, index) => {
                    const vector = makeVector(column.type, /** @type {any} */ (values[index]), validity[index], BATCH_ROWS);
                    return length === BATCH_ROWS ? vector : sliceVector(vector, 0, length);
                })
            };
        },
        close() {
            if (rows !== null && typeof rows.return === 'function') {
                rows.return();
            }
            rows = null;
            context = null;
        }
    };
}
