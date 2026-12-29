// This file is part of Tallykeet
// tests/engine/tables.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Tests for registering tables: the types the engine finds, NULL and hostile keys, new revisions, and data it cannot store yet.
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
import { runInNewContext } from 'node:vm';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { createObjectRowsSource } from '../../src/sources/object-rows.js';

/**
 * Checks that a call fails with a given error code.
 * @param {() => unknown} call
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} [pattern] What the message must say.
 * @returns {TallykeetError}
 */
function engineError(call, definition, pattern) {
    try {
        call();
    } catch (error) {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, definition.code, error.message);
        if (pattern !== undefined) {
            assert.match(error.message, pattern);
        }
        return error;
    }
    throw new assert.AssertionError({ message: 'The call did not fail.' });
}

/** @param {Array<{name: string, type: {name: string}, nullable: boolean}>} schema */
const summaryOf = (schema) => schema.map((column) => `${column.name} ${column.type.name}${column.nullable ? '' : ' NOT NULL'}`);

/* ### Types ### */

test('register finds the columns and the type of each from the values', () => {
    const database = new Database();
    const registered = database.register('samples', [
        { whole: 1, large: 5000000000, fraction: 1.5, label: 'x', flag: true, nothing: null, sometimes: 1 },
        { whole: -2, large: 7, fraction: 2, label: '', flag: false, later: 'only in the second row' }
    ]);
    assert.equal(registered.revision, 1);
    assert.deepEqual(summaryOf(registered.schema), [
        'whole INTEGER NOT NULL', 'large BIGINT NOT NULL', 'fraction DOUBLE NOT NULL', 'label TEXT NOT NULL', 'flag BOOLEAN NOT NULL',
        'nothing NULL', 'sometimes INTEGER', 'later TEXT'
    ]);
    assert.deepEqual(database.querySync('SELECT * FROM samples').toRows(), [
        { whole: 1, large: 5000000000, fraction: 1.5, label: 'x', flag: true, nothing: null, sometimes: 1, later: null },
        { whole: -2, large: 7, fraction: 2, label: '', flag: false, nothing: null, sometimes: null, later: 'only in the second row' }
    ]);
});

test('a missing key, null, and undefined are all NULL, and zero, false, and an empty text are values', () => {
    const database = new Database();
    database.register('t', [{ id: 1, n: 0, f: false, s: '' }, { id: 2, n: null, f: undefined }, { id: 3 }]);
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS every_row, COUNT(n) AS n, COUNT(f) AS f, COUNT(s) AS s FROM t').toRows(), [{ every_row: 3, n: 1, f: 1, s: 1 }]);
    assert.deepEqual(database.querySync('SELECT id FROM t WHERE n IS NULL ORDER BY id').toRows(), [{ id: 2 }, { id: 3 }]);
});

test('negative zero, NaN, and the infinities are DOUBLE values and come back unchanged', () => {
    const database = new Database();
    assert.deepEqual(summaryOf(database.register('t', [{ v: -0 }, { v: NaN }, { v: Infinity }, { v: -Infinity }, { v: 1 }]).schema), ['v DOUBLE NOT NULL']);
    const values = database.querySync('SELECT v FROM t').toRows().map((row) => row.v);
    assert.ok(Object.is(values[0], -0));
    assert.ok(Number.isNaN(values[1]));
    assert.deepEqual(values.slice(2), [Infinity, -Infinity, 1]);
});

test('a text value that looks like a number stays text and keeps its leading zeros', () => {
    const database = new Database();
    assert.deepEqual(summaryOf(database.register('t', [{ id: '007' }, { id: '12' }]).schema), ['id TEXT NOT NULL']);
    assert.deepEqual(database.querySync("SELECT id FROM t WHERE id = '007'").toRows(), [{ id: '007' }]);
});

test('a BigInt value that a number holds exactly is a whole number, and a larger one is not stored yet', () => {
    const database = new Database();
    assert.deepEqual(summaryOf(database.register('small', [{ v: 12n }, { v: -3n }]).schema), ['v INTEGER NOT NULL']);
    assert.deepEqual(summaryOf(database.register('large', [{ v: 5000000000n }, { v: 1 }]).schema), ['v BIGINT NOT NULL']);
    assert.deepEqual(database.querySync('SELECT SUM(v) AS total FROM large').toRows(), [{ total: 5000000001 }]);
    const error = engineError(() => database.register('wide', [{ identifier: 2n ** 60n }]), ERROR_CODES.NOT_IMPLEMENTED, /cannot store a whole number above 9007199254740991 yet/);
    assert.match(String(error.suggestion), /column "identifier" of the table "wide"/);
    assert.ok(!error.message.includes(String(2n ** 60n)) && !String(error.suggestion).includes(String(2n ** 60n)));
});

test('data that the engine cannot store yet is refused when it is registered, and the message holds no value', () => {
    const database = new Database();
    const secret = 'participant-0001';
    const refused = [
        [[{ v: 1 }, { v: secret }], /cannot store a column that holds values of more than one kind yet/, /column "v" of the table "t"/],
        [[{ v: true }, { v: 0 }], /values of more than one kind/, /column "v"/],
        [[{ v: { name: secret } }], /cannot store a nested value yet/, /column "v" of the table "t"/],
        [[{ v: [secret] }], /cannot store a nested value yet/, /column "v"/],
        [[{ v: new Date(0) }, { v: secret }], /values of more than one kind/, /column "v"/],
        [[{ v: [secret] }, { v: new Date(0) }], /cannot store a nested value yet/, /column "v"/],
        [[{ v: () => secret }], /cannot store a function or a symbol yet/, /column "v"/],
        [[{ v: 1 }, secret], /cannot read rows that are not plain objects yet/, /table "t" has such a row/],
        [[[1, 2]], /rows that are not plain objects/, /table "t"/],
        [[null], /rows that are not plain objects/, /table "t"/],
        [[new (class Reading { v = 1; })()], /rows that are not plain objects/, /table "t"/],
        [[new Date(0)], /rows that are not plain objects/, /table "t"/],
        [{ v: [1, 2] }, /register this kind of value as a table/, /array of plain objects/],
        [secret, /register this kind of value as a table/, /array of plain objects/],
        [new Map(), /register this kind of value as a table/, /array of plain objects/]
    ];
    for (const [data, pattern, suggestion] of refused) {
        const error = engineError(() => database.register('t', data), ERROR_CODES.NOT_IMPLEMENTED, pattern);
        assert.match(String(error.suggestion), suggestion);
        assert.ok(!error.message.includes(secret) && !String(error.suggestion).includes(secret), error.message);
    }
    assert.equal(database.unregister('t'), false);
    engineError(() => database.register('t', [], { schema: { v: 'INTEGER' } }), ERROR_CODES.NOT_IMPLEMENTED, /declared schema/);
});

test('rows without a prototype are plain objects too, and so are rows from another script context', () => {
    const database = new Database();
    const row = Object.create(null);
    row.id = 4;
    database.register('t', [row]);
    assert.deepEqual(database.querySync('SELECT id FROM t').toRows(), [{ id: 4 }]);

    // A frame or a worker has an Object.prototype of its own. This context stands for one.
    const foreignRows = runInNewContext('[{ id: 1, name: "a" }, { id: 2, constructor: "c" }]');
    assert.notEqual(Object.getPrototypeOf(foreignRows[0]), Object.prototype);
    database.register('foreign', foreignRows);
    assert.deepEqual(database.querySync('SELECT id, name, "constructor" FROM foreign ORDER BY id').toRows(),
        [{ id: 1, name: 'a', constructor: null }, { id: 2, name: null, constructor: 'c' }]);
    const foreignInstance = runInNewContext('[new (class Reading { constructor() { this.id = 1; } })()]');
    engineError(() => database.register('instances', foreignInstance), ERROR_CODES.NOT_IMPLEMENTED, /rows that are not plain objects/);
});

/* ### Hostile keys ### */

test('a key such as __proto__ or constructor is a column like any other, and an object without the key gives NULL', () => {
    const database = new Database();
    const hostile = JSON.parse('{"id": 1, "__proto__": 5, "constructor": "c", "toString": "t", "hasOwnProperty": "h"}');
    database.register('t', [hostile, { id: 2 }]);
    const rows = database.querySync('SELECT id, "__proto__", "constructor", "toString", "hasOwnProperty" FROM t ORDER BY id').toRows();
    assert.equal(rows.length, 2);
    for (const row of rows) {
        assert.equal(Object.getPrototypeOf(row), Object.prototype);
        assert.deepEqual(Object.keys(row), ['id', '__proto__', 'constructor', 'toString', 'hasOwnProperty']);
    }
    const valuesOf = (/** @type {Record<string, unknown>} */ row) => Object.keys(row).map((key) => /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(row, key)).value);
    assert.deepEqual(valuesOf(rows[0]), [1, 5, 'c', 't', 'h']);
    assert.deepEqual(valuesOf(rows[1]), [2, null, null, null, null]);
    assert.deepEqual(Object.keys(database.querySync('SELECT "__proto__" FROM t').toColumns()), ['__proto__']);
    assert.equal(/** @type {any} */ ({}).polluted, undefined);
});

/* ### Names and revisions ### */

test('table names match without regard to letter case, and a name can be registered once', () => {
    const database = new Database();
    database.register('Readings', [{ id: 1 }]);
    assert.deepEqual(database.querySync('SELECT id FROM READINGS').toRows(), [{ id: 1 }]);
    assert.deepEqual(database.querySync('SELECT id FROM main.readings').toRows(), [{ id: 1 }]);
    const error = engineError(() => database.register('readings', []), ERROR_CODES.INVALID_ARGUMENT, /table named "readings" already exists/);
    assert.match(String(error.suggestion), /replace/);
    for (const name of ['', '   ', 5, null, undefined]) {
        engineError(() => database.register(/** @type {any} */ (name), []), ERROR_CODES.INVALID_ARGUMENT, /table name must be text/);
    }
});

test('replace publishes new data as the next revision, and unregister removes the table', () => {
    const database = new Database();
    database.register('t', [{ id: 1 }]);
    const replaced = database.replace('T', [{ id: 'a', extra: true }]);
    assert.equal(replaced.revision, 2);
    assert.deepEqual(summaryOf(replaced.schema), ['id TEXT NOT NULL', 'extra BOOLEAN NOT NULL']);
    assert.deepEqual(database.querySync('SELECT id, extra FROM t').toRows(), [{ id: 'a', extra: true }]);
    engineError(() => database.replace('missing', []), ERROR_CODES.UNKNOWN_RELATION, /no table named "missing"/);
    assert.equal(database.unregister('t'), true);
    assert.equal(database.unregister('t'), false);
    const error = engineError(() => database.querySync('SELECT id FROM t'), ERROR_CODES.UNKNOWN_RELATION, /no table named "t"/);
    assert.match(String(error.suggestion), /register/);
});

test('data that changed in place is noticed, and touch publishes it as a new revision', () => {
    const database = new Database();
    const rows = [{ id: 1, v: 10 }];
    database.register('t', rows);
    rows[0].v = /** @type {any} */ ('ten');
    const changed = engineError(() => database.querySync('SELECT v FROM t'), ERROR_CODES.SOURCE_CHANGED, /data of the table "t" changed/);
    assert.match(String(changed.suggestion), /touch/);
    assert.equal(database.touch('t'), 2);
    assert.deepEqual(database.querySync('SELECT v FROM t').toRows(), [{ v: 'ten' }]);
    rows.push({ id: 2, v: /** @type {any} */ ('two') });
    engineError(() => database.querySync('SELECT v FROM t'), ERROR_CODES.SOURCE_CHANGED);
    assert.equal(database.touch('t'), 3);
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n FROM t').toRows(), [{ n: 2 }]);
    engineError(() => database.touch('missing'), ERROR_CODES.UNKNOWN_RELATION);
});

test('an empty array is a table with no rows', () => {
    const database = new Database();
    assert.deepEqual(database.register('t', []), { schema: [], revision: 1 });
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n FROM t').toRows(), [{ n: 0 }]);
});

test('a closed Database refuses to register data and to run statements', async () => {
    const database = new Database();
    database.register('t', [{ id: 1 }]);
    database.close();
    engineError(() => database.register('u', []), ERROR_CODES.INVALID_ARGUMENT, /Database is closed/);
    engineError(() => database.querySync('SELECT 1 AS one'), ERROR_CODES.INVALID_ARGUMENT, /Database is closed/);
    await assert.rejects(database.query('SELECT 1 AS one'), /Database is closed/);
});

/* ### Data that runs code when it is read ### */

test('a getter on a registered object is a column like any other', () => {
    const database = new Database();
    database.register('t', [{ a: 1, get b() { return 2.5; } }, { a: 2, get b() { return null; } }]);
    assert.deepEqual(database.querySync('SELECT a, b FROM t ORDER BY a').toRows(), [{ a: 1, b: 2.5 }, { a: 2, b: null }]);
    // Some frameworks wrap each object in a Proxy.
    database.register('wrapped', [new Proxy({ a: 7 }, { get: (target, key) => Reflect.get(target, key) })]);
    assert.deepEqual(database.querySync('SELECT a FROM wrapped').toRows(), [{ a: 7 }]);
});

test('an error of code in the data is replaced by one that holds no data value', () => {
    const secret = 'participant-7';
    // The class of the error makes no difference, because code of the host can create an error of the engine as well.
    for (const thrown of [new Error(secret), new TallykeetError(ERROR_CODES.TYPE_MISMATCH, secret), secret, undefined]) {
        const row = { a: 1, get b() { throw thrown; } };
        const error = engineError(() => new Database().register('t', [row]), ERROR_CODES.SOURCE_FAILED, /The data of the table "t" threw an error while the engine read the column "b"/);
        assert.ok(!error.message.includes(secret) && !String(error.suggestion).includes(secret));
        assert.equal(error.cause, thrown);
    }
    // An object that cannot be inspected at all names no column.
    const closed = new Proxy({}, { ownKeys() { throw new Error(secret); } });
    engineError(() => new Database().register('t', [closed]), ERROR_CODES.SOURCE_FAILED, /threw an error while the engine read a row/);
    // The code can also fail later, when a statement builds the column.
    let broken = false;
    const database = new Database();
    database.register('t', [{ get b() { if (broken) { throw new Error(secret); } return 1; } }]);
    broken = true;
    engineError(() => database.querySync('SELECT b FROM t'), ERROR_CODES.SOURCE_FAILED, /threw an error while the engine read the column "b"/);
});

test('a getter that gives a value of another type later ends with an error and never with a wrong value', () => {
    for (const later of ['text', 2.5, true, 3000000000]) {
        let reads = 0;
        const database = new Database();
        database.register('t', [{ get b() { reads += 1; return reads === 1 ? 1 : later; } }]);
        engineError(() => database.querySync('SELECT b FROM t'), ERROR_CODES.SOURCE_CHANGED, /changed after the table was registered/);
    }
});

/* ### Size ### */

test('the source for arrays of objects counts the columns of a scan before it reads a row for them', () => {
    let reads = 0;
    // Grain: 100 rows. Reading x is counted, so the test can tell whether a column was built.
    const rows = Array.from({ length: 100 }, (_, index) => ({ get x() { reads += 1; return index + 0.5; }, y: index }));
    const source = createObjectRowsSource('t', rows);
    reads = 0;

    // A scan that may not hold its columns builds none of them.
    assert.throws(() => source.scan({ columns: ['y', 'x'], reserve: () => { throw new RangeError('no room'); } }), RangeError);
    assert.equal(reads, 0);

    // One call for the whole request: 8 bytes for each DOUBLE, 4 for each INTEGER, and 13 bytes of validity bitmap for each column.
    /** @type {Array<number>} */
    const counted = [];
    const reserve = (/** @type {number} */ bytes) => { counted.push(bytes); };
    source.scan({ columns: ['x', 'y', 'x'], reserve });
    assert.deepEqual(counted, [813 + 413]);
    assert.equal(reads, 100);

    // A column that an earlier scan built counts again and is not built again.
    source.scan({ columns: ['x'], reserve });
    assert.deepEqual(counted, [813 + 413, 813]);
    assert.equal(reads, 100);

    // A request without the function is served as before.
    assert.equal([...source.scan({ columns: ['y'] }).batches].length, 1);
    assert.throws(() => source.scan({ columns: ['z'], reserve }), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.SOURCE_FAILED.code);
    assert.equal(counted.length, 2);
});

test('a table larger than one batch gives the same answers as a small one', () => {
    const database = new Database();
    const rowCount = 5000;
    // Grain: one row per whole number from 0 to 4,999. Every seventh row has no value.
    database.register('numbers', Array.from({ length: rowCount }, (_, index) => ({ id: index, value: index % 7 === 0 ? null : index, label: `row ${index % 3}` })));
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n, COUNT(value) AS n_value, SUM(value) AS total, MIN(id) AS lo, MAX(id) AS hi FROM numbers WHERE id >= 2040').toRows(),
        [{ n: 2960, n_value: 2537, total: 2960 * (2040 + 4999) / 2 - [...Array(rowCount).keys()].filter((index) => index >= 2040 && index % 7 === 0).reduce((sum, index) => sum + index, 0), lo: 2040, hi: 4999 }]);
    assert.deepEqual(database.querySync('SELECT id FROM numbers ORDER BY id LIMIT 4 OFFSET 2046').toRows().map((row) => row.id), [2046, 2047, 2048, 2049]);
    assert.deepEqual(database.querySync('SELECT id FROM numbers WHERE value IS NULL ORDER BY id DESC LIMIT 2').toRows().map((row) => row.id), [4998, 4991]);
    assert.deepEqual(database.querySync('SELECT label, COUNT(*) AS n FROM numbers GROUP BY label ORDER BY label').toRows(),
        [{ label: 'row 0', n: 1667 }, { label: 'row 1', n: 1667 }, { label: 'row 2', n: 1666 }]);
});
