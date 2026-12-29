// This file is part of Tallykeet
// tests/engine/session-objects.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests the statements that create, replace, and drop tables and views, and the views that a statement reads.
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

// The file tests/fixtures/session-objects.json holds the answers of PostgreSQL. The tests here
// cover the result object, the stored rows, limits, statements that run at the same time, the
// tables of the host, and views over tables that the host replaced.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { planChange } from '../../src/catalog/changes.js';
import { createCatalog } from '../../src/catalog/memory-catalog.js';
import { BIGINT, DOUBLE, INTEGER, NULL_TYPE, TEXT } from '../../src/core/type-rules.js';
import { NATIVE_PROFILE, PROFILES } from '../../src/core/profiles.js';
import { createTimeZone } from '../../src/core/time-zones.js';
import { createExecutionContext } from '../../src/exec/driver.js';
import { createChangeCollector, createRowStore } from '../../src/exec/stored-rows.js';
import { BATCH_ROWS, createValidity, makeVector, setNull, valueAt, vectorBytes } from '../../src/exec/vectors.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { createFunctionRegistry } from '../../src/functions/registry.js';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { bindSelect } from '../../src/plan/binder.js';
import { MAX_VIEW_DEPTH, MAX_VIEW_NESTING } from '../../src/plan/views.js';
import { parseStatement } from '../../src/sql/parser.js';
import { valuesAgree } from '../harness/lib/compare-outcomes.mjs';
import { decodeValue } from '../harness/lib/fixture-values.mjs';

const { CANCELLED, INVALID_ARGUMENT, NUMERIC_OVERFLOW, PARSE_ERROR, RELATION_EXISTS, RELATION_PROTECTED, RESOURCE_LIMIT, TYPE_MISMATCH, UNKNOWN_COLUMN,
    UNKNOWN_RELATION, UNSUPPORTED_FEATURE, VIEW_DEPENDENCY, WRONG_RELATION_KIND } = ERROR_CODES;

/**
 * @param {import('../../src/database.js').DatabaseOptions} [options]
 * @returns {Database} A database with one table of the host. Grain: one row for each id.
 */
function createDatabase(options) {
    const database = new Database(options);
    database.register('visits', [{ id: 1, site: 'n', score: 5 }, { id: 2, site: null, score: 7 }, { id: 3, site: 's', score: null }]);
    return database;
}

/** @param {Database} database @param {string} sql @returns {Array<Array<unknown>>} The values of each row. */
const rowsOf = (database, sql) => database.querySync(sql).toRows().map((row) => Object.values(row));

/** @param {Database} database @returns {Array<string>} Every object of the session with its kind and its revision. */
const objectsOf = (database) => database.querySync('SHOW TABLES').toRows().map((row) => `${row.kind} ${row.name} ${row.revision}`);

/**
 * Checks an error of the engine.
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} pattern What the message has to say.
 * @param {RegExp} [suggestion] What the suggestion has to say.
 * @returns {(error: unknown) => boolean}
 */
const errorWith = (definition, pattern, suggestion) => (error) => {
    assert.ok(error instanceof TallykeetError, String(error));
    assert.equal(error.code, definition.code, error.message);
    assert.match(error.message, pattern);
    if (suggestion !== undefined) {
        assert.match(String(error.suggestion), suggestion);
    }
    return true;
};

/** @param {Database} database @param {string} sql @param {{code: string}} definition @param {RegExp} pattern @param {RegExp} [suggestion] */
const failure = (database, sql, definition, pattern, suggestion) => assert.throws(() => database.querySync(sql), errorWith(definition, pattern, suggestion), sql);

/* ### Results and drivers ### */

test('the asynchronous driver gives the results of the reference too', async () => {
    const fixture = JSON.parse(readFileSync(new URL('../fixtures/session-objects.json', import.meta.url), 'utf8'));
    const database = new Database();
    for (const [name, table] of Object.entries(fixture.tables)) {
        database.register(name, table.rows.map((/** @type {Array<unknown>} */ row) => Object.fromEntries(table.columns.map((/** @type {string} */ column, /** @type {number} */ index) => [column, decodeValue(row[index], name)]))));
    }
    for (const entry of fixture.cases) {
        if (entry.expectedError !== undefined) {
            await assert.rejects(database.query(entry.sql), errorWith({ code: entry.expectedError }, /./), entry.id);
            continue;
        }
        const result = await database.query(entry.sql);
        assert.equal(result.change?.rowCount ?? undefined, entry.storedRows, entry.id);
        const rows = result.toRows().map((row) => Object.values(row));
        assert.equal(rows.length, entry.expected.length, entry.id);
        rows.forEach((row, index) => row.forEach((value, position) => {
            assert.ok(valuesAgree(value, decodeValue(entry.expected[index][position], entry.id), result.columns[position].type.name), entry.id);
        }));
    }
});

test('a statement that changes the session returns no columns and no rows, and says what it changed', async () => {
    const statements = [
        ['CREATE TABLE Kept AS SELECT id, score / 0 AS none FROM visits WHERE id > 1', { action: 'created', kind: 'table', name: 'Kept', revision: 1, rowCount: 2 }],
        ['CREATE OR REPLACE TABLE KEPT AS SELECT id FROM kept', { action: 'replaced', kind: 'table', name: 'KEPT', revision: 2, rowCount: 2 }],
        ['create view v as select id from kept;', { action: 'created', kind: 'view', name: 'v', revision: 1, rowCount: null }],
        ['CREATE OR REPLACE VIEW v AS SELECT id + 1 AS id FROM kept', { action: 'replaced', kind: 'view', name: 'v', revision: 2, rowCount: null }],
        ['CREATE OR REPLACE VIEW w AS SELECT 1 AS one', { action: 'created', kind: 'view', name: 'w', revision: 1, rowCount: null }],
        ['DROP VIEW V', { action: 'dropped', kind: 'view', name: 'v', revision: null, rowCount: null }],
        ['DROP TABLE IF EXISTS main.kept', { action: 'dropped', kind: 'table', name: 'KEPT', revision: null, rowCount: null }],
        ['DROP TABLE IF EXISTS kept', { action: 'none', kind: 'table', name: 'kept', revision: null, rowCount: null }]
    ];
    const first = createDatabase();
    const second = createDatabase();
    for (const [sql, change] of statements) {
        for (const result of [first.querySync(/** @type {string} */ (sql)), await second.query(/** @type {string} */ (sql))]) {
            assert.deepEqual([result.columns, result.rowCount, result.toRows(), result.toColumns()], [[], 0, [], {}], String(sql));
            assert.deepEqual(result.change, change);
        }
    }
    assert.equal(first.querySync('SELECT 1 AS one').change, null);
    // The notes of the query belong to the statement that computed the rows, or that stored the query.
    const notesOf = (/** @type {string} */ sql) => first.querySync(sql).diagnostics.map((note) => [note.code, note.count]);
    assert.deepEqual(notesOf('CREATE TABLE a AS SELECT id / 0 AS none, INV_LOGIT(id) AS p FROM visits'), [['experimental_function', 1], ['division_by_zero', 3]]);
    assert.deepEqual(notesOf('SELECT * FROM a'), []);
    assert.deepEqual(notesOf('CREATE VIEW b AS SELECT id / 0 AS none, INV_LOGIT(id) AS p, p AS q FROM visits'), [['alias_reuse', 1], ['experimental_function', 1]]);
    // A person who reads the numbers of an experimental function through a view gets the note too.
    assert.deepEqual(notesOf('SELECT p FROM b'), [['experimental_function', 1], ['division_by_zero', 3]]);
});

/* ### Stored rows ### */

test('a stored table keeps every type, and NULL, NaN, and negative zero, in memory of its own', () => {
    const database = new Database();
    const rows = Array.from({ length: 5000 }, (_, i) => ({ i, t: i % 3 === 0 ? null : `t${i}`, x: i % 5 === 0 ? NaN : -0, b: i % 2 === 0, big: 9007199254740991 - i, at: new Date(i * 1000), none: null }));
    database.register('m', rows);
    // The filter returns batches that are not full, and the stored rows still read in the order of the query.
    const query = 'SELECT i, t, x, b, big, at, CAST(at AS DATE) AS day, CAST(at AS TIME) AS time, none, NULL AS nothing FROM m WHERE i / 7 <> 100 ORDER BY i DESC';
    const expected = database.querySync(query);
    assert.equal(database.querySync(`CREATE TABLE kept AS ${query}`).change?.rowCount, 4999);
    const stored = database.querySync('SELECT * FROM kept');
    assert.deepEqual(stored.toRows(), expected.toRows());
    assert.ok(Object.is(stored.toRows()[1].x, -0));
    assert.deepEqual(stored.columns.map(({ name, type, nullable }) => ({ name, type, nullable })), expected.columns.map(({ name, type, nullable }) => ({ name, type, nullable })));
    // A change of the table of the host does not reach the stored rows.
    rows[4998].t = 'changed';
    rows.length = 10;
    database.touch('m');
    assert.deepEqual(rowsOf(database, 'SELECT COUNT(*) AS n, MIN(t) AS low FROM kept'), [[4999, 't1']]);
    database.unregister('m');
    assert.deepEqual(rowsOf(database, 'SELECT i, t FROM kept WHERE i = 4999'), [[4999, 't4999']]);
});

test('the store fills batches of one size, counts what it holds, and shares no array with its input', () => {
    const columns = [{ name: 'i', type: INTEGER, nullable: true }, { name: 't', type: TEXT, nullable: true }, { name: 'x', type: DOUBLE, nullable: false }, { name: 'n', type: NULL_TYPE, nullable: true }];
    const { context } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 1e9, timeMs: 60000 } });
    let reserved = 0;
    const store = createRowStore(columns, { ...context, reserve: (bytes) => { reserved += bytes; } });
    const sizes = [1, 0, 2047, 2048, 3, 2048, 1000];
    let next = 0;
    const inputs = sizes.map((length) => {
        const start = next;
        next += length;
        const validity = createValidity(length, true);
        for (let row = 0; row < length; row += 1) {
            if ((start + row) % 7 === 0) {
                setNull(validity, row);
            }
        }
        // The slot of a NULL row can hold anything, and the type NULL can leave out its marks.
        return { length, columns: [makeVector(INTEGER, Int32Array.from({ length }, (_, row) => start + row), validity),
            makeVector(TEXT, Array.from({ length }, (_, row) => `text ${start + row}`), validity), makeVector(DOUBLE, Float64Array.from({ length }, (_, row) => (start + row) / 2), null), makeVector(NULL_TYPE, new Uint8Array(length), null)] };
    });
    inputs.forEach((batch) => store.add(batch));
    const { batches, rowCount } = store.finish();
    const total = sizes.reduce((sum, size) => sum + size, 0);
    assert.equal(rowCount, total);
    assert.deepEqual(batches.map((batch) => batch.length), [BATCH_ROWS, BATCH_ROWS, BATCH_ROWS, total - 3 * BATCH_ROWS]);
    batches.forEach((batch, position) => {
        for (let row = 0; row < batch.length; row += 1) {
            const i = position * BATCH_ROWS + row;
            assert.deepEqual(batch.columns.map((column) => valueAt(column, row)), i % 7 === 0 ? [null, null, i / 2, null] : [i, `text ${i}`, i / 2, null]);
        }
        // Nothing of the slot of a NULL row stays in the engine.
        assert.ok(/** @type {Array<string>} */ (batch.columns[1].values).every((text, row) => (position * BATCH_ROWS + row) % 7 !== 0 || text === ''));
        assert.equal(batch.columns[2].validity, null);
        batch.columns.forEach((column) => assert.equal(column.values.length, batch.length));
    });
    assert.equal(reserved, batches.reduce((sum, batch) => sum + batch.columns.reduce((bytes, column) => bytes + vectorBytes(column), 0), 0));
    const buffers = new Set(inputs.flatMap((batch) => batch.columns.map((column) => /** @type {any} */ (column.values).buffer)).filter(Boolean));
    assert.ok(batches.every((batch) => batch.columns.every((column) => !buffers.has(/** @type {any} */ (column.values).buffer))));
    assert.deepEqual(createRowStore([{ name: 'a', type: BIGINT, nullable: true }], context).finish(), { batches: [], rowCount: 0 });
});

/* ### Statements that fail ### */

test('a statement that fails, passes a limit, or is cancelled leaves the session as it was', async () => {
    const rows = Array.from({ length: 60000 }, (_, i) => ({ i, t: `${i}`.padStart(20, '0') }));
    const prepare = (/** @type {{memoryBytes: number, timeMs: number}} */ limits) => {
        const database = new Database({ limits });
        database.register('m', rows);
        database.querySync('CREATE TABLE kept AS SELECT 1 AS one');
        database.querySync('CREATE VIEW v AS SELECT one FROM kept');
        return { database, before: objectsOf(database) };
    };
    const unchanged = (/** @type {{database: Database, before: Array<string>}} */ { database, before }) => {
        assert.deepEqual(objectsOf(database), before);
        assert.deepEqual(rowsOf(database, 'SELECT one FROM v'), [[1]]);
    };

    const roomy = { memoryBytes: 512 * 1024 * 1024, timeMs: 30000 };
    const failing = prepare(roomy);
    failure(failing.database, 'CREATE OR REPLACE TABLE kept AS SELECT 2147483647 + i AS one FROM m', NUMERIC_OVERFLOW, /./);
    await assert.rejects(failing.database.query('CREATE TABLE other AS SELECT 2147483647 + i AS one FROM m'), errorWith(NUMERIC_OVERFLOW, /./));
    unchanged(failing);

    // Reading counts 12 bytes for each row, because the text belongs to the host. A stored row counts 60 bytes, with the text in full.
    const small = prepare({ memoryBytes: 4000000, timeMs: 30000 });
    assert.deepEqual(rowsOf(small.database, 'SELECT COUNT(i) AS n, MAX(t) AS top FROM m'), [[60000, '59999'.padStart(20, '0')]]);
    failure(small.database, 'CREATE OR REPLACE TABLE kept AS SELECT i AS one, t FROM m', RESOURCE_LIMIT, /memory/, /limits\.memoryBytes/);
    unchanged(small);
    // A statement that fails gives its memory back, and a stored table counts in each statement that reads it, as an imported one does.
    small.database.querySync('CREATE TABLE half AS SELECT i, t FROM m WHERE i < 30000');
    failure(small.database, 'SELECT COUNT(a.t) AS n FROM half AS a CROSS JOIN (SELECT t FROM half WHERE i < 0) AS b CROSS JOIN (SELECT MAX(t) AS t FROM half) AS c', RESOURCE_LIMIT, /memory/);

    const slow = prepare({ memoryBytes: 512 * 1024 * 1024, timeMs: 100 });
    failure(slow.database, 'CREATE TABLE other AS SELECT COUNT(*) AS n FROM m AS a CROSS JOIN m AS b', RESOURCE_LIMIT, /time limit/);
    unchanged(slow);

    const cancelled = prepare(roomy);
    const early = new AbortController();
    early.abort();
    for (const sql of ['CREATE TABLE other AS SELECT 1 AS one', 'CREATE VIEW other AS SELECT 1 AS one', 'DROP VIEW v', 'DROP VIEW IF EXISTS missing']) {
        assert.throws(() => cancelled.database.querySync(sql, undefined, { signal: early.signal }), errorWith(CANCELLED, /./), sql);
        await assert.rejects(cancelled.database.query(sql, undefined, { signal: early.signal }), errorWith(CANCELLED, /./), sql);
    }
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(cancelled.database.query('CREATE OR REPLACE TABLE kept AS SELECT COUNT(*) AS one FROM m AS a CROSS JOIN m AS b', undefined, { signal: controller.signal }), errorWith(CANCELLED, /./));
    unchanged(cancelled);
});

test('a request to cancel and the time limit still count after the last row arrived', () => {
    let elapsed = 0;
    const controller = new AbortController();
    const change = /** @type {any} */ ({ step: 'Create table', name: 't', query: null, columns: [{ name: 'a', type: INTEGER, nullable: false }], apply: () => assert.fail('The change was applied.') });
    const finish = (/** @type {AbortSignal|undefined} */ signal, /** @type {() => void} */ meanwhile) => {
        const { context } = createExecutionContext({ signal, clock: { now: () => 0 }, limits: { memoryBytes: 1e6, timeMs: 50 } });
        const collector = createChangeCollector(change, { ...context, elapsedMs: () => elapsed }, () => {});
        collector.add({ length: 1, columns: [makeVector(INTEGER, Int32Array.of(1), null)] });
        meanwhile();
        return () => collector.finish([]);
    };
    assert.throws(finish(controller.signal, () => controller.abort()), errorWith(CANCELLED, /./));
    assert.throws(finish(undefined, () => { elapsed = 51; }), errorWith(RESOURCE_LIMIT, /time limit/));
});

test('the limits are checked directly before the catalog changes, after every view was read again', () => {
    const catalog = createCatalog();
    /** @type {Array<string>} */
    const events = [];
    const watched = Object.fromEntries(Object.entries(catalog).map(([name, method]) => [name, (/** @type {Array<any>} */ ...values) => {
        events.push(name);
        return /** @type {any} */ (method)(...values);
    }]));
    const environment = { catalog: /** @type {any} */ (watched), functions: createFunctionRegistry(BUILT_IN_FUNCTIONS), timeZone: createTimeZone('UTC'), weekStart: 0, now: () => 0, profile: NATIVE_PROFILE, profiles: PROFILES };
    const change = (/** @type {string} */ sql) => planChange(/** @type {any} */ (parseStatement(sql).statement), environment);
    const none = { batches: [], rowCount: 0 };
    change('CREATE TABLE t AS SELECT 1 AS a').apply(none, () => {});
    change('CREATE VIEW v AS SELECT a FROM t').apply(null, () => {});
    change('CREATE TABLE alone AS SELECT 1 AS a').apply(none, () => {});
    for (const [sql, stored, last] of /** @type {Array<[string, any, string]>} */ ([
        ['CREATE OR REPLACE TABLE t AS SELECT 2 AS a', none, 'put'], ['CREATE OR REPLACE VIEW v AS SELECT a + 1 AS a FROM t', null, 'put'], ['DROP TABLE alone', null, 'remove']
    ])) {
        const { apply } = change(sql);
        const before = catalog.list({});
        events.length = 0;
        assert.throws(() => apply(stored, () => {
            events.push('limits');
            throw new Error('stop');
        }), /stop/);
        assert.equal(events.at(-1), 'limits', sql);
        assert.deepEqual(catalog.list({}), before, sql);
        apply(stored, () => events.push('limits'));
        assert.deepEqual(events.slice(-2), ['limits', last], sql);
    }
});

test('a change is checked again at the moment at which it is applied, because other statements run in between', async () => {
    const rows = Array.from({ length: 400 }, (_, i) => ({ i }));
    const slowQuery = 'SELECT COUNT(*) AS n FROM m AS a CROSS JOIN m AS b CROSS JOIN m AS c WHERE a.i < 40';
    const database = new Database();
    database.register('m', rows);
    // Another statement takes the name.
    const taken = database.query(`CREATE TABLE a AS ${slowQuery}`);
    database.querySync('CREATE TABLE a AS SELECT 1 AS one');
    await assert.rejects(taken, errorWith(RELATION_EXISTS, /A table named "a" already exists/));
    assert.deepEqual(rowsOf(database, 'SELECT * FROM a'), [[1]]);
    // The host takes the name with a table of its own, which SQL cannot replace.
    const overHost = database.query(`CREATE OR REPLACE TABLE b AS ${slowQuery}`);
    database.register('b', [{ mine: 1 }]);
    await assert.rejects(overHost, errorWith(RELATION_PROTECTED, /./));
    // A replacement that comes second gets the next revision, and it reads the rows that were there when it started.
    const second = database.query('CREATE OR REPLACE TABLE a AS SELECT a.one + 10 AS one FROM a CROSS JOIN m AS b CROSS JOIN m AS c WHERE b.i = 0 AND c.i = 0');
    database.querySync('CREATE OR REPLACE TABLE a AS SELECT 2 AS one');
    assert.equal((await second).change?.revision, 3);
    assert.deepEqual(rowsOf(database, 'SELECT * FROM a'), [[11]]);
    // The table under a new view disappears before the view exists, and so does the object of a DROP.
    const view = database.query('CREATE VIEW v AS SELECT one FROM a');
    const drop = database.query('DROP TABLE a');
    database.querySync('DROP TABLE a');
    await assert.rejects(view, errorWith(UNKNOWN_RELATION, /no table named "a"/));
    await assert.rejects(drop, errorWith(UNKNOWN_RELATION, /no table named "a"/));
    // A new view reads the table that a DROP is about to remove.
    database.querySync('CREATE TABLE a AS SELECT 3 AS one');
    const late = database.query('DROP TABLE a');
    database.querySync('CREATE VIEW v AS SELECT one FROM a');
    await assert.rejects(late, errorWith(VIEW_DEPENDENCY, /"v"/));
    // A query that runs keeps the revision that it started with, also when the table is dropped.
    database.querySync('DROP VIEW v');
    const reader = database.query('SELECT MAX(a.one) AS top FROM a CROSS JOIN m AS b CROSS JOIN m AS c');
    database.querySync('DROP TABLE a');
    assert.deepEqual((await reader).toRows(), [{ top: 3 }]);
    // Closing the session ends a statement that runs, and nothing is stored.
    const closing = database.query(`CREATE TABLE z AS ${slowQuery}`);
    database.close();
    await assert.rejects(closing, errorWith(INVALID_ARGUMENT, /closed/));
});

/* ### Objects of the host ### */

test('SQL changes only what SQL created, and the methods of the host leave views alone', async () => {
    const database = createDatabase();
    await database.import('ages', '{"age": 30}', { format: 'jsonl' });
    for (const name of ['visits', 'ages']) {
        failure(database, `DROP TABLE ${name}`, RELATION_PROTECTED, new RegExp(`cannot drop the table "${name}", because the application added it`), /replace and unregister/);
        failure(database, `DROP TABLE IF EXISTS ${name}`, RELATION_PROTECTED, /./);
        failure(database, `CREATE OR REPLACE TABLE ${name} AS SELECT 1 AS one`, RELATION_PROTECTED, /cannot replace the table/);
        failure(database, `CREATE TABLE ${name} AS SELECT 1 AS one`, RELATION_EXISTS, /already exists/, /^Use another name\.$/);
        failure(database, `CREATE OR REPLACE VIEW ${name} AS SELECT 1 AS one`, WRONG_RELATION_KIND, /replaces only a view/);
    }
    database.querySync('CREATE TABLE mine AS SELECT 1 AS one');
    database.querySync('CREATE VIEW v AS SELECT one FROM mine');
    for (const act of [() => database.register('V', []), () => database.replace('v', []), () => database.unregister('v'), () => database.touch('v')]) {
        assert.throws(act, errorWith(INVALID_ARGUMENT, /"v" belongs to a view/, /DROP VIEW/));
    }
    await assert.rejects(database.import('v', '{"a": 1}', { format: 'jsonl' }), errorWith(INVALID_ARGUMENT, /belongs to a view/));
    assert.throws(() => database.register('mine', []), errorWith(INVALID_ARGUMENT, /already exists/));
    // A host can change a table that SQL created. With its own data in it, the table is a table of the host.
    assert.equal(database.touch('mine'), 2);
    assert.deepEqual(rowsOf(database, 'SELECT * FROM v'), [[1]]);
    assert.equal(database.replace('mine', [{ one: 5 }]).revision, 3);
    assert.deepEqual(rowsOf(database, 'SELECT * FROM v'), [[5]]);
    failure(database, 'CREATE OR REPLACE TABLE mine AS SELECT 1 AS one', RELATION_PROTECTED, /./);
    database.querySync('CREATE TABLE other AS SELECT 1 AS one');
    assert.equal(database.unregister('other'), true);
    assert.equal(database.unregister('other'), false);
    assert.deepEqual(objectsOf(database), ['table ages 1', 'table mine 3', 'view v 1', 'table visits 1']);
});

/* ### Views over tables that change ### */

test('a view keeps the columns that it was created with, whatever columns its table gains', () => {
    const database = new Database();
    database.register('t', [{ a: 1, b: 2 }]);
    database.register('u', [{ a: 1, c: 3 }]);
    database.querySync('CREATE VIEW every AS SELECT * FROM t');
    database.querySync('CREATE VIEW pair AS SELECT b, c FROM t JOIN u USING (a)');
    database.querySync('CREATE VIEW named AS SELECT b + 1 AS d FROM t WHERE d > 0');
    database.querySync('CREATE VIEW outside AS SELECT * FROM every');
    // The new table has its columns in another order, one of them in another letter case, and new ones whose names the views use.
    database.replace('t', [{ d: -5, c: 9, B: 20, a: 1 }]);
    const labels = (/** @type {string} */ sql) => database.querySync(sql).columns.map((column) => column.name);
    assert.deepEqual([labels('SELECT * FROM every'), rowsOf(database, 'SELECT * FROM every')], [['a', 'b'], [[1, 20]]]);
    assert.deepEqual([labels('SELECT * FROM pair'), rowsOf(database, 'SELECT * FROM pair')], [['b', 'c'], [[20, 3]]]);
    assert.deepEqual(rowsOf(database, 'SELECT * FROM named'), [[21]]);
    assert.deepEqual([labels('SELECT * FROM outside'), rowsOf(database, 'SELECT * FROM outside')], [['a', 'b'], [[1, 20]]]);
    assert.deepEqual(labels('SELECT * FROM t'), ['d', 'c', 'B', 'a']);
    // Two columns that differ in letter case can both be meant, unless one is written as before.
    database.replace('t', [{ a: 1, B: 20, b: 30 }]);
    assert.deepEqual(rowsOf(database, 'SELECT * FROM every'), [[1, 30]]);
    // A new view with more columns does not change a view that reads all of its columns.
    database.querySync('CREATE OR REPLACE VIEW every AS SELECT 0 AS z, b, a FROM t');
    assert.deepEqual([labels('SELECT * FROM outside'), rowsOf(database, 'SELECT * FROM outside')], [['a', 'b'], [[1, 30]]]);
    // The types follow the data.
    database.replace('t', [{ a: 'x', b: 1.5 }]);
    assert.deepEqual(database.querySync('DESCRIBE every').toRows().map((row) => `${row.name} ${row.type}`), ['z INTEGER', 'b DOUBLE', 'a TEXT']);
});

test('a view that lost a column or a table is an error that names it, and the view works again when it returns', () => {
    const database = new Database();
    database.register('t', [{ a: 1, b: 2 }]);
    database.register('u', [{ a: 1, c: 3 }]);
    database.querySync('CREATE VIEW every AS SELECT * FROM t');
    // After the column b is gone, the name b in WHERE must not start to mean the alias.
    database.querySync('CREATE VIEW shadowed AS SELECT a + 100 AS b FROM t WHERE b < 50');
    database.querySync('CREATE VIEW joined AS SELECT c FROM t JOIN u USING (a)');
    database.querySync('CREATE VIEW starred AS SELECT t.* FROM t CROSS JOIN u');
    database.querySync('CREATE VIEW fine AS SELECT a FROM t');
    database.querySync('CREATE VIEW outside AS SELECT a FROM every');
    database.replace('t', [{ a: 1 }]);
    for (const view of ['every', 'shadowed', 'starred']) {
        failure(database, `SELECT 1 AS one FROM ${view}`, UNKNOWN_COLUMN, new RegExp(`^The view "${view}" cannot be read\\. The table "t" no longer has the column "b"\\.$`), /CREATE OR REPLACE VIEW/);
        failure(database, `DESCRIBE ${view}`, UNKNOWN_COLUMN, /"b"/);
    }
    failure(database, 'SELECT\n  a FROM outside', UNKNOWN_COLUMN, /^The view "outside" cannot be read\. The view "every" cannot be read\. The table "t" no longer has the column "b"\.$/);
    assert.throws(() => database.querySync('SELECT\n  a FROM outside'), (error) => error instanceof TallykeetError && error.position?.line === 2 && error.position.column === 10 && error.cause instanceof TallykeetError);
    // A view that does not need the column still works.
    assert.deepEqual([rowsOf(database, 'SELECT * FROM fine'), rowsOf(database, 'SELECT * FROM joined')], [[[1]], [[3]]]);
    database.replace('t', [{ x: 1 }]);
    failure(database, 'SELECT c FROM joined', UNKNOWN_COLUMN, /The table "t" no longer has the column "a"/);
    database.unregister('t');
    failure(database, 'SELECT a FROM fine', UNKNOWN_RELATION, /^The view "fine" cannot be read\. There is no table named "t"\.$/);
    // The list of the objects never fails because of a view.
    assert.equal(database.querySync('SHOW TABLES').toRows().find((row) => row.name === 'fine')?.column_count, 1);
    database.register('t', [{ b: 5, a: 7 }]);
    assert.deepEqual([rowsOf(database, 'SELECT * FROM fine'), rowsOf(database, 'SELECT * FROM every'), rowsOf(database, 'SELECT * FROM shadowed')], [[[7]], [[7, 5]], [[107]]]);
    // New types can make the query of a view wrong.
    database.replace('t', [{ a: 'x', b: 5 }]);
    failure(database, 'SELECT * FROM shadowed', TYPE_MISMATCH, /^The view "shadowed" cannot be read\. /);
});

test('a view that a subquery in an expression reads sees only the catalog, and its own subqueries keep the meaning of their names', () => {
    const database = new Database();
    database.register('t', [{ a: 1, x: 5 }, { a: 2, x: 6 }]);
    database.register('u', [{ b: 1, x: 9 }]);
    database.querySync('CREATE VIEW chosen AS SELECT a FROM t WHERE x < (SELECT MAX(x) FROM u)');
    // Neither the query in WITH nor the columns of the outer statement reach into the view.
    assert.deepEqual(rowsOf(database, 'WITH u AS (SELECT 0 AS x) SELECT x, a IN (SELECT a FROM chosen) AS found FROM t ORDER BY a'), [[5, true], [6, true]]);
    assert.deepEqual(database.querySync('SELECT 1 AS one FROM t WHERE EXISTS (SELECT 1 FROM chosen)').rowCount, 2);
    // The column x of u is gone. The name must not start to mean the column of t around the subquery.
    database.replace('u', [{ b: 1 }]);
    failure(database, 'SELECT a FROM chosen', UNKNOWN_COLUMN, /^The view "chosen" cannot be read\. The table "u" no longer has the column "x"\.$/);
    failure(database, 'SELECT (SELECT MAX(a) FROM chosen) AS v', UNKNOWN_COLUMN, /The table "u" no longer has the column "x"/);
});

test('an object is not replaced when a view that works would stop working', () => {
    const database = createDatabase();
    database.querySync('CREATE TABLE t AS SELECT id AS a, score AS b FROM visits');
    database.querySync('CREATE VIEW v AS SELECT a, b * 2 AS twice FROM t');
    database.querySync('CREATE VIEW w AS SELECT twice FROM v');
    failure(database, 'CREATE OR REPLACE TABLE t AS SELECT 1 AS a', VIEW_DEPENDENCY, /The table "t" cannot be replaced .* The view "v" cannot be read\. The table "t" no longer has the column "b"/, /change the view first/);
    failure(database, "CREATE OR REPLACE TABLE t AS SELECT 1 AS a, 'x' AS b", VIEW_DEPENDENCY, /./);
    failure(database, 'CREATE OR REPLACE VIEW v AS SELECT a FROM t', VIEW_DEPENDENCY, /The view "w" cannot be read\. The view "v" no longer has the column "twice"/);
    assert.deepEqual(rowsOf(database, 'SELECT * FROM w'), [[10], [14], [null]]);
    database.querySync('CREATE OR REPLACE TABLE t AS SELECT 1 AS a, 2 AS b, 3 AS more');
    assert.deepEqual(rowsOf(database, 'SELECT * FROM w'), [[4]]);
    // A view that is broken already does not stop the replacement that repairs it.
    database.unregister('t');
    failure(database, 'DROP VIEW v', VIEW_DEPENDENCY, /"w"/, /Drop the view first/);
    database.querySync('CREATE TABLE t AS SELECT 1 AS a');
    failure(database, 'SELECT * FROM w', UNKNOWN_COLUMN, /"b"/);
    database.querySync('CREATE OR REPLACE TABLE t AS SELECT 5 AS b');
    failure(database, 'SELECT * FROM v', UNKNOWN_COLUMN, /"a"/);
    database.querySync('CREATE OR REPLACE TABLE t AS SELECT 5 AS b, 6 AS a');
    assert.deepEqual(rowsOf(database, 'SELECT * FROM w'), [[10]]);
    for (let index = 0; index < 5; index += 1) {
        database.querySync(`CREATE VIEW x${index} AS SELECT a FROM t`);
    }
    failure(database, 'DROP TABLE t', VIEW_DEPENDENCY, /these views read it: "v", "x0", "x1" and 3 more\.$/, /Drop the views first/);
});

test('no view reads itself, and views that read each other end at a limit', async () => {
    const database = createDatabase();
    failure(database, 'CREATE VIEW v AS SELECT id FROM v', UNKNOWN_RELATION, /no table named "v"/);
    failure(database, 'CREATE OR REPLACE VIEW v AS SELECT id FROM v', UNKNOWN_RELATION, /no table named "v"/);
    database.querySync('CREATE VIEW v AS SELECT id FROM visits');
    database.querySync('CREATE VIEW w AS SELECT id FROM v');
    database.querySync('CREATE VIEW x AS SELECT id FROM w');
    failure(database, 'CREATE OR REPLACE VIEW v AS SELECT id FROM V', VIEW_DEPENDENCY, /^The view "v" cannot read itself\.$/, /CREATE TABLE AS/);
    failure(database, 'CREATE OR REPLACE VIEW v AS WITH q AS (SELECT id FROM x) SELECT 1 AS id', VIEW_DEPENDENCY, /The view "v" cannot read itself, and it would do so through the view "x"/);
    // A name of WITH hides the view, so this query does not read it.
    database.querySync('CREATE OR REPLACE VIEW v AS WITH v AS (SELECT 1 AS id) SELECT id FROM v');
    assert.deepEqual(rowsOf(database, 'SELECT * FROM x'), [[1]]);

    // The binder does not rely on the catalog. Two views that read each other end with an error there too.
    const catalog = createCatalog();
    for (const [name, other] of [['p', 'q'], ['q', 'p']]) {
        catalog.put({ schema: 'main', name, kind: 'view', columns: [], revision: 1, hidden: false, definition: `SELECT a FROM ${other}`, reads: [{ schema: 'main', name: other, columns: ['a'] }] });
    }
    const environment = /** @type {any} */ ({ catalog, functions: createFunctionRegistry(BUILT_IN_FUNCTIONS), timeZone: null, weekStart: 0, now: () => 0, profile: NATIVE_PROFILE, profiles: PROFILES });
    assert.throws(() => bindSelect(/** @type {any} */ (parseStatement('SELECT a FROM p').statement), environment), errorWith(VIEW_DEPENDENCY, /The view "p" reads itself/));

    const chain = (/** @type {number} */ length, /** @type {(inner: string) => string} */ query) => {
        const session = createDatabase();
        for (let index = 1; index <= length; index += 1) {
            session.querySync(`CREATE VIEW c${index} AS ${query(index === 1 ? 'visits' : `c${index - 1}`)}`);
        }
        return session;
    };
    const longest = chain(MAX_VIEW_DEPTH, (inner) => `SELECT id FROM ${inner}`);
    assert.deepEqual((await longest.query(`SELECT COUNT(*) AS n FROM c${MAX_VIEW_DEPTH}`)).toRows(), [{ n: 3 }]);
    failure(longest, `CREATE VIEW more AS SELECT id FROM c${MAX_VIEW_DEPTH}`, RESOURCE_LIMIT, new RegExp(`chain of at most ${MAX_VIEW_DEPTH}`), /CREATE TABLE AS/);
    // A new query for the first view would make the chain too long for the last one.
    failure(longest, 'CREATE OR REPLACE VIEW c1 AS SELECT id FROM (SELECT id FROM visits) AS a CROSS JOIN d', UNKNOWN_RELATION, /"d"/);
    longest.querySync('CREATE VIEW d AS SELECT id FROM visits');
    failure(longest, 'CREATE OR REPLACE VIEW c1 AS SELECT id FROM d', VIEW_DEPENDENCY, /chain of at most/);
    // The parts of the texts nest too deep together long before the call stack of the platform is full.
    const nested = (/** @type {string} */ inner) => `WITH q AS (${'SELECT id FROM ('.repeat(180)}SELECT id FROM ${inner}${')'.repeat(180)}) SELECT id FROM ${inner}`;
    const deepest = chain(Math.floor(MAX_VIEW_NESTING / 190), nested);
    assert.equal(rowsOf(deepest, `${nested(`c${Math.floor(MAX_VIEW_NESTING / 190)}`)}`).length, 3);
    failure(deepest, `CREATE VIEW more AS ${nested(`c${Math.floor(MAX_VIEW_NESTING / 190)}`)}`, RESOURCE_LIMIT, new RegExp(`at most ${MAX_VIEW_NESTING} deep together`));
    // Each view reads the one before it twice, and a statement still binds every view once.
    const doubled = chain(MAX_VIEW_DEPTH, (inner) => `WITH a AS (SELECT id FROM ${inner}), b AS (SELECT id FROM ${inner}) SELECT 1 AS id`);
    assert.deepEqual(rowsOf(doubled, `SELECT * FROM c${MAX_VIEW_DEPTH}`), [[1]]);
});

/* ### Inspection, names, and parameters ### */

test('SHOW TABLES, DESCRIBE, describe, and explain know tables and views, and none of them changes anything', () => {
    const database = createDatabase();
    database.querySync('CREATE TABLE stored AS SELECT id AS a, score AS b FROM visits WHERE id < 3');
    database.querySync('CREATE VIEW v AS SELECT a AS x, b AS y FROM stored');
    assert.deepEqual(database.querySync('SHOW TABLES').toRows(), [
        { name: 'stored', kind: 'table', column_count: 2, estimated_rows: 2, revision: 1 },
        { name: 'v', kind: 'view', column_count: 2, estimated_rows: null, revision: 1 },
        { name: 'visits', kind: 'table', column_count: 3, estimated_rows: 3, revision: 1 }
    ]);
    assert.deepEqual(database.querySync('DESCRIBE v').toRows(), [{ position: 1, name: 'x', type: 'INTEGER', nullable: false }, { position: 2, name: 'y', type: 'INTEGER', nullable: true }]);
    const { relations, baseSources } = database.describe('SELECT 1 AS one FROM v JOIN visits ON x = id');
    assert.deepEqual([relations, baseSources], [['stored', 'v', 'visits'], ['stored', 'visits']]);
    const create = 'CREATE TABLE more AS SELECT x FROM v WHERE x > 1';
    assert.deepEqual(database.describe(create), { columns: [], relations: ['stored', 'v'], baseSources: ['stored'] });
    assert.deepEqual(database.describe('DROP VIEW v'), { columns: [], relations: [], baseSources: [] });
    assert.equal(database.explain(create).text, ['Create table: "more"', '  Project: 1 column', '    Filter: WHERE', '      Subquery: view "v"', '        Project: 2 columns', '          Scan: "stored", columns "a", "b"'].join('\n'));
    assert.equal(database.explain('CREATE OR REPLACE VIEW v AS SELECT 1 AS x, 2 AS y').text.split('\n')[0], 'Create view: "v"');
    assert.equal(database.explain('DROP VIEW v').text, 'Drop view: "v"');
    assert.throws(() => database.explain('DROP TABLE v'), errorWith(WRONG_RELATION_KIND, /DROP TABLE drops only a table, and "v" is a view/, /DROP VIEW/));
    assert.deepEqual(objectsOf(database), ['table stored 1', 'view v 1', 'table visits 1']);
    for (const sql of ['EXPLAIN CREATE TABLE a AS SELECT 1 AS one', 'DESCRIBE CREATE TABLE a AS SELECT 1 AS one', 'SELECT * FROM (DROP VIEW v)', 'SELECT 1 AS one; DROP VIEW v']) {
        assert.throws(() => database.querySync(sql), (error) => error instanceof TallykeetError && error.category === 'parse error', sql);
    }
});

test('the lineage of a column goes through a view to the table, and a stored table is a source of its own', () => {
    const database = new Database();
    database.register('t', [{ a: 1, b: 2 }]);
    database.querySync('CREATE VIEW v AS SELECT a AS p, b AS q FROM t WHERE b > 0');
    const edgesOf = (/** @type {string} */ sql) => database.describe(sql).columns.map((column) => column.lineage.map((edge) => `${edge.sourceRelation}.${edge.sourceColumn} ${edge.role} ${edge.kind} ${edge.hop} ${edge.via.join('>')}`).sort());
    // The case L01 of the acceptance examples in section 26 of the specification.
    assert.deepEqual(edgesOf('SELECT o.p * 2 AS d, q FROM v AS o WHERE p > 0'), [
        ['t.a filter expression 2 v', 't.a value expression 2 v', 't.b filter expression 2 v'],
        ['t.a filter expression 2 v', 't.b filter expression 2 v', 't.b value copy 2 v']
    ]);
    database.querySync('CREATE VIEW w AS SELECT p FROM v');
    assert.deepEqual(edgesOf('SELECT p FROM w'), [['t.a value copy 3 w>v', 't.b filter expression 3 w>v']]);
    database.querySync('CREATE TABLE kept AS SELECT p FROM w');
    assert.deepEqual(edgesOf('SELECT p FROM kept'), [['kept.p value copy 1 ']]);
});

test('names in quotes, names in another letter case, and names of an object prototype are names like any other', () => {
    const database = createDatabase();
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'a b', 'SELECT', 'x"y', "it's", 'caf\u00e9', 'table', 'main.t']) {
        const quoted = `"${name.replaceAll('"', '""')}"`;
        failure(database, `DROP TABLE ${quoted}`, UNKNOWN_RELATION, /There is no table named/);
        database.querySync(`CREATE TABLE ${quoted} AS SELECT 1 AS ${quoted}`);
        database.querySync(`CREATE VIEW "v ${quoted.slice(1)} AS SELECT * FROM ${quoted.toUpperCase()}`);
        const result = database.querySync(`SELECT * FROM "V ${quoted.slice(1)}`);
        assert.deepEqual([result.columns[0].name, Object.keys(result.toRows()[0]), rowsOf(database, `SELECT * FROM ${quoted}`)], [name, [name], [[1]]]);
        failure(database, `CREATE TABLE ${quoted.toLowerCase()} AS SELECT 1 AS one`, RELATION_EXISTS, /already exists/);
        database.querySync(`DROP VIEW "v ${quoted.slice(1)}`);
        assert.equal(database.querySync(`DROP TABLE ${quoted}`).change?.name, name);
    }
    assert.deepEqual(objectsOf(database), ['table visits 1']);
    // The words of these statements stay usable as names.
    database.querySync('CREATE TABLE if AS SELECT 1 AS view, 2 AS replace, 3 AS create');
    assert.deepEqual(rowsOf(database, 'SELECT view, replace, create FROM if'), [[1, 2, 3]]);
    database.querySync('DROP TABLE if RESTRICT');
    failure(database, 'CREATE TABLE "  " AS SELECT 1 AS one', PARSE_ERROR, /at least one character/);
    failure(database, 'CREATE TABLE other.t AS SELECT 1 AS one', ERROR_CODES.NOT_IMPLEMENTED, /schema other than "main"/);
    failure(database, 'DROP TABLE other.visits', UNKNOWN_RELATION, /no table named "visits"/);
    failure(database, 'DROP TABLE a.b.c', ERROR_CODES.NOT_IMPLEMENTED, /more than a schema name/);
    database.querySync('CREATE TABLE Main.t AS SELECT 1 AS one');
    failure(database, 'DROP TABLE tt', UNKNOWN_RELATION, /"tt"/, /Did you mean "t"/);
    failure(database, 'DROP VIEW nothing', UNKNOWN_RELATION, /no view named "nothing"/, /DROP VIEW IF EXISTS/);
    for (const sql of ['CREATE', 'CREATE OR TABLE t AS SELECT 1 AS a', 'CREATE TABLE', 'CREATE TABLE t', 'CREATE TABLE select AS SELECT 1 AS a', 'CREATE TABLE t AS', 'CREATE TABLE t AS DROP TABLE t', 'CREATE THING t', 'DROP', 'DROP t', 'DROP TABLE',
        'DROP TABLE IF EXISTS', 'DROP TABLE t t', 'CREATE TABLE ? AS SELECT 1 AS a']) {
        failure(database, sql, PARSE_ERROR, /./);
    }
});

test('a stored table can be filled with parameters, and a view cannot have any', () => {
    const database = createDatabase();
    database.querySync('CREATE TABLE a AS SELECT id, ? AS note FROM visits WHERE score > ?', ['private note', 5]);
    assert.deepEqual(rowsOf(database, 'SELECT * FROM a'), [[2, 'private note']]);
    assert.throws(() => database.querySync('CREATE TABLE b AS SELECT ? AS one'), errorWith(INVALID_ARGUMENT, /1 parameter/));
    assert.throws(() => database.querySync('CREATE VIEW b AS SELECT id\nFROM visits WHERE site = :site', { site: 'private' }), (error) => {
        errorWith(PARSE_ERROR, /A view cannot have a parameter/, /statement that reads the view/)(error);
        assert.deepEqual(/** @type {TallykeetError} */ (error).position, { offset: 52, line: 2, column: 26 });
        return true;
    });
    // The statement that reads a view has parameters of its own.
    database.querySync('CREATE VIEW b AS SELECT id, score FROM visits');
    assert.deepEqual(database.querySync('SELECT id FROM b WHERE score > ?', [5]).toRows(), [{ id: 2 }]);
});

test('a view reads the clock in each statement, and a stored table keeps the time of its creation', () => {
    let now = Date.UTC(2026, 11, 28, 12);
    const database = new Database({ clock: { now: () => now }, allowExperimental: false });
    database.querySync('CREATE VIEW today AS SELECT TODAY() AS day -- the local day\n');
    database.querySync('CREATE TABLE that_day AS SELECT day FROM today');
    now += 86400000;
    assert.deepEqual(rowsOf(database, 'SELECT v.day AS a, t.day AS b FROM today AS v CROSS JOIN that_day AS t'), [['2026-12-29', '2026-12-28']]);
    failure(database, 'CREATE VIEW p AS SELECT INV_LOGIT(0) AS p', UNSUPPORTED_FEATURE, /experimental/);
});
