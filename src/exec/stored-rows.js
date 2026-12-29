// This file is part of Tallykeet
// src/exec/stored-rows.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Runs the end of a statement that changes the session: it stores the rows of its query, applies the change, and creates a result without columns.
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


import { checkStatement } from './driver.js';
import { BATCH_ROWS, concatVectors, constantVector, isValid, scatter, sliceVector, slotBytes, vectorBytes } from './vectors.js';

/** @typedef {import('../core/columns.js').Batch} Batch */
/** @typedef {import('../core/columns.js').ColumnSchema} ColumnSchema */
/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */

/**
 * @param {ColumnVector} vector
 * @returns {boolean} True when a row of the vector is NULL.
 */
function hasNull(vector) {
    for (let row = 0; row < vector.length; row += 1) {
        if (!isValid(vector.validity, row)) {
            return true;
        }
    }
    return false;
}

/**
 * Creates the store that keeps the rows of a query as a table keeps them: in batches of BATCH_ROWS rows, of which only the last can
 * be shorter, in arrays that nothing else holds. An operator can return small batches, or batches that share memory with another table.
 * @param {ReadonlyArray<ColumnSchema>} columns The columns of every batch.
 * @param {import('../core/operators.js').ExecutionContext} context Counts the stored rows toward the memory limit of the statement, before they are copied.
 * @returns {{add: (batch: Batch) => void, finish: () => {batches: Array<Batch>, rowCount: number}}}
 */
export function createRowStore(columns, context) {
    /** @type {Array<Batch>} */
    const batches = [];
    // The batch that is being filled. Its columns start with NULL in every row.
    /** @type {Array<ColumnVector>|null} */
    let open = null;
    let openRows = 0;
    let rowCount = 0;

    /** Closes the batch that is being filled. */
    const closeBatch = () => {
        if (open === null) {
            return;
        }
        const length = openRows;
        const stored = open.map((vector) => {
            const own = length === BATCH_ROWS ? vector : concatVectors(vector.type, [sliceVector(vector, 0, length)]);
            return hasNull(own) ? own : { ...own, validity: null };
        });
        // The slots were counted when the rows arrived. The text and the marks of NULL are known only now.
        context.reserve(stored.reduce((total, vector) => total + Math.max(0, vectorBytes(vector) - length * slotBytes(vector.type)), 0));
        batches.push({ length, columns: stored });
        open = null;
        openRows = 0;
    };

    return {
        add(batch) {
            context.reserve(batch.length * columns.reduce((total, { type }) => total + slotBytes(type), 0));
            rowCount += batch.length;
            for (let start = 0; start < batch.length;) {
                const target = open ?? columns.map(({ type }) => constantVector(type, null, BATCH_ROWS));
                open = target;
                const offset = openRows;
                const count = Math.min(BATCH_ROWS - offset, batch.length - start);
                const places = Int32Array.from({ length: count }, (_, row) => offset + row);
                batch.columns.forEach((vector, index) => scatter(target[index], places, sliceVector(vector, start, start + count)));
                start += count;
                openRows += count;
                if (openRows === BATCH_ROWS) {
                    closeBatch();
                }
            }
        },
        finish() {
            closeBatch();
            return { batches, rowCount };
        }
    };
}

/**
 * Creates the operator behind a statement that runs no query. It returns no rows, and it lets such a statement
 * pass through the same drivers and the same checks as every other one.
 * @returns {import('../core/operators.js').Operator}
 */
export function noRowsOperator() {
    return { name: 'no rows', schema: [], open() {}, next: () => null, close() {} };
}

/**
 * Creates the object that takes the batches of a statement that changes the session. It stands in the place of the collector of a result.
 * @param {import('../catalog/changes.js').PlannedChange} change
 * @param {import('../core/operators.js').ExecutionContext} context The context of the statement, for its limits.
 * @param {() => void} checkSession Throws when the session was closed while the statement ran.
 * @param {import('./result.js').ExportTable} exportTable Runs an exporter over the result, which has no rows.
 * @returns {{add: (batch: Batch) => void, finish: (diagnostics: Array<import('../core/diagnostics.js').Diagnostic>) => import('../database.js').QueryResult}}
 *     finish applies the change and returns a result without columns and without rows. When it throws, nothing has changed.
 */
export function createChangeCollector(change, context, checkSession, exportTable) {
    const store = change.columns === null ? null : createRowStore(change.columns, context);
    return {
        add(batch) {
            if (store !== null) {
                store.add(batch);
            }
        },
        finish(diagnostics) {
            const stored = store === null ? null : store.finish();
            // From here on nothing pauses, so a request to cancel comes either before the change or after it.
            const check = () => {
                checkStatement(context);
                checkSession();
            };
            check();
            return {
                columns: [],
                rowCount: 0,
                diagnostics,
                change: change.apply(stored, check),
                export: (format, options, settings) => exportTable({ schema: [], vectors: [], rowCount: 0 }, format, options, settings),
                toRows: () => [],
                toColumns: () => ({})
            };
        }
    };
}
