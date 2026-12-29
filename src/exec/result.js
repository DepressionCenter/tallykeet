// This file is part of Tallykeet
// src/exec/result.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Collects the batches of a statement into a result, and turns the result into rows or columns on request.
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


import { hostConverterOf } from '../core/conversions.js';
import { ERROR_CODES, internalError, TallykeetError } from '../core/errors.js';
import { SQL_TYPES } from '../core/types.js';
import { checkStatement } from './driver.js';
import { concatVectors, isValid, slotBytes, valueAt, vectorBytes } from './vectors.js';

/** @typedef {import('../core/columns.js').Batch} Batch */
/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */

// A key that sets the prototype of an object when it is assigned. A column with this
// label is written with defineProperty, so that it becomes an ordinary key.
const PROTOTYPE_KEY = '__proto__';

/**
 * Sets a key of an object, also when the key is one that assignment treats specially.
 * @param {Record<string, unknown>} target
 * @param {string} key
 * @param {unknown} value
 */
function setKey(target, key, value) {
    if (key === PROTOTYPE_KEY) {
        Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
    } else {
        target[key] = value;
    }
}

/**
 * Reads one row of a result column as a JavaScript value.
 * @param {ColumnVector} vector
 * @param {((value: any) => unknown)|null} convert Turns a stored value into the value for the host, or null when they are the same.
 * @param {number} row
 * @returns {unknown} null for a NULL.
 */
function readValue(vector, convert, row) {
    if (!isValid(vector.validity, row)) {
        return null;
    }
    const value = vector.children === undefined ? /** @type {ArrayLike<unknown>} */ (vector.values)[row] : valueAt(vector, row);
    return convert === null ? value : convert(value);
}

/**
 * Says whether any row of a vector is NULL. A vector can have a validity bitmap in which every row has a value.
 * @param {ColumnVector} vector
 * @returns {boolean}
 */
function hasNull(vector) {
    if (vector.validity !== null) {
        for (let row = 0; row < vector.length; row += 1) {
            if (!isValid(vector.validity, row)) {
                return true;
            }
        }
    }
    return false;
}

/**
 * Turns some rows of a result into objects.
 * @param {ReadonlyArray<import('../core/columns.js').ColumnSchema>} columns
 * @param {ReadonlyArray<ColumnVector>} vectors One whole column for each entry of columns.
 * @param {number} start The first row.
 * @param {number} end The row after the last one.
 * @returns {Array<Record<string, unknown>>} One object for each row, with the values in the form that the host gets.
 */
export function rowsBetween(columns, vectors, start, end) {
    /** @type {Array<Record<string, unknown>>} */
    const rows = new Array(end - start);
    for (let index = 0; index < rows.length; index += 1) {
        rows[index] = {};
    }
    columns.forEach((column, position) => {
        const vector = vectors[position];
        const convert = hostConverterOf(column.type);
        const everyRowNull = column.type.name === SQL_TYPES.NULL;
        for (let index = 0; index < rows.length; index += 1) {
            setKey(rows[index], column.name, everyRowNull ? null : readValue(vector, convert, start + index));
        }
    });
    return rows;
}

/**
 * Runs an exporter over the rows of a result.
 * @callback ExportTable
 * @param {import('../addins/export.js').ResultTable} table
 * @param {string} format
 * @param {Record<string, unknown>} [options]
 * @param {import('../database.js').ExportSettings} [settings]
 * @returns {Promise<string|Uint8Array>}
 */

/**
 * Creates the object that gathers the batches of one statement.
 * @param {Array<import('../database.js').ResultColumn>} columns The columns of the result.
 * @param {import('../core/operators.js').ExecutionContext} context The context of the statement, for its limits.
 * @param {number|undefined} maxRows The most rows the result may hold.
 * @param {ExportTable} [exportTable]
 *     Runs an exporter over the rows of the result.
 * @returns {{add: (batch: Batch) => void, finish: (diagnostics: Array<import('../core/diagnostics.js').Diagnostic>) => import('../database.js').QueryResult, finishTable: () => import('../addins/export.js').ResultTable}}
 *     add takes the next batch, finish returns the result, and finishTable returns only its rows, for a caller that hands them on in another form.
 */
export function createResultCollector(columns, context, maxRows, exportTable = async () => { throw internalError('A result was made without a way to export it.'); }) {
    /** @type {Array<Batch>} */
    const batches = [];
    let rowCount = 0;
    /**
     * Joins the batches into one column for each column of the result.
     * @returns {Array<ColumnVector>}
     */
    const joinBatches = () => {
        // The result gets arrays of its own, so that it never shares memory with a registered table.
        // The batches stay in memory until those arrays are complete, so the arrays are counted
        // on top of the batches, before they are built.
        let ownBytes = 0;
        columns.forEach((column, index) => {
            const holdsNull = batches.some((batch) => batch.columns[index].validity !== null);
            ownBytes += rowCount * slotBytes(column.type) + (holdsNull ? (rowCount + 7) >> 3 : 0);
        });
        context.reserve(ownBytes);
        const vectors = columns.map((column, index) => concatVectors(column.type, batches.map((batch) => batch.columns[index])));
        // The result object would keep the batches alive for as long as it lives.
        batches.length = 0;
        // The copy is the last step of a statement, and it can take the statement past a limit like any other step.
        checkStatement(context);
        return vectors;
    };

    return {
        add(batch) {
            rowCount += batch.length;
            if (maxRows !== undefined && rowCount > maxRows) {
                throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT, `The result has more rows than the limit of ${maxRows} that the caller set.`,
                    { suggestion: 'Add LIMIT to the statement, or raise maxRows.' });
            }
            context.reserve(batch.columns.reduce((total, column) => total + vectorBytes(column), 0));
            batches.push(batch);
        },
        finishTable() {
            const vectors = joinBatches();
            return { schema: columns, vectors, rowCount };
        },
        finish(diagnostics) {
            const vectors = joinBatches();
            return {
                columns,
                rowCount,
                diagnostics,
                change: null,
                export: (format, options, settings) => exportTable({ schema: columns, vectors, rowCount }, format, options, settings),
                toRows: () => rowsBetween(columns, vectors, 0, rowCount),
                toColumns() {
                    /** @type {Record<string, unknown>} */
                    const byName = {};
                    columns.forEach((column, index) => {
                        const vector = vectors[index];
                        const convert = hostConverterOf(column.type);
                        const everyRowNull = column.type.name === SQL_TYPES.NULL;
                        if (convert === null && !everyRowNull && !Array.isArray(vector.values) && !hasNull(vector)) {
                            setKey(byName, column.name, vector.values);
                            return;
                        }
                        const values = new Array(rowCount);
                        for (let row = 0; row < rowCount; row += 1) {
                            values[row] = everyRowNull ? null : readValue(vector, convert, row);
                        }
                        setKey(byName, column.name, values);
                    });
                    return byName;
                }
            };
        }
    };
}
