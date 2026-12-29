// This file is part of Tallykeet
// tests/engine/intervals.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests columns of the type INTERVAL and the vectors of a type that has several parts.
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

// The file tests/fixtures/intervals.json holds the answers of PostgreSQL. The tests here cover the vectors
// behind such a column, many rows, the limits of a statement, and statements that are refused.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOLEAN, INTEGER, INTERVAL, NULL_TYPE, TEXT } from '../../src/core/type-rules.js';
import { compileExpression } from '../../src/exec/expressions.js';
import { compareParts } from '../../src/exec/kernels.js';
import { GroupTable } from '../../src/exec/group-table.js';
import { concatVectors, constantVector, copyBytes, gather, gatherOrNull, isValid, numbersOf, orderBytes, orderColumnsOf, scatter, setValue, sliceVector, slotBytes, valueAt, vectorBytes } from '../../src/exec/vectors.js';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';

const DAY = 86400000000;

/** @typedef {{months: number, days: number, micros: number}} IntervalValue */

/** @type {(months: number, days: number, micros: number) => IntervalValue} */
const interval = (months, days, micros) => ({ months, days, micros });

/**
 * Builds a vector of intervals.
 * @param {Array<IntervalValue|null>} values
 */
function vectorOf(values) {
    const vector = constantVector(INTERVAL, null, values.length);
    values.forEach((value, row) => {
        if (value !== null) {
            setValue(vector, row, value);
        }
    });
    return vector;
}

/** @param {import('../../src/core/columns.js').ColumnVector} vector */
const valuesOf = (vector) => Array.from({ length: vector.length }, (_, row) => valueAt(vector, row));

/**
 * Checks that a statement ends with an error of the engine.
 * @param {Database} database
 * @param {string} sql
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} pattern What the message has to say.
 */
function failure(database, sql, definition, pattern) {
    assert.throws(() => database.querySync(sql), (error) => {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, definition.code, `${sql}: ${error.message}`);
        assert.match(error.message, pattern, sql);
        return true;
    }, sql);
}

/**
 * Creates a database with one row for each number from 0, and a second text from which some rows get NULL.
 * @param {number} rowCount
 * @param {import('../../src/database.js').DatabaseOptions} [options]
 */
function numbered(rowCount, options) {
    const database = new Database(options);
    database.register('t', Array.from({ length: rowCount }, (_, n) => ({
        n, started: '2026-01-01 00:00:00', ended: n % 7 === 6 ? null : new Date(Date.UTC(2026, 0, 1) + ((n * 37) % rowCount) * 1000).toISOString().slice(0, 19).replace('T', ' ')
    })));
    return database;
}

const LENGTH = 'CAST(ended AS TIMESTAMP) - CAST(started AS TIMESTAMP)';

/* ### Vectors ### */

test('the functions for vectors keep the parts and the NULLs of intervals', () => {
    const values = [interval(1, -2, 3), null, interval(0, 0, 0), interval(-5, 6, -7 * DAY), null, interval(2147483647, -2147483648, 9007199254740991), interval(0, 1, 0), interval(0, 0, DAY), interval(7, 7, 7), null];
    const vector = vectorOf(values);
    assert.equal(vector.storage, 'interval');
    assert.deepEqual(valuesOf(vector), values);
    assert.deepEqual(valuesOf(gather(vector, Int32Array.of(5, 1, 0, 0, 9), 4)), [values[5], null, values[0], values[0]]);
    const unpaired = gatherOrNull(vector, Int32Array.of(-1, 3, 1, 8), 4);
    assert.deepEqual(valuesOf(unpaired), [null, values[3], null, values[8]]);
    assert.ok(unpaired.children?.every((child) => child.validity === null));
    // The first slice starts inside a byte of the bitmap, and the second one at the start of a byte.
    assert.deepEqual(valuesOf(sliceVector(vector, 3, 10)), values.slice(3));
    assert.deepEqual(valuesOf(sliceVector(vector, 8, 10)), values.slice(8));
    assert.deepEqual(valuesOf(concatVectors(INTERVAL, [sliceVector(vector, 0, 3), constantVector(INTERVAL, values[8], 2), sliceVector(vector, 3, 10)])), [...values.slice(0, 3), values[8], values[8], ...values.slice(3)]);
    assert.deepEqual(valuesOf(concatVectors(INTERVAL, [])), []);
    assert.deepEqual(valuesOf(constantVector(INTERVAL, null, 2)), [null, null]);
    const target = constantVector(INTERVAL, null, 5);
    scatter(target, Int32Array.of(4, 0, 2), sliceVector(vector, 0, 3));
    scatter(target, Int32Array.of(1), constantVector(NULL_TYPE, null, 1));
    assert.deepEqual(valuesOf(target), [null, null, values[2], null, values[0]]);
});

test('the memory of intervals counts every part, and code that reads one array refuses such a vector', () => {
    const vector = vectorOf([interval(1, 2, 3), null, interval(4, 5, 6)]);
    assert.equal(slotBytes(INTERVAL), 16);
    assert.equal(vectorBytes(vector), 3 * 16 + 1);
    assert.equal(vectorBytes(constantVector(INTERVAL, interval(1, 2, 3), 3)), 3 * 16);
    assert.equal(copyBytes([vector], 9), 9 * 16 + 2);
    assert.equal(orderBytes(INTERVAL), 16);
    assert.equal(orderBytes(TEXT), 0);
    assert.throws(() => numbersOf(vector), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.INTERNAL_ERROR.code);
    const numbers = constantVector(INTEGER, 5, 3);
    assert.equal(orderColumnsOf(numbers)[0], numbers);
});

test('two intervals are equal when a month counts as 30 days and a day as 24 hours, to the last microsecond', () => {
    /** @type {Array<[IntervalValue, IntervalValue, string]>} */
    const pairs = [
        [interval(1, 0, 0), interval(0, 30, 0), '='],
        [interval(0, 1, 0), interval(0, 0, DAY), '='],
        [interval(0, 2, -DAY), interval(0, 0, DAY), '='],
        [interval(0, 0, -1), interval(0, 0, 0), '<'],
        [interval(0, 104249, -1), interval(0, 104248, DAY - 1), '='],
        [interval(0, 0, 104249 * DAY - 1), interval(0, 104249, 0), '<'],
        [interval(0, 0, 1 - 104249 * DAY), interval(0, -104249, 0), '>'],
        [interval(2147483647, 0, 1), interval(2147483647, 0, 0), '>']
    ];
    for (const [left, right, expected] of pairs) {
        for (const operator of /** @type {const} */ (['=', '<', '>', '<=', '>=', '<>'])) {
            const holds = operator === '<>' ? expected !== '=' : operator.includes(expected);
            assert.equal(valueAt(compareParts(operator, vectorOf([left, null]), vectorOf([right, right])), 0), holds, `${JSON.stringify(left)} ${operator} ${JSON.stringify(right)}`);
        }
    }
    const withNull = compareParts('=', vectorOf([null, interval(0, 0, 0)]), vectorOf([interval(0, 0, 0), interval(0, 0, 0)]));
    assert.equal(isValid(withNull.validity, 0), false);
    assert.equal(isValid(withNull.validity, 1), true);
});

test('a comparison of intervals counts the columns that order both sides toward the memory limit', () => {
    const column = (/** @type {number} */ index) => /** @type {const} */ ({ kind: 'column', index, type: INTERVAL, nullable: true });
    const comparison = compileExpression({ kind: 'compare', operator: '<', left: column(0), right: column(1), type: BOOLEAN });
    let counted = 0;
    const context = /** @type {any} */ ({ reserveTemporary: (/** @type {number} */ bytes) => { counted += bytes; } });
    const columns = [vectorOf([interval(0, 1, 0), null]), vectorOf([interval(1, 0, 0), interval(1, 0, 0)])];
    assert.deepEqual(valuesOf(comparison.evaluate({ length: 2, columns }, context)), [true, null]);
    // Two sides with 16 bytes for each of two rows, and the answers with one byte for each row and a bitmap.
    assert.equal(counted, 2 * 2 * 16 + 2 + 1);
});

test('the group table shows the first interval of each group and counts what it keeps', () => {
    const table = new GroupTable([INTERVAL, INTEGER]);
    const emptyBytes = table.bytes;
    const ones = constantVector(INTEGER, 1, 4);
    assert.deepEqual([...table.assign([vectorOf([interval(0, 0, DAY), null, interval(0, 1, 0), interval(1, 0, 0)]), ones], 4).subarray(0, 4)], [0, 1, 0, 2]);
    assert.deepEqual([...table.assign([vectorOf([interval(0, 30, 0), interval(0, 0, 5), null, interval(0, 0, 5)]), ones], 4).subarray(0, 4)], [2, 3, 1, 3]);
    assert.deepEqual([...table.find([vectorOf([interval(0, 0, 30 * DAY), interval(0, 0, 6)]), ones], 2).subarray(0, 2)], [2, -1]);
    // A key of the type NULL stands for NULL in every row.
    assert.deepEqual([...table.find([constantVector(NULL_TYPE, null, 1), ones], 1).subarray(0, 1)], [1]);
    const [lengths, numbers] = table.keyVectors();
    assert.deepEqual(valuesOf(lengths), [interval(0, 0, DAY), null, interval(1, 0, 0), interval(0, 0, 5)]);
    assert.deepEqual(valuesOf(numbers), [1, 1, 1, 1]);
    // Two kept vectors, three slots and one slot with a bitmap where a value is NULL, and the columns that order the four rows of a batch.
    const workBytes = 4 * (4 + 4) + 3 * 4 * 9;
    assert.equal(table.bytes - emptyBytes, workBytes + 4 * 16 + (3 * 16 + 1) + (16 + 1));
});

/* ### Statements ### */

test('a result gives each interval as text, in rows and in columns, and states the type', () => {
    const database = numbered(3);
    const result = database.querySync(`SELECT n, ${LENGTH} AS "__proto__", INTERVAL '1 month -1 day' AS "constructor", CAST(NULL AS INTERVAL) AS nothing FROM t ORDER BY n`);
    assert.deepEqual(result.columns.map((column) => column.type), [{ name: 'INTEGER' }, { name: 'INTERVAL' }, { name: 'INTERVAL' }, { name: 'INTERVAL' }]);
    const rows = result.toRows();
    assert.deepEqual(rows.map((row) => Object.getOwnPropertyDescriptor(row, '__proto__')?.value), ['PT0S', 'PT1S', 'PT2S']);
    assert.deepEqual(rows.map((row) => row.constructor), ['P1M-1D', 'P1M-1D', 'P1M-1D']);
    assert.deepEqual(result.toColumns().nothing, [null, null, null]);
    assert.deepEqual(database.querySync(`DESCRIBE SELECT ${LENGTH} AS length FROM t`).toRows(), [{ position: 1, name: 'length', type: 'INTERVAL', nullable: true }]);
    assert.equal(JSON.stringify(database.querySync("SELECT INTERVAL '36' HOUR AS v").toRows()), '[{"v":"PT36H"}]');
});

test('a statement over no rows and one in which every interval is NULL', () => {
    const database = new Database();
    database.register('nothing', []);
    database.register('nulls', [{ a: null }, { a: null }]);
    assert.deepEqual(database.querySync("SELECT INTERVAL '1' DAY AS v, COUNT(*) AS n FROM nothing GROUP BY INTERVAL '1' DAY ORDER BY v").toRows(), []);
    assert.deepEqual(database.querySync("SELECT CAST(a AS INTERVAL) AS v, COUNT(CAST(a AS INTERVAL)) AS n FROM nulls GROUP BY CAST(a AS INTERVAL) ORDER BY v").toRows(), [{ v: null, n: 0 }]);
    assert.deepEqual(database.querySync("SELECT CASE WHEN a = 1 THEN INTERVAL '1' DAY END AS v, INTERVAL '1' DAY = NULL AS e FROM nulls").toRows(), [{ v: null, e: null }, { v: null, e: null }]);
});

test('a literal decides by its units whether a DATE stays a DATE, and an interval from a column gives a TIMESTAMP', () => {
    const database = new Database();
    const typeOf = (/** @type {string} */ sql) => database.querySync(sql).columns.map((column) => column.type.name).pop();
    assert.equal(typeOf("SELECT INTERVAL '1' DAY AS step, DATE '2026-01-31' + step AS v"), 'DATE');
    assert.equal(typeOf("SELECT INTERVAL '0' HOUR AS step, DATE '2026-01-31' + step AS v"), 'TIMESTAMP');
    assert.equal(typeOf("SELECT DATE '2026-01-31' + step AS v FROM (SELECT INTERVAL '1' DAY AS step) AS q"), 'TIMESTAMP');
    assert.equal(typeOf("SELECT DATE '2026-01-31' + CAST(NULL AS INTERVAL) AS v"), 'TIMESTAMP');
});

test('thousands of intervals pass through a sort, a grouping, a filter, and a join, through both drivers', async () => {
    const rowCount = 7000;
    const database = numbered(rowCount);
    const secondsOf = (/** @type {number} */ n) => (n * 37) % rowCount;
    const present = Array.from({ length: rowCount }, (_, n) => n).filter((n) => n % 7 !== 6);
    const text = (/** @type {number} */ seconds) => {
        const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
        return seconds === 0 ? 'PT0S' : `PT${h > 0 ? `${h}H` : ''}${m > 0 ? `${m}M` : ''}${s > 0 ? `${s}S` : ''}`;
    };
    const sorted = `SELECT n, ${LENGTH} AS length FROM t ORDER BY length, n`;
    const expected = [...present].sort((a, b) => secondsOf(a) - secondsOf(b)).map((n) => ({ n, length: text(secondsOf(n)) }));
    assert.deepEqual(database.querySync(sorted).toRows().slice(0, present.length), expected);
    assert.deepEqual((await database.query(sorted)).toRows().slice(0, present.length), expected);
    const grouped = database.querySync(`SELECT ${LENGTH} AS length, COUNT(*) AS c FROM t GROUP BY ${LENGTH} ORDER BY length`).toRows();
    assert.equal(grouped.length, present.length + 1);
    assert.deepEqual(grouped[grouped.length - 1], { length: null, c: rowCount - present.length });
    assert.deepEqual(database.querySync(`SELECT COUNT(*) AS c FROM t WHERE ${LENGTH} < INTERVAL '1000' SECOND`).toRows(), [{ c: present.filter((n) => secondsOf(n) < 1000).length }]);
    assert.deepEqual(database.querySync(`SELECT COUNT(*) AS c, MIN(a.n - b.n) AS low, MAX(a.n - b.n) AS high
        FROM (SELECT n, ${LENGTH} AS length FROM t) AS a JOIN (SELECT n, ${LENGTH} AS length FROM t) AS b ON a.length = b.length`).toRows(), [{ c: present.length, low: 0, high: 0 }]);
});

test('the memory, the time, and a request to cancel end a statement over intervals', async () => {
    const limit = { memoryBytes: 1000000 };
    // The same statements over the numbers of the table stay inside the limit.
    for (const [small, large] of [
        ['SELECT n FROM t ORDER BY n', `SELECT ${LENGTH} AS v FROM t ORDER BY v`],
        ['SELECT n, COUNT(*) AS c FROM t GROUP BY n', `SELECT ${LENGTH} AS v, COUNT(*) AS c FROM t GROUP BY ${LENGTH}`]
    ]) {
        const database = numbered(14000, { limits: limit });
        assert.equal(database.querySync(small).rowCount, 14000);
        failure(database, large, ERROR_CODES.RESOURCE_LIMIT, /memory/);
    }
    const slow = numbered(3000, { limits: { timeMs: 1 }, clock: { now: (() => { let time = 0; return () => { time += 1; return time; }; })() } });
    failure(slow, `SELECT ${LENGTH} AS v FROM t ORDER BY v`, ERROR_CODES.RESOURCE_LIMIT, /time limit/);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(numbered(10).query(`SELECT ${LENGTH} AS v FROM t`, undefined, { signal: controller.signal }), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.CANCELLED.code);
});

test('a date that leaves the calendar and a difference that is not exact are errors', () => {
    const database = new Database();
    database.register('t', [{ n: 1 }]);
    const column = (/** @type {string} */ written) => `(SELECT CASE WHEN n = 1 THEN INTERVAL '${written}' END AS span FROM t) AS q`;
    failure(database, `SELECT DATE '9999-12-31' + span AS v FROM ${column('1 day')}`, ERROR_CODES.NUMERIC_OVERFLOW, /outside the years 1 to 9999/);
    failure(database, `SELECT TIMESTAMP '0001-01-01' - span AS v FROM ${column('0.000001 seconds')}`, ERROR_CODES.NUMERIC_OVERFLOW, /cannot keep it exactly/);
    failure(database, "SELECT TIMESTAMP '9999-12-31 23:59:59' - TIMESTAMP '2026-01-01 00:00:00.000001' AS v", ERROR_CODES.NUMERIC_OVERFLOW, /cannot keep it exactly/);
    for (const written of ["'2147483648' DAY", "'-2147483649' MONTH", "'178956971' YEAR"]) {
        failure(database, `SELECT INTERVAL ${written} AS v`, ERROR_CODES.NUMERIC_OVERFLOW, /more months or days/);
    }
});

test('a use of an interval that is not built or that makes no sense is refused by name', () => {
    const database = numbered(3);
    const { NOT_IMPLEMENTED, TYPE_MISMATCH } = ERROR_CODES;
    for (const name of ['SUM', 'AVG', 'MIN', 'MAX']) {
        failure(database, `SELECT ${name}(${LENGTH}) AS v FROM t`, NOT_IMPLEMENTED, new RegExp(`compute ${name} over intervals`));
    }
    failure(database, `SELECT 2 * (${LENGTH}) AS v FROM t`, NOT_IMPLEMENTED, /multiply or divide an interval/);
    failure(database, `SELECT (${LENGTH}) / 2 AS v FROM t`, NOT_IMPLEMENTED, /multiply or divide an interval/);
    failure(database, `SELECT -(${LENGTH}) AS v FROM t`, NOT_IMPLEMENTED, /change the sign of an interval/);
    failure(database, "SELECT CAST('1 day' AS INTERVAL) AS v", NOT_IMPLEMENTED, /TEXT to the type INTERVAL/);
    failure(database, "SELECT CAST(INTERVAL '1' DAY AS TEXT) AS v", NOT_IMPLEMENTED, /INTERVAL to the type TEXT/);
    failure(database, "SELECT TIME '10:00' - TIME '09:00' AS v", NOT_IMPLEMENTED, /subtract one TIME from another/);
    failure(database, `SELECT ${LENGTH} > 5 AS v FROM t`, TYPE_MISMATCH, /INTERVAL and INTEGER/);
    failure(database, `SELECT ${LENGTH} = '1 day' AS v FROM t`, TYPE_MISMATCH, /INTERVAL and TEXT/);
    failure(database, `SELECT n + (${LENGTH}) AS v FROM t`, TYPE_MISMATCH, /cannot be added to a value of the type INTEGER/);
    failure(database, `SELECT COALESCE(${LENGTH}, 0) AS v FROM t`, TYPE_MISMATCH, /INTERVAL and INTEGER/);
    failure(database, `SELECT n FROM t WHERE ${LENGTH}`, TYPE_MISMATCH, /true or false/);
    failure(database, `SELECT UPPER(${LENGTH}) AS v FROM t`, TYPE_MISMATCH, /does not take \(INTERVAL\)/);
});
