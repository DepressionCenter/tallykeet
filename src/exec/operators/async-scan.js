// This file is part of Tallykeet
// src/exec/operators/async-scan.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: The plan operator that reads the columns a statement needs from a source that answers asynchronously.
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
import { BATCH_ROWS, sliceBatch } from '../vectors.js';

/**
 * Creates the operator that reads an asynchronous source. It is an ordinary operator, so every
 * other operator can read from it. While the source works on its answer, the operator returns
 * NOT_READY and tells the driver what it waits for.
 *
 * The operator asks for one batch at a time, and it asks for the next one only when the operators above have taken all
 * rows of the last one. It therefore holds one batch of the source at most, whatever the size of the table.
 * The source is first called when the first row is needed, so a join reads its two inputs one after the other.
 * @param {import('../../core/sources.js').CheckedSource} source The source to read.
 * @param {Array<import('../../core/columns.js').ColumnSchema>} schema The columns to read, in the order of the batches.
 * @returns {import('../../core/operators.js').Operator}
 */
export function asyncScanOperator(source, schema) {
    /** @type {import('../../core/operators.js').ExecutionContext|null} */
    let context = null;
    /** @type {import('../../core/sources.js').CheckedScan|null} */
    let scan = null;
    /** @type {Promise<void>|null} */
    let waiting = null;
    /** @type {{error: unknown}|null} */
    let failure = null;
    let finished = false;
    // The batch that the operators above are reading, and the first row that they have not taken.
    /** @type {import('../../core/columns.js').Batch|null} */
    let current = null;
    let position = 0;
    let batchBytes = 0;
    // What the source counted for storage of its own. It stays counted until the scan ends.
    let sourceBytes = 0;

    /**
     * Asks the source for its next batch.
     * @param {import('../../core/sources.js').CheckedScan} from
     * @returns {Promise<void>} It never fails.
     */
    const fetchNext = async (from) => {
        try {
            const batch = await from.next();
            // The statement can end while the source still works on an answer.
            if (scan === from) {
                current = batch;
                position = 0;
                finished = batch === null;
            }
        } catch (error) {
            if (scan === from) {
                failure = { error };
            }
        }
        // The driver calls next after this promise is kept, and next then asks for another batch.
        if (scan === from) {
            waiting = null;
        }
    };

    return {
        name: 'asynchronous scan',
        schema,
        open(executionContext) {
            context = executionContext;
            failure = null;
            finished = false;
            scan = source.scan({
                columns: schema,
                reserve(bytes) {
                    // The code of the source can still run after the statement has ended. There is nothing to count then.
                    if (context === executionContext) {
                        executionContext.reserve(bytes);
                        sourceBytes += bytes;
                    }
                },
                hold(bytes) {
                    executionContext.reserve(bytes);
                    batchBytes += bytes;
                }
            });
        },
        next() {
            if (context === null || scan === null) {
                return null;
            }
            if (failure !== null) {
                throw failure.error;
            }
            if (current !== null) {
                if (position < current.length) {
                    const end = Math.min(position + BATCH_ROWS, current.length);
                    const part = position === 0 && end === current.length ? current : sliceBatch(current, position, end);
                    position = end;
                    return part;
                }
                current = null;
                context.release(batchBytes);
                batchBytes = 0;
            }
            if (finished) {
                return null;
            }
            waiting ??= fetchNext(scan);
            context.waitFor(waiting);
            return NOT_READY;
        },
        close() {
            if (scan !== null) {
                scan.end();
            }
            if (context !== null) {
                context.release(batchBytes + sourceBytes);
            }
            context = null;
            scan = null;
            current = null;
            waiting = null;
            batchBytes = 0;
            sourceBytes = 0;
        }
    };
}
