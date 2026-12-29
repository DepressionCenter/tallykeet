// This file is part of Tallykeet
// tests/engine/result-pages.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests for a result that stays in the engine and is read one page at a time.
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
import { createAsyncSource } from '../harness/lib/mock-sources.mjs';

const ROWS = 5000;

/** @param {import('../../src/database.js').DatabaseOptions} [options] @returns {Database} A database with one row for each id. The column label is NULL in every third row. */
function createDatabase(options) {
    const database = new Database(options);
    database.register('t', Array.from({ length: ROWS }, (_, index) => ({ id: index, label: index % 3 === 0 ? null : `row ${index}`, ok: index % 2 === 0 })));
    return database;
}

/**
 * @param {Promise<unknown>} work
 * @param {{code: string}} definition
 * @param {RegExp} pattern
 */
const refused = (work, definition, pattern) => assert.rejects(work, (error) => {
    assert.ok(error instanceof TallykeetError, String(error));
    assert.equal(error.code, definition.code, error.message);
    assert.match(error.message, pattern);
    return true;
});

test('the pages of a result put together are the rows of the statement', async () => {
    const database = createDatabase();
    const sql = "SELECT id, label, ok, NULL AS nothing, DATE '2026-12-31' + id AS day, id + 0.50 AS price, CASE WHEN ok THEN INTERVAL '1' MONTH END AS span FROM t ORDER BY id DESC";
    const whole = await database.query(sql);
    const handle = await database.openResult(sql);
    assert.equal(handle.rowCount, ROWS);
    assert.deepEqual(handle.columns, whole.columns);
    assert.deepEqual(handle.diagnostics, whole.diagnostics);
    /** @type {Array<unknown>} */
    const rows = [];
    for (let offset = 0; offset < handle.rowCount; offset += 700) {
        rows.push(...await handle.page(offset, 700));
    }
    assert.deepEqual(rows, whole.toRows());
    // A page belongs to the host, so a change of it does not reach the result.
    const [first] = await handle.page(0, 1);
    first.id = 'changed';
    assert.deepEqual(await handle.page(0, 1), whole.toRows().slice(0, 1));
    assert.equal(await handle.export('jsonl'), await whole.export('jsonl'));
    await handle.close();
});

test('a page at the end is short, a page behind the end is empty, and a wrong page is refused', async () => {
    const database = createDatabase();
    const handle = await database.openResult('SELECT id FROM t WHERE id < ? ORDER BY id', [25]);
    assert.deepEqual((await handle.page(20, 20)).map((row) => row.id), [20, 21, 22, 23, 24]);
    for (const [offset, count] of [[25, 20], [1000, 1], [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER], [3, 0]]) {
        assert.deepEqual(await handle.page(offset, count), []);
    }
    for (const wrong of [-1, 1.5, NaN, Infinity, '1', null, undefined]) {
        await refused(handle.page(/** @type {any} */ (wrong), 1), ERROR_CODES.INVALID_ARGUMENT, /The first row of a page/);
        await refused(handle.page(0, /** @type {any} */ (wrong)), ERROR_CODES.INVALID_ARGUMENT, /The number of rows of a page/);
    }
    const empty = await database.openResult('SELECT id FROM t WHERE id < 0');
    assert.deepEqual([empty.rowCount, empty.columns.length, await empty.page(0, 5)], [0, 1, []]);
    const hostile = await database.openResult('SELECT 1 AS "__proto__", 2 AS "constructor"');
    assert.deepEqual(Object.entries((await hostile.page(0, 1))[0]), [['__proto__', 1], ['constructor', 2]]);
});

test('a result keeps its rows when the data changes, and it gives them up when it or the Database is closed', async () => {
    const database = createDatabase();
    const first = await database.openResult('SELECT id FROM t ORDER BY id');
    const second = await database.openResult('SELECT id FROM t ORDER BY id DESC');
    database.replace('t', [{ id: -1 }]);
    assert.deepEqual(await first.page(0, 2), [{ id: 0 }, { id: 1 }]);
    await first.close();
    await first.close();
    await refused(first.page(0, 1), ERROR_CODES.INVALID_ARGUMENT, /This result is closed/);
    await refused(first.export('jsonl'), ERROR_CODES.INVALID_ARGUMENT, /This result is closed/);
    assert.deepEqual(await second.page(0, 1), [{ id: ROWS - 1 }]);
    database.close();
    await refused(second.page(0, 1), ERROR_CODES.INVALID_ARGUMENT, /This result is closed/);
    await refused(database.openResult('SELECT 1 AS a'), ERROR_CODES.INVALID_ARGUMENT, /This Database is closed/);
});

test('openResult has the limits and the errors of query, and it takes only a statement that returns rows', async () => {
    const database = createDatabase();
    await refused(database.openResult('SELECT id FROM t', undefined, { maxRows: 10 }), ERROR_CODES.RESOURCE_LIMIT, /more rows than the limit of 10/);
    await refused(database.openResult('SELECT id FROM t', undefined, { signal: AbortSignal.abort() }), ERROR_CODES.CANCELLED, /cancelled/);
    await refused(database.openResult('SELECT nothing FROM t'), ERROR_CODES.UNKNOWN_COLUMN, /nothing/);
    await refused(createDatabase({ limits: { memoryBytes: 20000 } }).openResult('SELECT id FROM t'), ERROR_CODES.RESOURCE_LIMIT, /memory/);
    await refused(database.openResult('CREATE TABLE copy AS SELECT id FROM t'), ERROR_CODES.INVALID_ARGUMENT, /needs a statement that returns rows/);
    assert.equal(database.querySync('SHOW TABLES').rowCount, 1);
    // A Database that is closed while the statement runs keeps no result.
    const { source } = createAsyncSource([{ id: 1 }], { delayMs: 5 });
    await database.registerSource('late', source);
    const running = database.openResult('SELECT id FROM late');
    database.close();
    await refused(running, ERROR_CODES.INVALID_ARGUMENT, /This Database is closed/);
});
