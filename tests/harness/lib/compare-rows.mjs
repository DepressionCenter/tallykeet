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
 * Turns one result value into the form that expected rows use.
 * @param {unknown} value A value from an engine's result row.
 * @returns {string|number|boolean|null} NULL and undefined become null. A bigint or a
 *     decimal object becomes a number. Numbers are rounded. NaN becomes the text "NaN",
 *     because JSON cannot hold it. Any other object becomes its text form.
 */
export function normalizeValue(value) {
    const scale = 10 ** COMPARED_DECIMAL_PLACES;
    if (value === null || value === undefined) {
        return null;
    }
    if (typeof value === 'bigint') {
        return Number(value);
    }
    if (typeof value === 'number') {
        return Number.isNaN(value) ? 'NaN' : Math.round(value * scale) / scale;
    }
    if (typeof value === 'boolean' || typeof value === 'string') {
        return value;
    }
    if (typeof (/** @type {{toDouble?: unknown}} */ (value)).toDouble === 'function') {
        return Math.round(/** @type {{toDouble: () => number}} */ (value).toDouble() * scale) / scale;
    }
    const asNumber = Number(String(value));
    return Number.isFinite(asNumber) ? Math.round(asNumber * scale) / scale : String(value);
}

/**
 * Reads one column from a result row. Engines differ in the letter case of column names.
 * @param {Record<string, unknown>} row A result row keyed by column name.
 * @param {string} column The column name the probe asked for.
 * @returns {unknown} The value, or undefined when the row has no such column.
 */
export function readColumn(row, column) {
    if (row === null || typeof row !== 'object') {
        return undefined;
    }
    if (Object.prototype.hasOwnProperty.call(row, column)) {
        return row[column];
    }
    const wanted = column.toLowerCase();
    const match = Object.keys(row).find((name) => name.toLowerCase() === wanted);
    return match === undefined ? undefined : row[match];
}

/**
 * Turns an engine's result into rows of normalized values in the probe's column order.
 * @param {Array<Record<string, unknown>>} resultRows Rows as the engine returned them.
 * @param {string[]} columns Column names in the order the expected rows list them.
 * @returns {Array<Array<string|number|boolean|null>>} Comparable rows.
 * @throws {TypeError} When the result is not an array.
 */
export function normalizeRows(resultRows, columns) {
    if (!Array.isArray(resultRows)) {
        throw new TypeError('The engine returned a result that is not an array of rows.');
    }
    return resultRows.map((row) => columns.map((column) => normalizeValue(readColumn(row, column))));
}

/**
 * Compares two lists of normalized rows. Row order matters, because every probe fixes it.
 * @param {Array<Array<unknown>>} actual Rows from the engine.
 * @param {Array<Array<unknown>>} expected Rows the probe requires.
 * @returns {boolean} True when both lists hold the same values in the same order.
 */
export function rowsMatch(actual, expected) {
    return JSON.stringify(actual) === JSON.stringify(expected);
}
