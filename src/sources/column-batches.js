// This file is part of Tallykeet
// src/sources/column-batches.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Creates the source that reads a table which the engine holds as batches of columns.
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
import { vectorBytes } from '../exec/vectors.js';

/**
 * Creates a source over batches of columns that the engine holds itself, such as the rows of an imported file.
 *
 * Grain: one row for each row of the batches, in their order.
 * @param {ReadonlyArray<import('../core/columns.js').ColumnSchema>} schema The columns of every batch, in order.
 * @param {ReadonlyArray<import('../core/columns.js').Batch>} batches The rows. Each batch holds every column of the schema.
 * @param {number} rowCount The number of rows in all batches together.
 * @returns {import('../core/sources.js').Source}
 */
export function createColumnBatchSource(schema, batches, rowCount) {
    const positions = new Map(schema.map((column, index) => [column.name, index]));
    // The memory that each column holds over all batches, so that a scan can count the columns it reads.
    const columnBytes = schema.map((_, index) => batches.reduce((total, batch) => total + vectorBytes(batch.columns[index]), 0));
    return {
        describe: () => ({ schema: [...schema], estimatedRows: rowCount }),
        scan(request) {
            const indexes = request.columns.map((name) => {
                const index = positions.get(name);
                if (index === undefined) {
                    throw internalError('A scan asked a stored table for a column that the table does not have.');
                }
                return index;
            });
            if (request.reserve !== undefined) {
                request.reserve(indexes.reduce((total, index) => total + columnBytes[index], 0));
            }
            return {
                applied: { filters: [], order: false, limit: false },
                batches: (function* batchesOf() {
                    for (const batch of batches) {
                        yield { length: batch.length, columns: indexes.map((index) => batch.columns[index]) };
                    }
                })()
            };
        }
    };
}
