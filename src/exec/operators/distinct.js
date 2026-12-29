// This file is part of Tallykeet
// src/exec/operators/distinct.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Returns each different row once.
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
import { GroupTable } from '../group-table.js';
import { copyBytes, gatherBatch } from '../vectors.js';

/**
 * Creates the operator that returns each different row once, for SELECT DISTINCT and for UNION.
 *
 * Two rows are equal when every column is equal or is NULL in both, as in GROUP BY. The first of the equal
 * rows passes, so the rows keep the order in which they arrive, and the operator needs no batch after the current one.
 * @param {import('../../core/operators.js').Operator} input The operator that supplies the rows.
 * @returns {import('../../core/operators.js').Operator}
 */
export function distinctOperator(input) {
    /** @type {import('../../core/operators.js').ExecutionContext|null} */
    let context = null;
    /** @type {GroupTable|null} */
    let table = null;
    let reservedBytes = 0;
    return {
        name: 'distinct',
        schema: input.schema,
        open(executionContext) {
            context = executionContext;
            table = new GroupTable(input.schema.map((column) => column.type));
            input.open(executionContext);
        },
        next() {
            const batch = input.next();
            if (batch === null || batch === NOT_READY || context === null || table === null) {
                return batch;
            }
            let seen = table.count;
            const groups = table.assign(batch.columns, batch.length);
            if (table.bytes > reservedBytes) {
                context.reserve(table.bytes - reservedBytes);
                reservedBytes = table.bytes;
            }
            const rows = new Int32Array(batch.length);
            let count = 0;
            for (let row = 0; row < batch.length; row += 1) {
                // The table numbers its groups in the order in which they appear, so a new group has the next number.
                if (groups[row] === seen) {
                    rows[count] = row;
                    count += 1;
                    seen += 1;
                }
            }
            if (count === batch.length) {
                return batch;
            }
            if (count === 0) {
                return NOT_READY;
            }
            context.reserveTemporary(copyBytes(batch.columns, count));
            return gatherBatch(batch, rows, count);
        },
        close() {
            input.close();
            if (context !== null) {
                context.release(reservedBytes);
            }
            context = null;
            reservedBytes = 0;
            table = null;
        }
    };
}
