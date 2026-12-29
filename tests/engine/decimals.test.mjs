// This file is part of Tallykeet
// tests/engine/decimals.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests the type DECIMAL: reading, converting, computing, comparing, and the values that a host gets.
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

// The file tests/fixtures/decimals.json holds the answers of PostgreSQL. The tests here cover the limits of the type, the
// conversions that are refused, many rows, the limits of a statement, and statements that are not built.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { converterBetween } from '../../src/core/conversions.js';
import { readDecimalLiteral, writeDecimal } from '../../src/core/decimals.js';
import { createTimeZone } from '../../src/core/time-zones.js';
import { BIGINT, BOOLEAN, commonType, DATE, decimalType, DOUBLE, INTEGER, TEXT, typeText, wideningDistance } from '../../src/core/type-rules.js';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { createRandom } from '../harness/lib/statement-generator.mjs';

/** @typedef {import('../../src/core/types.js').SqlType} SqlType */

const { INVALID_CAST, NOT_IMPLEMENTED, NUMERIC_OVERFLOW, PARSE_ERROR, RESOURCE_LIMIT, TYPE_MISMATCH } = ERROR_CODES;

/**
 * Converts one value. The result is undefined for a value that has no counterpart.
 * @param {unknown} value
 * @param {SqlType} from
 * @param {SqlType} to
 */
function converted(value, from, to) {
    const convert = converterBetween(from, to, createTimeZone('UTC'));
    assert.ok(convert !== null, `${typeText(from)} to ${typeText(to)}`);
    return convert(value);
}

/**
 * Checks that a statement ends with an error of the engine.
 * @param {string} sql
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} pattern What the message has to say.
 * @param {RegExp} [suggestion] What the advice has to say.
 * @param {Database} [database]
 */
function failure(sql, definition, pattern, suggestion, database = amounts()) {
    assert.throws(() => database.querySync(sql), (error) => {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, definition.code, `${sql}: ${error.message}`);
        assert.match(error.message, pattern, sql);
        if (suggestion !== undefined) {
            assert.match(String(error.suggestion), suggestion, sql);
        }
        return true;
    }, sql);
}

/** @param {import('../../src/database.js').DatabaseOptions} [options] */
function amounts(options) {
    const database = new Database(options);
    database.register('t', [{ id: 1, w: '12.50', x: 0.5, big: 9007199254740991 }, { id: 2, w: 'secret', x: NaN, big: 5 }, { id: 3, w: null, x: null, big: null }]);
    database.register('nothing', []);
    return database;
}

/** @param {string} expression */
const valueOf = (expression) => amounts().querySync(`SELECT ${expression} AS v`).toRows()[0].v;

/* ### Values and types ### */

test('a number in a statement has the digits that it writes', () => {
    /** @type {Array<[string, number, number, number]>} */
    const cases = [['1.5', 15, 2, 1], ['001.50', 150, 3, 2], ['.5', 5, 1, 1], ['7.', 7, 1, 0], ['0.', 0, 1, 0], ['0.00', 0, 2, 2], ['0.001', 1, 3, 3], ['99999999999999.9', 999999999999999, 15, 1]];
    for (const [written, value, precision, scale] of cases) {
        assert.deepEqual(readDecimalLiteral(written), { value, precision, scale }, written);
    }
    for (const written of ['1000000000000000.', '0.0000000000000001', '.']) {
        assert.equal(readDecimalLiteral(written), undefined, written);
    }
});

test('a text becomes a DECIMAL only when every digit fits', () => {
    const type = decimalType(5, 2);
    /** @type {Array<[string, number|undefined]>} */
    const cases = [
        ['12.5', 1250], [' -12.50 ', -1250], ['+.5', 50], ['7.', 700], ['000000000000000000012.500000000000000000000', 1250], ['-0.00', 0], ['999.99', 99999],
        ['1000', undefined], ['1.005', undefined], ['', undefined], [' ', undefined], ['.', undefined], ['-', undefined], ['1,5', undefined], ['1.2.3', undefined], ['1e2', undefined],
        ['NaN', undefined], ['Infinity', undefined], ['0x10', undefined], ['1 2', undefined], ['\t1', undefined], ['- 1', undefined], ['\u0661', undefined], ['1'.repeat(100000), undefined]
    ];
    for (const [text, value] of cases) {
        assert.ok(Object.is(converted(text, TEXT, type), value), text.slice(0, 30));
    }
});

test('a DOUBLE is rounded, and NaN, an infinity, and a number that is too large have no DECIMAL', () => {
    /** @type {Array<[number, SqlType, number|undefined]>} */
    const cases = [
        [1.005, decimalType(9, 2), 101], [-1.005, decimalType(9, 2), -101], [0.004999, decimalType(9, 2), 0], [-0.001, decimalType(9, 2), 0], [-0, decimalType(9, 2), 0],
        [5e-324, decimalType(15, 15), 0], [5e-16, decimalType(15, 15), 1], [4.9e-16, decimalType(15, 15), 0],
        [999.994, decimalType(5, 2), 99999], [999.995, decimalType(5, 2), undefined], [999999999999999, decimalType(15, 0), 999999999999999],
        [1e15, decimalType(15, 0), undefined], [1, decimalType(15, 15), undefined], [0.1 + 0.2, decimalType(15, 15), 300000000000000],
        [100000000000000.5, decimalType(15, 0), 100000000000001], [1.7976931348623157e308, decimalType(15, 0), undefined],
        [NaN, decimalType(9, 2), undefined], [Infinity, decimalType(9, 2), undefined], [-Infinity, decimalType(9, 2), undefined]
    ];
    for (const [value, type, expected] of cases) {
        assert.ok(Object.is(converted(value, DOUBLE, type), expected), `${value} as ${typeText(type)}`);
    }
});

test('a conversion between numbers keeps the value or refuses it', () => {
    /** @type {Array<[number, SqlType, SqlType, number|undefined]>} */
    const cases = [
        [1250, decimalType(5, 2), decimalType(5, 1), 125], [1255, decimalType(5, 2), decimalType(5, 1), undefined], [-1250, decimalType(5, 2), decimalType(9, 4), -125000],
        [99999, decimalType(5, 0), decimalType(4, 0), undefined], [999999999999999, decimalType(15, 0), decimalType(15, 1), undefined], [0, decimalType(5, 0), decimalType(15, 15), 0],
        [12, INTEGER, decimalType(2, 0), 12], [100, INTEGER, decimalType(2, 0), undefined], [-0, BIGINT, decimalType(2, 1), 0], [9007199254740991, BIGINT, decimalType(15, 0), undefined],
        [1200, decimalType(5, 2), INTEGER, 12], [1201, decimalType(5, 2), INTEGER, undefined], [2147483647, decimalType(15, 0), INTEGER, 2147483647],
        [2147483648, decimalType(15, 0), INTEGER, undefined], [-2147483648, decimalType(15, 0), INTEGER, -2147483648], [-2147483649, decimalType(15, 0), INTEGER, undefined],
        [-5, decimalType(5, 2), DOUBLE, -0.05], [999999999999999, decimalType(15, 15), DOUBLE, 0.999999999999999]
    ];
    for (const [value, from, to, expected] of cases) {
        assert.ok(Object.is(converted(value, from, to), expected), `${value} from ${typeText(from)} to ${typeText(to)}`);
    }
});

test('ten thousand random values come back from text and from DOUBLE without a change', () => {
    const random = createRandom(16);
    for (let round = 0; round < 10000; round += 1) {
        const precision = 1 + Math.floor(random() * 15);
        const type = decimalType(precision, Math.floor(random() * (precision + 1)));
        const size = Math.floor(random() * 10 ** precision);
        const value = random() < 0.5 && size !== 0 ? -size : size;
        const text = writeDecimal(value, type.scale ?? 0);
        assert.equal(text, (value / 10 ** (type.scale ?? 0)).toFixed(type.scale), 'The platform writes the nearest DOUBLE with the same digits.');
        assert.equal(converted(text, TEXT, type), value, `${text} as ${typeText(type)}`);
        assert.equal(converted(converted(value, type, DOUBLE), DOUBLE, type), value, `${text} as ${typeText(type)}`);
    }
});

test('two numeric types have a common type with room for the digits of both, up to 15', () => {
    /** @type {Array<[SqlType, SqlType, string]>} */
    const cases = [
        [decimalType(9, 2), decimalType(5, 4), 'DECIMAL(11, 4)'], [decimalType(9, 2), INTEGER, 'DECIMAL(12, 2)'], [INTEGER, decimalType(3, 3), 'DECIMAL(13, 3)'],
        [BIGINT, decimalType(3, 1), 'DECIMAL(15, 1)'], [decimalType(15, 0), decimalType(15, 15), 'DECIMAL(15, 15)'], [decimalType(9, 2), DOUBLE, 'DOUBLE'], [DOUBLE, decimalType(9, 2), 'DOUBLE']
    ];
    for (const [left, right, expected] of cases) {
        const found = commonType(left, right);
        assert.equal(found === null ? null : typeText(found), expected);
    }
    for (const other of [TEXT, BOOLEAN, DATE]) {
        assert.equal(commonType(decimalType(9, 2), other), null);
        assert.equal(commonType(other, decimalType(9, 2)), null);
    }
    // A function that takes a DOUBLE never gets a DECIMAL, which it would read as a whole number.
    assert.equal(wideningDistance(decimalType(9, 2), 'DOUBLE'), -1);
    assert.equal(wideningDistance(decimalType(9, 2), 'ANY'), 0);
});

/* ### Statements ### */

test('a result gives each DECIMAL as text and states the digits of its type', () => {
    const database = amounts();
    const result = database.querySync('SELECT id, id + 0.50 AS "__proto__", TRY_CAST(w AS DECIMAL(9, 2)) AS "constructor", CAST(NULL AS DECIMAL(4, 1)) AS nothing FROM t ORDER BY id');
    assert.deepEqual(result.columns.map((column) => column.type), [{ name: 'INTEGER' }, { name: 'DECIMAL', precision: 13, scale: 2 }, { name: 'DECIMAL', precision: 9, scale: 2 }, { name: 'DECIMAL', precision: 4, scale: 1 }]);
    const rows = result.toRows();
    assert.deepEqual(rows.map((row) => Object.getOwnPropertyDescriptor(row, '__proto__')?.value), ['1.50', '2.50', '3.50']);
    assert.deepEqual(rows.map((row) => row.constructor), ['12.50', null, null]);
    assert.deepEqual(result.toColumns().nothing, [null, null, null]);
    assert.deepEqual(database.querySync('SELECT 1.10 AS v').toColumns().v, ['1.10']);
    assert.deepEqual(database.querySync('DESCRIBE SELECT TRY_CAST(id AS DECIMAL(9, 2)) AS a, 1.5 AS b, id + 0.5 AS c FROM t').toRows(), [
        { position: 1, name: 'a', type: 'DECIMAL(9, 2)', nullable: true }, { position: 2, name: 'b', type: 'DECIMAL(2, 1)', nullable: false }, { position: 3, name: 'c', type: 'DECIMAL(12, 1)', nullable: false }]);
});

test('no result shows a negative zero', () => {
    for (const expression of ['-0.0', '-CAST(0 AS DECIMAL(5, 1))', '0.5 - 0.5', "CAST('-0.0' AS DECIMAL(5, 1))", 'CAST(-0e0 AS DECIMAL(5, 1))', 'CAST(-0.01e0 AS DECIMAL(5, 1))']) {
        assert.equal(valueOf(expression), '0.0', expression);
        assert.ok(Object.is(valueOf(`CAST(${expression} AS DOUBLE)`), 0), expression);
    }
});

test('a statement over no rows and one in which every value is NULL', () => {
    const database = amounts();
    database.register('nulls', [{ a: null }, { a: null }]);
    assert.deepEqual(database.querySync('SELECT 1 + 0.5 AS v, COUNT(*) AS n FROM nothing GROUP BY 1 + 0.5 ORDER BY v').toRows(), []);
    assert.deepEqual(database.querySync('SELECT CAST(a AS DECIMAL(5, 1)) + 1.5 AS v, COUNT(CAST(a AS DECIMAL(5, 1))) AS n FROM nulls GROUP BY CAST(a AS DECIMAL(5, 1)) + 1.5').toRows(), [{ v: null, n: 0 }]);
    assert.equal(valueOf('1.5 + NULL'), null);
    assert.equal(valueOf('1.5 = NULL'), null);
    assert.equal(valueOf('CASE WHEN FALSE THEN 1.5 END'), null);
});

test('expressions that differ only in the digits of a type or a number are not taken for one', () => {
    const database = amounts();
    assert.deepEqual(database.querySync('SELECT COUNT(1.5) AS a, COUNT(CASE WHEN id = 1 THEN 1.5 END) AS b, COUNT(CASE WHEN id = 1 THEN 0.15 END) AS c FROM t').toRows(), [{ a: 3, b: 1, c: 1 }]);
    // The group key is another conversion than the item, so the item is not grouped.
    failure('SELECT CAST(id AS DECIMAL(5, 2)) AS a FROM t GROUP BY CAST(id AS DECIMAL(5, 1))', ERROR_CODES.GROUPING_ERROR, /./);
    failure('SELECT CASE WHEN id = 1 THEN 0.15 END AS a FROM t GROUP BY CASE WHEN id = 1 THEN 1.5 END', ERROR_CODES.GROUPING_ERROR, /./);
    assert.deepEqual(database.querySync('SELECT CAST(id AS NUMERIC(5, 1)) AS a FROM t GROUP BY CAST(id AS DECIMAL(5, 1)) ORDER BY a').toRows(), [{ a: '1.0' }, { a: '2.0' }, { a: '3.0' }]);
});

test('a sum of up to 15 digits is exact, and a larger one is an error', () => {
    assert.equal(valueOf('999999999999998. + 1'), '999999999999999');
    assert.equal(valueOf('-99999999999999.8 - 0.1'), '-99999999999999.9');
    failure('SELECT 999999999999999. + 1 AS v', NUMERIC_OVERFLOW, /A result of \+ is too large for the type DECIMAL\(15, 0\)/, /DOUBLE/);
    failure('SELECT -999999999999999. - 1 AS v', NUMERIC_OVERFLOW, /A result of - is too large/);
    failure('SELECT 999999999999999. + 0.1 AS v', NUMERIC_OVERFLOW, /DECIMAL\(15, 0\) does not fit the type DECIMAL\(15, 1\)/);
    failure('SELECT big = 1.5 AS v FROM t', NUMERIC_OVERFLOW, /BIGINT does not fit the type DECIMAL\(15, 1\)/, /before the decimal point/);
    // The slot of a row that is NULL is never checked.
    assert.deepEqual(amounts().querySync('SELECT CASE WHEN id > 1 THEN big END + 1.5 AS v FROM t ORDER BY id').toRows(), [{ v: null }, { v: '6.5' }, { v: null }]);
});

test('a value that does not fit is an error only when a row needs it', () => {
    const database = amounts();
    assert.deepEqual(database.querySync('SELECT 999999999999999. = 0.1 AS v FROM nothing').toRows(), []);
    assert.deepEqual(database.querySync('SELECT id FROM t WHERE id = 1 OR 999999999999999. = 0.1 AND FALSE ORDER BY id LIMIT 0').toRows(), []);
    assert.deepEqual(database.querySync('SELECT CASE WHEN id < 9 THEN 1 ELSE CASE WHEN 999999999999999. > 0.1 THEN 2 END END AS v FROM t').toRows(), [{ v: 1 }, { v: 1 }, { v: 1 }]);
    // The second row has a DOUBLE that is no number and a DECIMAL with a fraction, and no branch converts them.
    assert.deepEqual(database.querySync('SELECT CASE WHEN id <> 2 THEN CAST(x AS DECIMAL(5, 1)) END AS a, CASE WHEN id <> 2 THEN CAST(v AS INTEGER) END AS b FROM (SELECT id, x, CASE WHEN id = 2 THEN 1.5 ELSE 2.0 END AS v FROM t) AS q ORDER BY id').toRows(),
        [{ a: '0.5', b: 2 }, { a: null, b: null }, { a: null, b: 2 }]);
});

test('a conversion that is refused says what to write, and never shows the value', () => {
    failure('SELECT CAST(w AS DECIMAL(9, 2)) AS v FROM t', INVALID_CAST, /^A text value cannot be read as the type DECIMAL\(9, 2\)\.$/, /up to 7 digits before the decimal point and up to 2 after it.*TRY_CAST/);
    failure('SELECT CAST(x AS DECIMAL(9, 2)) AS v FROM t', NUMERIC_OVERFLOW, /^A value of the type DOUBLE does not fit the type DECIMAL\(9, 2\)\.$/, /TRY_CAST/);
    failure('SELECT CAST(1.005 AS DECIMAL(9, 2)) AS v', NUMERIC_OVERFLOW, /DECIMAL\(4, 3\) does not fit the type DECIMAL\(9, 2\)/, /CAST\(CAST\(column_name AS DOUBLE\) AS DECIMAL\(9, 2\)\)/);
    failure('SELECT CAST(1.5 AS INTEGER) AS v', NUMERIC_OVERFLOW, /does not fit the type INTEGER/, /AS DECIMAL\(10, 0\)\)/);
    assert.equal(valueOf('CAST(CAST(1.005 AS DOUBLE) AS DECIMAL(9, 2))'), '1.01');
    assert.equal(valueOf('CAST(CAST(CAST(2.5 AS DOUBLE) AS DECIMAL(10, 0)) AS INTEGER)'), 3);
    assert.deepEqual(amounts().querySync('SELECT TRY_CAST(w AS DECIMAL(9, 2)) AS a, TRY_CAST(x AS DECIMAL(9, 2)) AS b, TRY_CAST(big AS DECIMAL(3)) AS c, TRY_CAST(id - 0.5 AS INTEGER) AS d FROM t ORDER BY id').toRows(),
        [{ a: '12.50', b: '0.50', c: null, d: null }, { a: null, b: null, c: '5', d: null }, { a: null, b: null, c: null, d: null }]);
});

test('thousands of values pass through a sort, a grouping, a filter, and a join, through both drivers', async () => {
    const rowCount = 7000;
    const database = new Database();
    const centsOf = (/** @type {number} */ n) => (n * 37) % 5000 - 2500;
    database.register('t', Array.from({ length: rowCount }, (_, n) => ({ n, w: n % 7 === 6 ? null : (centsOf(n) / 100).toFixed(2) })));
    const present = Array.from({ length: rowCount }, (_, n) => n).filter((n) => n % 7 !== 6);
    const sorted = 'SELECT n, CAST(w AS DECIMAL(9, 2)) AS v FROM t ORDER BY v, n';
    const expected = [...present].sort((a, b) => centsOf(a) - centsOf(b) || a - b).map((n) => ({ n, v: (centsOf(n) / 100).toFixed(2) }));
    assert.deepEqual(database.querySync(sorted).toRows().slice(0, present.length), expected);
    assert.deepEqual((await database.query(sorted)).toRows().slice(0, present.length), expected);
    const distinct = new Set(present.map(centsOf));
    assert.equal(database.querySync('SELECT CAST(w AS DECIMAL(9, 2)) AS v, COUNT(*) AS c FROM t GROUP BY CAST(w AS DECIMAL(9, 2))').rowCount, distinct.size + 1);
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS c FROM t WHERE CAST(w AS DECIMAL(9, 2)) >= 12.345').toRows(), [{ c: present.filter((n) => centsOf(n) >= 1235).length }]);
    const pairs = present.reduce((total, n) => total + present.filter((m) => centsOf(m) === centsOf(n)).length, 0);
    assert.deepEqual(database.querySync(`SELECT COUNT(*) AS c FROM (SELECT CAST(w AS DECIMAL(9, 2)) AS v FROM t) AS a
        JOIN (SELECT CAST(w AS DECIMAL(12, 5)) AS v FROM t) AS b ON a.v = b.v`).toRows(), [{ c: pairs }]);
});

test('the memory, the time, and a request to cancel end a statement over DECIMAL values', async () => {
    const sql = 'SELECT CAST(n AS DECIMAL(9, 2)) + 0.5 AS v FROM t ORDER BY v';
    const numbered = (/** @type {import('../../src/database.js').DatabaseOptions} */ options) => {
        const database = new Database(options);
        database.register('t', Array.from({ length: 5000 }, (_, n) => ({ n })));
        return database;
    };
    failure(sql, RESOURCE_LIMIT, /memory/, undefined, numbered({ limits: { memoryBytes: 100000 } }));
    let time = 0;
    failure(sql, RESOURCE_LIMIT, /time limit/, undefined, numbered({ limits: { timeMs: 1 }, clock: { now: () => { time += 1; return time; } } }));
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(numbered({}).query(sql, undefined, { signal: controller.signal }), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.CANCELLED.code);
});

test('a type that cannot exist and a use that is not built are refused by name', () => {
    for (const digits of ['0', '5, 6', '39, 2']) {
        failure(`SELECT CAST(1 AS DECIMAL(${digits})) AS v`, PARSE_ERROR, /1 to 38 digits in all/, /DECIMAL\(9, 2\)/);
    }
    for (const digits of ['', '-1', '5, -1', '5, 2, 1', '1.5', "'5'", 'n']) {
        failure(`SELECT CAST(1 AS DECIMAL(${digits})) AS v`, PARSE_ERROR, /./);
    }
    failure('SELECT CAST(1 AS DECIMAL(16, 2)) AS v', NOT_IMPLEMENTED, /a DECIMAL of more than 15 digits/);
    failure('SELECT CAST(1 AS DECIMAL) AS v', NOT_IMPLEMENTED, /DECIMAL without its number of digits/, /DECIMAL\(9, 2\)/);
    failure("SELECT CAST('a' AS VARCHAR(5)) AS v", NOT_IMPLEMENTED, /give a type a length/);
    failure('SELECT id * 1.5 AS v FROM t', NOT_IMPLEMENTED, /multiply values of the type DECIMAL/, /1\.5e0/);
    failure('SELECT 1.5 / id AS v FROM t', NOT_IMPLEMENTED, /divide values of the type DECIMAL/, /DOUBLE/);
    for (const name of ['SUM', 'AVG', 'MIN', 'MAX']) {
        failure(`SELECT ${name}(id + 0.5) AS v FROM t`, NOT_IMPLEMENTED, new RegExp(`compute ${name} over values of the type DECIMAL`), /CAST/);
    }
    failure('SELECT INV_LOGIT(0.5) AS v', NOT_IMPLEMENTED, /call INV_LOGIT with a value of the type DECIMAL/, /1\.5e0/);
    failure('SELECT CAST(TRUE AS DECIMAL(5, 2)) AS v', NOT_IMPLEMENTED, /BOOLEAN to the type DECIMAL/);
    failure('SELECT CAST(1.5 AS BIGINT) AS v', NOT_IMPLEMENTED, /DECIMAL\(2, 1\) to the type BIGINT/);
    failure("SELECT CAST(DATE '2026-01-01' AS DECIMAL(5, 2)) AS v", TYPE_MISMATCH, /DATE cannot be converted to the type DECIMAL\(5, 2\)/);
    failure('SELECT UPPER(1.5) AS v', TYPE_MISMATCH, /does not take \(DECIMAL\)/);
    failure("SELECT DATE '2026-01-01' + 1.5 AS v", TYPE_MISMATCH, /DATE and DECIMAL/);
    failure("SELECT 1.5 = '1.5' AS v", TYPE_MISMATCH, /DECIMAL and TEXT/);
    failure('SELECT NULLIF(id, 1.5) AS v FROM t', TYPE_MISMATCH, /NULLIF needs two values of one type/, /AS DECIMAL\(11, 1\)\)/);
    assert.equal(valueOf('NULLIF(1.50, 1.5)'), null);
    assert.equal(valueOf('NULLIF(1.5e0, 1.5)'), null);
    assert.equal(valueOf('NULLIF(1.5, 2)'), '1.5');
});
