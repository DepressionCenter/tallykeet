// This file is part of Tallykeet
// src/exec/result-handle.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Keeps the rows of a result in the engine and hands them to the host one page at a time.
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

import { ERROR_CODES, TallykeetError } from '../core/errors.js';
import { rowsBetween } from './result.js';

/** @typedef {import('../database.js').ResultHandle} ResultHandle */

/**
 * Checks an argument of page.
 * @param {unknown} value
 * @param {string} what What the value stands for, at the start of a sentence.
 * @throws {TallykeetError} With the code INVALID_ARGUMENT.
 */
function checkCount(value, what) {
    if (!Number.isSafeInteger(value) || /** @type {number} */ (value) < 0) {
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `${what} of a page must be a whole number that is not negative.`,
            { suggestion: 'For example, page(0, 20) returns the first 20 rows.' });
    }
}

/**
 * Creates the handle of a result. The engine turns rows into objects only when a page asks for them, so a long result costs the host
 * no more objects than it shows.
 * @param {import('../addins/export.js').ResultTable & {schema: Array<import('../database.js').ResultColumn>}} table The rows. The handle gives them up when it is closed.
 * @param {Array<import('../core/diagnostics.js').Diagnostic>} diagnostics
 * @param {import('./result.js').ExportTable} exportTable
 * @param {(handle: ResultHandle) => void} onClose Runs once, when the handle is closed.
 * @returns {ResultHandle}
 */
export function createResultHandle(table, diagnostics, exportTable, onClose) {
    const { schema, rowCount } = table;
    /** @type {typeof table|null} */
    let held = table;
    const heldTable = () => {
        if (held === null) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'This result is closed.', { suggestion: 'Run the statement again with openResult.' });
        }
        return held;
    };
    /** @type {ResultHandle} */
    const handle = {
        columns: schema,
        rowCount,
        diagnostics,
        async page(offset, count) {
            const { vectors } = heldTable();
            checkCount(offset, 'The first row');
            checkCount(count, 'The number of rows');
            const start = Math.min(offset, rowCount);
            return rowsBetween(schema, vectors, start, start + Math.min(count, rowCount - start));
        },
        async export(format, options, settings) {
            return exportTable(heldTable(), format, options, settings);
        },
        async close() {
            if (held !== null) {
                held = null;
                onClose(handle);
            }
        }
    };
    return handle;
}
