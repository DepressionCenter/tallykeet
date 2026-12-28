// This file is part of Tallykeet
// tests/harness/lib/compare-rows.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Turns result values into a comparable form and compares result rows with expected rows.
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

// Numbers are compared after rounding to this many decimal places, because engines
// differ in the last digits of averages and other floating-point results.
export const COMPARED_DECIMAL_PLACES = 4;

/**
 * Rounds a number for comparison. NaN and the infinities become the texts "NaN",
 * "Infinity", and "-Infinity". JSON writes all three as null, so a number that is not
 * finite would otherwise look the same as an SQL NULL.
 * @param {number} value A number from an engine's result row.
 * @returns {number|string} The rounded number, or the text form of a number that is not finite.
 */
function normalizeNumber(value) {
    const scale = 10 ** COMPARED_DECIMAL_PLACES;
    return Number.isFinite(value) ? Math.round(value * scale) / scale : String(value);
}

/**
 * Turns one result value into the form that expected rows use.
 * @param {unknown} value A value from an engine's result row.
 * @returns {string|number|boolean|null} NULL and undefined become null. A bigint or a
 *     decimal object becomes a number. Numbers are rounded. NaN and the infinities become
 *     their text forms, so they never match a NULL. Any other object becomes its text form.
 */
export function normalizeValue(value) {
    if (value === null || value === undefined) {
        return null;
    }
    if (typeof value === 'bigint') {
        return Number(value);
    }
    if (typeof value === 'number') {
        return normalizeNumber(value);
    }
    if (typeof value === 'boolean' || typeof value === 'string') {
        return value;
    }
    if (typeof (/** @type {{toDouble?: unknown}} */ (value)).toDouble === 'function') {
        return normalizeNumber(/** @type {{toDouble: () => number}} */ (value).toDouble());
    }
    const asNumber = Number(String(value));
    return Number.isFinite(asNumber) ? normalizeNumber(asNumber) : String(value);
}

/**
 * Finds the name under which a result row holds a column. Engines differ in the letter
 * case of column names, so the match ignores case when no exact name exists.
 * @param {Record<string, unknown>} row A result row keyed by column name.
 * @param {string} column The column name the probe asked for.
 * @returns {string|undefined} The row's own name for the column, or undefined when the
 *     row is not an object or has no such column.
 */
export function findColumnName(row, column) {
    if (row === null || typeof row !== 'object') {
        return undefined;
    }
    if (Object.prototype.hasOwnProperty.call(row, column)) {
        return column;
    }
    const wanted = column.toLowerCase();
    return Object.keys(row).find((name) => name.toLowerCase() === wanted);
}

/**
 * Turns an engine's result into rows of normalized values in the probe's column order.
 * A row that lacks a requested column is an error. It must not count as a NULL,
 * because a result with no columns at all would then pass every probe that expects NULL.
 * @param {Array<Record<string, unknown>>} resultRows Rows as the engine returned them.
 * @param {string[]} columns Column names in the order the expected rows list them.
 * @returns {Array<Array<string|number|boolean|null>>} Comparable rows.
 * @throws {TypeError} When the result is not an array, a row is not an object, or a row
 *     lacks one of the columns.
 */
export function normalizeRows(resultRows, columns) {
    if (!Array.isArray(resultRows)) {
        throw new TypeError('The engine returned a result that is not an array of rows.');
    }
    return resultRows.map((row, rowIndex) => columns.map((column) => {
        if (row === null || typeof row !== 'object') {
            throw new TypeError(`Row ${rowIndex + 1} of the result is not an object keyed by column name.`);
        }
        const name = findColumnName(row, column);
        if (name === undefined) {
            throw new TypeError(`Row ${rowIndex + 1} of the result has no column named "${column}".`);
        }
        return normalizeValue(row[name]);
    }));
}

/**
 * Writes rows as text for comparison. A number that is not finite is written as its
 * text form, because JSON would write it as null and it would then match an SQL NULL.
 * @param {Array<Array<unknown>>} rows Rows of values.
 * @returns {string} One text that is equal for equal rows.
 */
function rowsAsText(rows) {
    return JSON.stringify(rows, (key, value) => (typeof value === 'number' && !Number.isFinite(value) ? String(value) : value));
}

/**
 * Compares two lists of normalized rows. Row order matters, because every probe fixes it.
 * @param {Array<Array<unknown>>} actual Rows from the engine.
 * @param {Array<Array<unknown>>} expected Rows the probe requires.
 * @returns {boolean} True when both lists hold the same values in the same order.
 */
export function rowsMatch(actual, expected) {
    return rowsAsText(actual) === rowsAsText(expected);
}
