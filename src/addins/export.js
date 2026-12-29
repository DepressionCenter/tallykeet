// This file is part of Tallykeet
// src/addins/export.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Runs an exporter over the rows of a result and checks what it returns.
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

import { BATCH_ROWS, concatVectors, sliceVector } from '../exec/vectors.js';
import { createBoundary, limitWork } from './foreign-code.js';

/**
 * The rows of a result, as the exporters read them.
 * @typedef {object} ResultTable
 * @property {ReadonlyArray<import('../core/columns.js').ColumnSchema>} schema
 * @property {ReadonlyArray<import('../core/columns.js').ColumnVector>} vectors One whole column for each entry of the schema.
 * @property {number} rowCount
 */

/**
 * Gives a copied column descriptions of its types that nothing else uses, so that an exporter cannot change the type of the result.
 * @param {import('../core/columns.js').ColumnVector} vector
 * @returns {import('../core/columns.js').ColumnVector}
 */
function withOwnTypes(vector) {
    const own = { ...vector, type: { ...vector.type } };
    return vector.children === undefined ? own : { ...own, children: vector.children.map(withOwnTypes) };
}

/**
 * Runs an exporter over a result.
 *
 * The exporter gets copies of the columns, one batch at a time, so it cannot change the result.
 * @param {import('./registry.js').InstalledExporter} installed The exporter and the add-in that supplied it.
 * @param {ResultTable} table
 * @param {Record<string, unknown>} options The options of the exporter.
 * @param {import('../core/operators.js').ExecutionContext} context Supplies the limits, the signal, and the elapsed time of the export.
 * @returns {Promise<string|Uint8Array>} The text, or a copy of the bytes.
 * @throws {import('../core/errors.js').TallykeetError} With the code SOURCE_FAILED when an exporter of an add-in fails or returns
 *     something else, RESOURCE_LIMIT, CANCELLED, and any code of a built-in exporter.
 */
export function runExporter(installed, table, options, context) {
    const boundary = createBoundary(`The exporter "${installed.name}" of the add-in "${installed.addinName}"`, installed.builtIn);
    const { hold, check, pause, addinContext, run } = limitWork(boundary, context, 'The export', 'Export fewer rows');
    const { schema, vectors, rowCount } = table;
    const batches = (async function* batchesOf() {
        for (let start = 0; start < rowCount; start += BATCH_ROWS) {
            const end = Math.min(start + BATCH_ROWS, rowCount);
            await pause();
            yield { length: end - start, columns: vectors.map((vector) => withOwnTypes(concatVectors(vector.type, [sliceVector(vector, start, end)]))) };
        }
    })();
    return run(async () => {
        const result = { schema: schema.map(({ name, type, nullable }) => ({ name, type: { ...type }, nullable })), batches };
        const output = await boundary.guarded('wrote the result', () => installed.write.call(installed.exporter, result, options, addinContext));
        check();
        if (typeof output === 'string') {
            hold(2 * output.length);
            return output;
        }
        if (!(output instanceof Uint8Array)) {
            throw boundary.failed('returned neither text nor bytes.');
        }
        hold(output.byteLength);
        return new Uint8Array(output);
    });
}
