// This file is part of Tallykeet
// tests/harness/lib/compare-outcomes.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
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
 * @returns {Database}
 */
export function databaseOf(tables) {
    const database = new Database();
    for (const [name, rows] of Object.entries(tables)) {
        database.register(name, rows);
    }
    return database;
}

/**
 * Runs a statement on the calling thread of the engine.
 * @param {Database} database
 * @param {string} sql
 * @returns {Outcome}
 */
export function runOnEngine(database, sql) {
    try {
        return outcomeOf(database.querySync(sql));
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
 * @returns {Outcome}
 */
export function runOnInterpreter(tables, sql) {
    try {
        const result = runSlowly(sql, tables);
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
 * @returns {boolean} NULL agrees only with NULL. NaN agrees with NaN, and negative zero with zero.
 *     Two DOUBLE values agree within the tolerance of section 22.2 of the specification.
 */
export function valuesAgree(left, right, type) {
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
 * Writes a row as text by which rows can be put in one order on both sides. Numbers are
 * written with nine digits, so that two values that agree within the tolerance sort alike.
 * @param {ReadonlyArray<unknown>} row
 * @returns {string}
 */
function sortText(row) {
    return row.map((value) => {
        if (value === null) {
            return 'null';
        }
        if (typeof value === 'number') {
            return `number ${value === 0 || Number.isNaN(value) || !Number.isFinite(value) ? String(value === 0 ? 0 : value) : value.toPrecision(9)}`;
        }
        return `${typeof value} ${String(value).length} ${String(value)}`;
    }).join('|');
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
    const sorted = (/** @type {Array<Array<unknown>>} */ rows) => (expected.ordered ? rows : [...rows].sort((left, right) => (sortText(left) < sortText(right) ? -1 : sortText(left) > sortText(right) ? 1 : 0)));
    const actualRows = sorted(actual.rows);
    const expectedRows = sorted(expected.rows);
    if (actualRows.length !== expectedRows.length) {
        differences.push(`The engine returned ${actualRows.length} rows, and the slow interpreter returned ${expectedRows.length}.`);
    } else {
        for (let index = 0; index < actualRows.length; index += 1) {
            const agrees = expected.columns.every((column, position) => valuesAgree(actualRows[index][position], expectedRows[index][position], column.type));
            if (!agrees) {
                differences.push(`Row ${index + 1} differs: ${sortText(actualRows[index])} from the engine, ${sortText(expectedRows[index])} from the slow interpreter.`);
                break;
            }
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
