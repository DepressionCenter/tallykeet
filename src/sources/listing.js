// This file is part of Tallykeet
// src/sources/listing.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Builds a small table that the engine itself fills, such as the list of tables that SHOW TABLES returns.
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

import { DEFAULT_SCHEMA, RELATION_KINDS } from '../core/catalog.js';
import { allocateValues, BATCH_ROWS, createValidity, makeVector, setNull } from '../exec/vectors.js';
import { createColumnBatchSource } from './column-batches.js';

/** @typedef {import('../core/columns.js').ColumnSchema} ColumnSchema */

/**
 * Creates a relation that holds the given rows. It is not part of the catalog.
 *
 * Grain: one row for each list of values, in the given order.
 * @param {string} name A name for the plan, such as "SHOW TABLES".
 * @param {ReadonlyArray<ColumnSchema>} columns
 * @param {ReadonlyArray<ReadonlyArray<string|number|boolean|null>>} rows The values of each row, in the order of the columns.
 * @returns {import('../core/catalog.js').RelationEntry}
 */
export function createListing(name, columns, rows) {
    /** @type {Array<import('../core/columns.js').Batch>} */
    const batches = [];
    for (let start = 0; start < rows.length; start += BATCH_ROWS) {
        const part = rows.slice(start, start + BATCH_ROWS);
        batches.push({
            length: part.length,
            columns: columns.map((column, position) => {
                const values = /** @type {Array<string|number>} */ (allocateValues(column.type, part.length));
                /** @type {Uint8Array|null} */
                let validity = null;
                part.forEach((row, index) => {
                    const value = row[position];
                    if (value === null) {
                        validity ??= createValidity(part.length, true);
                        setNull(validity, index);
                    } else {
                        values[index] = typeof value === 'boolean' ? Number(value) : value;
                    }
                });
                return makeVector(column.type, /** @type {Array<string>} */ (values), validity, part.length);
            })
        });
    }
    return {
        schema: DEFAULT_SCHEMA,
        name,
        kind: RELATION_KINDS.TABLE,
        columns: columns.map((column) => ({ ...column })),
        revision: 1,
        hidden: true,
        source: createColumnBatchSource(columns, batches, rows.length)
    };
}
