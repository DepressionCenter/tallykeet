// This file is part of Tallykeet
// tests/harness/lib/compare-outcomes.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Runs a statement on the engine and on the slow interpreter, and lists every difference between the two outcomes.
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

import { Database, TallykeetError } from '../../../src/index.js';
import { SQL_TYPES } from '../../../src/core/types.js';
import { runSlowly } from '../reference/slow-interpreter.mjs';

/**
 * How a statement ended on one of the two paths.
 * @typedef {object} Outcome
 * @property {string|null} error The code of the error that ended the statement, or null for a result.
 * @property {Array<{name: string, type: string}>} columns
 * @property {Array<Array<unknown>>} rows
 * @property {Record<string, number>} diagnostics For each diagnostic code, the number of rows it counts.
 * @property {boolean} ordered True when the order of the rows is part of the result.
 */

// Two DOUBLE values agree when they differ by no more than this absolute amount plus this
// share of the larger one. Section 22.2 of the specification sets both numbers.
const ABSOLUTE_TOLERANCE = 1e-12;
const RELATIVE_TOLERANCE = 1e-9;

/**
 * Turns a thrown value into an outcome. Only an error of the engine is an outcome of a
 * statement. Anything else is a defect in the code that ran, so it is thrown again.
 * @param {unknown} error
 * @returns {Outcome}
 */
function failed(error) {
    if (!(error instanceof TallykeetError)) {
        throw error;
    }
    return { error: error.code, columns: [], rows: [], diagnostics: {}, ordered: false };
}

/**
 * @param {ReadonlyArray<{code: string, count: number}>} diagnostics
 * @returns {Record<string, number>}
 */
function countsByCode(diagnostics) {
    /** @type {Record<string, number>} */
    const counts = {};
    for (const diagnostic of diagnostics) {
        counts[diagnostic.code] = (counts[diagnostic.code] ?? 0) + diagnostic.count;
    }
    return counts;
}

/**
 * Turns a result of the engine into an outcome.
 * @param {import('../../../src/database.js').QueryResult} result
 * @returns {Outcome}
 */
function outcomeOf(result) {
    const columns = result.columns.map((column) => ({ name: column.name, type: column.type.name }));
    return {
        error: null,
        columns,
        rows: result.toRows().map((row) => columns.map((column) => row[column.name])),
        diagnostics: countsByCode(result.diagnostics),
        ordered: false
    };
}

/**
 * Creates a database of the engine that holds the given tables.
 * @param {Record<string, Array<Record<string, unknown>>>} tables The rows of each table, by table name.
 * @param {import('../../../src/database.js').DatabaseOptions} [options]
 * @returns {Database}
 */
export function databaseOf(tables, options) {
    const database = new Database(options);
    for (const [name, rows] of Object.entries(tables)) {
        database.register(name, rows);
    }
    return database;
}

/**
 * Runs a statement on the calling thread of the engine.
 * @param {Database} database
 * @param {string} sql
 * @param {Array<unknown>} [params] The values of the parameters of the statement.
 * @returns {Outcome}
 */
export function runOnEngine(database, sql, params) {
    try {
        return outcomeOf(database.querySync(sql, params));
    } catch (error) {
        return failed(error);
    }
}

/**
 * Runs a statement through the asynchronous driver of the engine.
 * @param {Database} database
 * @param {string} sql
 * @returns {Promise<Outcome>}
 */
export async function runOnEngineAsync(database, sql) {
    try {
        return outcomeOf(await database.query(sql));
    } catch (error) {
        return failed(error);
    }
}

/**
 * Runs a statement on the slow interpreter.
 * @param {Record<string, Array<Record<string, unknown>>>} tables
 * @param {string} sql
 * @param {Array<unknown>} [params] The values of the parameters of the statement.
 * @param {{timeZone?: string, clock?: {now: () => number}, before?: Array<string>, functions?: ReadonlyArray<import('../../../src/core/functions.js').FunctionEntry>}} [options] The options of the Database that ran the statement,
 *     the statements that changed its session before, and the entries of the functions of the host.
 * @returns {Outcome}
 */
export function runOnInterpreter(tables, sql, params, options) {
    try {
        const result = runSlowly(sql, tables, params, options);
        return { error: null, columns: result.columns, rows: result.rows, diagnostics: countsByCode(result.diagnostics), ordered: result.ordered };
    } catch (error) {
        return failed(error);
    }
}

/**
 * Says whether two values of one result column agree.
 * @param {unknown} left
 * @param {unknown} right
 * @param {string} type The SQL type name of the column.
 * @returns {boolean} NULL agrees only with NULL. Two JavaScript dates agree when they hold the same instant. NaN agrees with NaN, and negative zero with zero.
 *     Two DOUBLE values agree within the tolerance of section 22.2 of the specification.
 */
export function valuesAgree(left, right, type) {
    if (left instanceof Date && right instanceof Date) {
        return left.getTime() === right.getTime();
    }
    if (typeof left !== 'number' || typeof right !== 'number') {
        return left === right;
    }
    if (Number.isNaN(left) || Number.isNaN(right)) {
        return Number.isNaN(left) && Number.isNaN(right);
    }
    if (left === right) {
        return true;
    }
    return type === SQL_TYPES.DOUBLE && Number.isFinite(left) && Number.isFinite(right)
        && Math.abs(left - right) <= ABSOLUTE_TOLERANCE + RELATIVE_TOLERANCE * Math.max(Math.abs(left), Math.abs(right));
}

/**
 * Writes a row as text for a message.
 * @param {ReadonlyArray<unknown>} row
 * @returns {string}
 */
function rowText(row) {
    return `[${row.map((value) => (typeof value === 'string' ? JSON.stringify(value) : String(value))).join(', ')}]`;
}

// The place of each kind of value in the order of orderOfValues.
const KIND_RANKS = Object.freeze({ boolean: 1, number: 2, string: 3, object: 4 });

/**
 * Puts two result values in an order that is the same on both sides of a comparison.
 * NULL comes first, then BOOLEAN values, then numbers with NaN after every other number, then text, then JavaScript dates.
 * @param {unknown} left
 * @param {unknown} right
 * @returns {number} Negative, zero, or positive. Zero only for two values that are equal, with negative zero equal to zero.
 */
function orderOfValues(left, right) {
    const rank = (/** @type {unknown} */ value) => (value === null || value === undefined ? 0 : KIND_RANKS[/** @type {'boolean'|'number'|'string'|'object'} */ (typeof value)] ?? 5);
    if (rank(left) !== rank(right)) {
        return rank(left) - rank(right);
    }
    if (typeof left === 'number' && typeof right === 'number' && (Number.isNaN(left) || Number.isNaN(right))) {
        return Number(Number.isNaN(left)) - Number(Number.isNaN(right));
    }
    const a = /** @type {any} */ (left);
    const b = /** @type {any} */ (right);
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Puts two rows in order, by their first values that differ.
 * @param {ReadonlyArray<unknown>} left
 * @param {ReadonlyArray<unknown>} right
 * @returns {number}
 */
function orderOfRows(left, right) {
    for (let index = 0; index < left.length; index += 1) {
        const outcome = orderOfValues(left[index], right[index]);
        if (outcome !== 0) {
            return outcome;
        }
    }
    return 0;
}

/**
 * Looks for a row of one collection that has no partner in the other. Each row may be the
 * partner of one row only, so a row that one side returns twice has to be there twice on
 * the other side as well. The search is written for the small results of tests: in the
 * worst case its work grows with the square of the number of rows.
 * @param {Array<Array<unknown>>} actualRows
 * @param {Array<Array<unknown>>} expectedRows As many rows as actualRows.
 * @param {ReadonlyArray<{type: string}>} columns
 * @returns {Array<unknown>|null} A row of expectedRows that cannot have a partner in any pairing of the rows, or null when every row has one.
 */
function rowWithoutPartner(actualRows, expectedRows, columns) {
    const agree = (/** @type {Array<unknown>} */ left, /** @type {Array<unknown>} */ right) => columns.every((column, position) => valuesAgree(left[position], right[position], column.type));
    const actual = [...actualRows].sort(orderOfRows);
    const expected = [...expectedRows].sort(orderOfRows);
    if (expected.every((row, index) => agree(actual[index], row))) {
        return null;
    }
    // Two rows that agree within the tolerance can have different places in the two sorted lists,
    // and one row can agree with several. Each expected row therefore looks for a partner among
    // all rows. It takes a free one when there is one. Otherwise it takes the partner of an
    // earlier row when that earlier row can move to another partner.
    const partnerOf = new Int32Array(actual.length).fill(-1);
    // The number of the search that last looked at each row, so that one search never tries a row twice.
    const triedIn = new Int32Array(actual.length).fill(-1);
    /**
     * @param {number} wanted Position of the expected row that needs a partner.
     * @param {number} search Number of the search, which is the position of the row that started it.
     * @returns {boolean} True when the row has a partner now.
     */
    const place = (wanted, search) => {
        const candidates = [];
        for (let index = 0; index < actual.length; index += 1) {
            if (triedIn[index] !== search && agree(actual[index], expected[wanted])) {
                if (partnerOf[index] < 0) {
                    partnerOf[index] = wanted;
                    return true;
                }
                candidates.push(index);
            }
        }
        for (const index of candidates) {
            if (triedIn[index] !== search) {
                triedIn[index] = search;
                if (place(partnerOf[index], search)) {
                    partnerOf[index] = wanted;
                    return true;
                }
            }
        }
        return false;
    };
    for (let wanted = 0; wanted < expected.length; wanted += 1) {
        if (!place(wanted, wanted)) {
            return expected[wanted];
        }
    }
    return null;
}

/**
 * Lists the differences between two outcomes of one statement.
 * @param {Outcome} actual The outcome of the engine.
 * @param {Outcome} expected The outcome of the slow interpreter.
 * @returns {Array<string>} One sentence for each difference. Empty when the outcomes agree. Rows are compared
 *     in order when the statement has ORDER BY, and as a collection in which order does not count otherwise.
 */
export function differencesBetween(actual, expected) {
    if (actual.error !== null || expected.error !== null) {
        return actual.error === expected.error ? [] : [`The engine ended with ${actual.error ?? 'a result'}, and the slow interpreter ended with ${expected.error ?? 'a result'}.`];
    }
    const differences = [];
    if (JSON.stringify(actual.columns) !== JSON.stringify(expected.columns)) {
        differences.push(`The columns differ: ${JSON.stringify(actual.columns)} from the engine, ${JSON.stringify(expected.columns)} from the slow interpreter.`);
    }
    if (actual.rows.length !== expected.rows.length) {
        differences.push(`The engine returned ${actual.rows.length} rows, and the slow interpreter returned ${expected.rows.length}.`);
    } else if (expected.ordered) {
        const position = expected.rows.findIndex((row, index) => !expected.columns.every((column, place) => valuesAgree(actual.rows[index][place], row[place], column.type)));
        if (position >= 0) {
            differences.push(`Row ${position + 1} differs: ${rowText(actual.rows[position])} from the engine, ${rowText(expected.rows[position])} from the slow interpreter.`);
        }
    } else {
        const alone = rowWithoutPartner(actual.rows, expected.rows, expected.columns);
        if (alone !== null) {
            differences.push(`The slow interpreter returned the row ${rowText(alone)}, and no pairing of the rows leaves a row of the engine that agrees with it.`);
        }
    }
    const codes = [...new Set([...Object.keys(actual.diagnostics), ...Object.keys(expected.diagnostics)])].sort();
    for (const code of codes) {
        if (actual.diagnostics[code] !== expected.diagnostics[code]) {
            differences.push(`The diagnostic ${code} counts ${actual.diagnostics[code] ?? 0} rows in the engine and ${expected.diagnostics[code] ?? 0} in the slow interpreter.`);
        }
    }
    return differences;
}
