// This file is part of Tallykeet
// tests/engine/parameters.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Tests of parameters: the ways to write them, the types of their values, and every error.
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';

// Every name and value here is made up.
const SECRET = 'participant-7';

/** @returns {Database} A database with one table. Grain: one row for each visit. */
function createDatabase() {
    const database = new Database();
    database.register('visits', [
        { id: 1, site: 'north', steps: 4000 },
        { id: 2, site: 'south', steps: null },
        { id: 3, site: 'north', steps: 6000 }
    ]);
    return database;
}

/**
 * Checks that a statement fails, and that neither the message nor the suggestion repeats a value.
 * @param {string} sql
 * @param {any} params
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} pattern
 * @returns {TallykeetError}
 */
function failure(sql, params, definition, pattern) {
    try {
        createDatabase().querySync(sql, params);
    } catch (error) {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, definition.code, error.message);
        assert.match(error.message, pattern);
        assert.ok(!`${error.message} ${error.suggestion}`.includes(SECRET));
        return error;
    }
    throw new assert.AssertionError({ message: `The statement did not fail: ${sql}` });
}

test('the three ways to write a parameter give the same rows', async () => {
    const database = createDatabase();
    const expected = [{ id: 3 }];
    assert.deepEqual(database.querySync('SELECT id FROM visits WHERE site = ? AND steps > ?', ['north', 5000]).toRows(), expected);
    assert.deepEqual(database.querySync('SELECT id FROM visits WHERE steps > $2 AND site = $1', ['north', 5000]).toRows(), expected);
    assert.deepEqual(database.querySync('SELECT id FROM visits WHERE site = :site AND steps > @least', { site: 'north', least: 5000, unused: 1 }).toRows(), expected);
    assert.deepEqual((await database.query('SELECT id FROM visits WHERE site = ? AND steps > ?', ['north', 5000])).toRows(), expected);
    assert.deepEqual(database.querySync('SELECT id FROM visits ORDER BY id LIMIT ? OFFSET ?', [1, 1]).toRows(), [{ id: 2 }]);
});

test('a value has the type that a column of such values has', () => {
    const cases = [[1, 'INTEGER'], [-2147483648, 'INTEGER'], [2147483648, 'BIGINT'], [9007199254740991, 'BIGINT'], [1.5, 'DOUBLE'], [-0, 'DOUBLE'], [NaN, 'DOUBLE'], [Infinity, 'DOUBLE'],
        [1e300, 'DOUBLE'], [5n, 'INTEGER'], [5000000000n, 'BIGINT'], ['007', 'TEXT'], ['', 'TEXT'], [true, 'BOOLEAN'], [false, 'BOOLEAN'], [null, 'NULL']];
    for (const [value, type] of cases) {
        const result = new Database().querySync('SELECT ? AS v', [value]);
        assert.equal(result.columns[0].type.name, type, String(value));
        assert.equal(Object.is(result.toRows()[0].v, typeof value === 'bigint' ? Number(value) : value), true, String(value));
        if (value !== null) {
            const table = new Database();
            table.register('t', [{ v: value }]);
            assert.equal(table.querySync('SELECT v FROM t').columns[0].type.name, type, String(value));
        }
    }
    // The sign in front of a parameter is an operator and no part of the value.
    assert.deepEqual(new Database().querySync('SELECT -$1 AS a, $1 AS b', [5]).toRows(), [{ a: -5, b: 5 }]);
});

test('a text value is never read as SQL', () => {
    const database = createDatabase();
    for (const text of ["' OR 1 = 1 --", "north'; DROP TABLE visits; --", '? $1 :site', 'site']) {
        assert.equal(database.querySync('SELECT id FROM visits WHERE site = ?', [text]).rowCount, 0);
        assert.deepEqual(database.querySync('SELECT ? AS v', [text]).toRows(), [{ v: text }]);
    }
    assert.equal(database.querySync('SELECT id FROM visits').rowCount, 3);
});

test('the number and the form of the values have to fit the statement', () => {
    const { INVALID_ARGUMENT, NOT_IMPLEMENTED } = ERROR_CODES;
    failure('SELECT ? AS a, ? AS b', [SECRET], INVALID_ARGUMENT, /has 2 parameters, and the array holds 1 value\./);
    failure('SELECT ? AS a', [SECRET, SECRET], INVALID_ARGUMENT, /has 1 parameter, and the array holds 2 values\./);
    failure('SELECT $3 AS a', [SECRET, 2], INVALID_ARGUMENT, /has 3 parameters, and the array holds 2 values\./);
    failure('SELECT ? AS a', undefined, INVALID_ARGUMENT, /gave no array of values/);
    failure('SELECT ? AS a', { a: SECRET }, INVALID_ARGUMENT, /gave no array of values/);
    failure('SELECT :a AS a', [SECRET], INVALID_ARGUMENT, /must be in an object/);
    assert.match(String(failure('SELECT :site AS a', { Site: SECRET }, INVALID_ARGUMENT, /parameter "site", and the object with the values has no such key/).suggestion), /Did you mean "Site"/);
    failure('SELECT :toString AS a', {}, INVALID_ARGUMENT, /has no such key/);
    failure('SELECT :__proto__ AS a', {}, INVALID_ARGUMENT, /has no such key/);
    assert.deepEqual(new Database().querySync('SELECT :__proto__ AS a', JSON.parse('{"__proto__": 5}')).toRows(), [{ a: 5 }]);
    failure('SELECT ? AS a', [undefined], INVALID_ARGUMENT, /value of parameter 1 is undefined/);
    failure('SELECT ? AS a', [() => SECRET], INVALID_ARGUMENT, /is a function or a symbol/);
    failure('SELECT ? AS a', [2n ** 60n], NOT_IMPLEMENTED, /whole number above 9007199254740991 as the value of parameter 1/);
    failure('SELECT ? AS a', [new Date(NaN)], INVALID_ARGUMENT, /value of parameter 1 is a JavaScript Date that is not valid/);
    failure('SELECT :who AS a', { who: { name: SECRET } }, NOT_IMPLEMENTED, /use an object as the value of parameter "who"/);
    assert.match(String(failure('SELECT id FROM visits WHERE site IN (?)', [[SECRET]], NOT_IMPLEMENTED, /use a list/).suggestion), /one parameter for each item/);
});

test('an error of code in the values is replaced by one that holds no value', () => {
    const thrown = new TallykeetError(ERROR_CODES.TYPE_MISMATCH, SECRET);
    const list = [1];
    Object.defineProperty(list, 0, { get() { throw thrown; } });
    const values = [
        ['SELECT :a AS a', { get a() { throw thrown; } }],
        ['SELECT :a AS a', new Proxy({}, { getOwnPropertyDescriptor() { throw thrown; } })],
        ['SELECT ? AS a', list]
    ];
    for (const [sql, params] of values) {
        assert.equal(failure(/** @type {string} */ (sql), params, ERROR_CODES.INVALID_ARGUMENT, /object that holds them threw an error/).cause, thrown);
    }
});

test('a parameter cannot stand for a column, and LIMIT and OFFSET need a whole number', () => {
    failure('SELECT id FROM visits ORDER BY ?', ['id'], ERROR_CODES.PARSE_ERROR, /cannot choose the column for ORDER BY/);
    failure('SELECT COUNT(*) AS n FROM visits GROUP BY ?', ['site'], ERROR_CODES.PARSE_ERROR, /cannot choose the column for GROUP BY/);
    for (const value of [-1, 1.5, '1', null, true, NaN, Infinity]) {
        failure('SELECT id FROM visits LIMIT ?', [value], ERROR_CODES.INVALID_ARGUMENT, /after LIMIT must be a whole number/);
        failure('SELECT id FROM visits OFFSET ?', [value], ERROR_CODES.INVALID_ARGUMENT, /after OFFSET must be a whole number/);
    }
    failure('SELECT id FROM visits WHERE site > ?', [5], ERROR_CODES.TYPE_MISMATCH, /cannot compare values of the types TEXT and INTEGER/);
});

test('whether a grouped statement is valid does not depend on the values', () => {
    const database = createDatabase();
    // The same parameter is the same expression. Two parameters are two expressions, also when their values are equal.
    assert.equal(database.querySync('SELECT id + $1 AS a, COUNT(*) AS n FROM visits GROUP BY id + $1', [1]).rowCount, 3);
    for (const params of [[1, 1], [1, 2]]) {
        failure('SELECT id + ? AS a, COUNT(*) AS n FROM visits GROUP BY id + ?', params, ERROR_CODES.GROUPING_ERROR, /column "id" has to appear in GROUP BY/);
        failure('SELECT id + -? AS a, COUNT(*) AS n FROM visits GROUP BY id + -?', params, ERROR_CODES.GROUPING_ERROR, /column "id" has to appear in GROUP BY/);
    }
    // A parameter with a sign in front is another expression than the parameter alone, also when the value is zero.
    failure('SELECT id + -$1 AS a, COUNT(*) AS n FROM visits GROUP BY id + $1', [0], ERROR_CODES.GROUPING_ERROR, /column "id" has to appear in GROUP BY/);
});
