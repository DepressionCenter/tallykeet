// This file is part of Tallykeet
// src/exec/operators/scan.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: The plan operator that reads the columns a statement needs from a source.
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


import { ERROR_CODES, TallykeetError } from '../../core/errors.js';

/** @typedef {import('../../core/columns.js').Batch} Batch */

/**
 * Creates the operator that reads a source that answers on the calling thread.
 * @param {import('../../core/sources.js').Source} source The source to read.
 * @param {Array<import('../../core/columns.js').ColumnSchema>} schema The columns to read, in the order of the batches.
 * @returns {import('../../core/operators.js').Operator}
 */
export function scanOperator(source, schema) {
    /** @type {Iterator<Batch>|null} */
    let batches = null;
    /** @type {import('../../core/operators.js').ExecutionContext|null} */
    let context = null;
    // What the source counted toward the memory limit of the statement during this scan.
    let reservedBytes = 0;
    return {
        name: 'scan',
        schema,
        open(executionContext) {
            context = executionContext;
            reservedBytes = 0;
            const scan = source.scan({
                columns: schema.map((column) => column.name),
                signal: executionContext.signal,
                reserve(bytes) {
                    // A source can be code of the host. A count that is not a number of bytes would spoil the total.
                    if (typeof bytes !== 'number' || !(bytes >= 0) || bytes === Infinity) {
                        throw new TallykeetError(ERROR_CODES.SOURCE_FAILED, 'A source counted an amount of memory that is not a number of bytes.');
                    }
                    executionContext.reserve(bytes);
                    reservedBytes += bytes;
                }
            });
            batches = scan.batches[Symbol.iterator]();
        },
        next() {
            if (batches === null) {
                return null;
            }
            const step = batches.next();
            return step.done === true ? null : step.value;
        },
        close() {
            if (batches !== null && typeof batches.return === 'function') {
                batches.return();
            }
            batches = null;
            if (context !== null) {
                context.release(reservedBytes);
            }
            context = null;
            reservedBytes = 0;
        }
    };
}

/**
 * Creates the operator behind a SELECT without FROM. It returns one row that has no columns.
 * @returns {import('../../core/operators.js').Operator}
 */
export function singleRowOperator() {
    let done = false;
    return {
        name: 'single row',
        schema: [],
        open() {
            done = false;
        },
        next() {
            if (done) {
                return null;
            }
            done = true;
            return { length: 1, columns: [] };
        },
        close() {
            done = true;
        }
    };
}
