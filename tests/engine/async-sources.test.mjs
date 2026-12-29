// This file is part of Tallykeet
// tests/engine/async-sources.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests tables whose rows come from an asynchronous source of the host or of a connector.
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

// All data here is synthetic. The word "participant-7" stands for a value of a source that must
// never appear in an error message.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openRemoteRelation } from '../../src/addins/connector.js';
import { createBoundary } from '../../src/addins/foreign-code.js';
import { startReading } from '../../src/addins/import.js';
import { createAddinStore } from '../../src/addins/registry.js';
import { NOT_READY } from '../../src/core/operators.js';
import { createExecutionContext } from '../../src/exec/driver.js';
import { asyncScanOperator } from '../../src/exec/operators/async-scan.js';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { createCheckedSource, createLease } from '../../src/sources/checked-source.js';
import { createAsyncSource, createMockConnector } from '../harness/lib/mock-sources.mjs';
import { createEdgeRows, createSideRows, createStatementGenerator } from '../harness/lib/statement-generator.mjs';

const SECRET = 'participant-7';
const INTEGER = { name: 'INTEGER' };

/**
 * Runs something that must fail with an error of the engine that shows no value of a source.
 * @param {() => unknown} work May return a promise.
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} [pattern] What the message must say.
 * @returns {Promise<TallykeetError>}
 */
async function failure(work, definition, pattern) {
    try {
        await work();
    } catch (error) {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, definition.code, error.message);
        if (pattern !== undefined) {
            assert.match(error.message, pattern);
        }
        assert.doesNotMatch(`${error.message} ${error.suggestion ?? ''}`, new RegExp(SECRET));
        return error;
    }
    throw new assert.AssertionError({ message: 'The call did not fail.' });
}

/** @returns {Promise<void>} Lets everything run that does not wait for time to pass. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** @param {ReadonlyArray<number>} values @returns {any} An INTEGER column without NULL. */
const integers = (values) => ({ type: INTEGER, length: values.length, values: Int32Array.from(values), validity: null });

/** @param {any} batches @returns {any} A source with one INTEGER column "n" that gives the batches as they are. */
const sourceOf = (batches) => ({ describe: async () => ({ schema: [{ name: 'n', type: INTEGER, nullable: false }] }), scan: async () => ({ batches }) });

/* ### Answers ### */

test('the statements over several relations give the results of the reference when every table is asynchronous', async () => {
    const fixture = JSON.parse(readFileSync(new URL('../fixtures/several-relations.json', import.meta.url), 'utf8'));
    const database = new Database();
    const local = new Database();
    for (const [name, table] of Object.entries(/** @type {Record<string, {columns: Array<string>, rows: Array<Array<unknown>>}>} */ (fixture.tables))) {
        const rows = table.rows.map((row) => Object.fromEntries(table.columns.map((column, index) => [column, row[index]])));
        await database.registerSource(name, createAsyncSource(rows).source);
        local.register(name, rows);
    }
    let compared = 0;
    for (const { sql, columns, expected } of fixture.cases) {
        if (expected !== undefined) {
            const rows = (await database.query(sql)).toRows().map((row) => columns.map((/** @type {string} */ column) => row[column]));
            const sameRows = local.querySync(sql).toRows().map((row) => columns.map((/** @type {string} */ column) => row[column]));
            assert.deepEqual(rows, sameRows, sql);
            assert.equal(rows.length, expected.length, sql);
            rows.forEach((row, index) => row.forEach((/** @type {any} */ value, /** @type {number} */ position) => {
                const wanted = expected[index][position];
                assert.ok(typeof wanted === 'number' ? Math.abs(value - wanted) < 1e-9 : value === wanted, sql);
            }));
            compared += 1;
        }
    }
    assert.ok(compared >= 10, String(compared));
});

test('generated statements give the same result over asynchronous sources as over registered arrays', async () => {
    // More rows than one batch, with NULL, NaN, the infinities, negative zero, empty text, and instants.
    const rows = createEdgeRows(11, 2500);
    const side = createSideRows(12, 40);
    const local = new Database({ timeZone: 'America/Detroit' });
    local.register('m', rows);
    local.register('s', side);
    const remote = new Database({ timeZone: 'America/Detroit' });
    await remote.registerSource('m', createAsyncSource(rows).source);
    await remote.registerSource('s', createAsyncSource(side).source);
    for (const [seed, options] of /** @type {Array<[number, Parameters<typeof createStatementGenerator>[1]]>} */ ([[21, { joins: true }], [22, {}], [23, { joins: true, queries: true, windows: true }]])) {
        const nextStatement = createStatementGenerator(seed, options);
        for (let count = 0; count < 60; count += 1) {
            const sql = nextStatement();
            /** @type {any} */
            let expected;
            try {
                expected = local.querySync(sql);
            } catch (error) {
                await failure(() => remote.query(sql), /** @type {{code: string}} */ (error));
                continue;
            }
            const actual = await remote.query(sql);
            assert.deepEqual(actual.toRows(), expected.toRows(), sql);
            assert.deepEqual(actual.diagnostics, expected.diagnostics, sql);
        }
    }
});

test('a scan asks for the columns that the statement needs and for nothing else', async () => {
    const { source, log } = createAsyncSource([{ id: 1, site: 'north', ['__proto__x']: 5 }, { id: 2, site: null }]);
    const database = new Database();
    const registered = await database.registerSource('Visits', source);
    assert.deepEqual(registered, { schema: [{ name: 'id', type: INTEGER, nullable: false }, { name: 'site', type: { name: 'TEXT' }, nullable: true }, { name: '__proto__x', type: INTEGER, nullable: true }], revision: 1 });
    assert.equal(log.described, 1);
    assert.equal(log.scans.length, 0);
    assert.deepEqual((await database.query('SELECT COUNT(*) AS n FROM visits')).toRows(), [{ n: 2 }]);
    assert.deepEqual((await database.query('SELECT id FROM visits WHERE site IS NULL')).toRows(), [{ id: 2 }]);
    assert.deepEqual(log.scans.map(({ columns, keys }) => [columns, keys]), [[[], ['columns', 'reserve', 'signal']], [['id', 'site'], ['columns', 'reserve', 'signal']]]);
    // Looking at a table asks the source for nothing.
    assert.deepEqual(database.querySync('SHOW TABLES').toRows(), [{ name: 'Visits', kind: 'table', column_count: 3, estimated_rows: 2, revision: 1 }]);
    assert.equal(database.querySync('DESCRIBE visits').rowCount, 3);
    assert.deepEqual(database.describe('SELECT id FROM visits').relations, ['Visits']);
    assert.match(database.explain('SELECT id FROM visits').text, /Scan: "Visits", column "id", asynchronous/);
    assert.equal(database.querySync('EXPLAIN SELECT id FROM visits').rowCount, 2);
    assert.equal(log.described, 1);
    assert.equal(log.scans.length, 2);
    assert.ok(log.scans.every(({ signal }) => !signal.aborted), 'A scan that gave all of its rows was told to stop.');
});

test('a table without rows and a table without columns can be read', async () => {
    const database = new Database();
    await database.registerSource('empty', { ...sourceOf([]), scan: async () => ({ batches: [] }) });
    assert.deepEqual((await database.query('SELECT n FROM empty')).toRows(), []);
    assert.deepEqual((await database.query('SELECT COUNT(*) AS rows, SUM(n) AS total FROM empty')).toRows(), [{ rows: 0, total: null }]);
    await database.registerSource('bare', /** @type {any} */ ({ describe: () => ({ schema: [] }), scan: () => ({ batches: [{ length: 0, columns: [] }, { length: 3, columns: [] }] }) }));
    assert.deepEqual((await database.query('SELECT COUNT(*) AS n FROM bare')).toRows(), [{ n: 3 }]);
});

test('hostile column names of a source are ordinary columns', async () => {
    const database = new Database();
    const rows = [JSON.parse('{"__proto__": 1, "constructor": "c", "a \\"b": 2}')];
    await database.registerSource('t', createAsyncSource(rows).source);
    const [row] = (await database.query('SELECT "__proto__", "constructor", "a ""b" FROM t')).toRows();
    assert.deepEqual(Object.entries(row), [['__proto__', 1], ['constructor', 'c'], ['a "b', 2]]);
});

/* ### Use of one source more than once, and of two sources ### */

test('one source can be read twice in a statement and by two statements at once', async () => {
    const rows = Array.from({ length: 5000 }, (_, id) => ({ id, next: id + 1 }));
    const { source, log } = createAsyncSource(rows);
    const database = new Database();
    await database.registerSource('t', source);
    const twice = 'SELECT COUNT(*) AS n, SUM(b.id) AS total FROM t AS a JOIN t AS b ON b.id = a.next';
    assert.deepEqual((await database.query(twice)).toRows(), [{ n: 4999, total: 12497500 }]);
    assert.equal(log.scans.length, 2);
    const shared = 'WITH w AS (SELECT id FROM t WHERE id < 10) SELECT COUNT(*) AS n FROM w AS a CROSS JOIN w AS b';
    const results = await Promise.all([database.query(twice), database.query(shared), database.query('SELECT MAX(id) AS m FROM t')]);
    assert.deepEqual(results.map((result) => result.toRows()[0]), [{ n: 4999, total: 12497500 }, { n: 100 }, { m: 4999 }]);
    assert.equal(log.ended, log.scans.length);
    assert.equal(log.closed, 0);
});

test('two asynchronous sources and an array can be joined, and each source ends', async () => {
    const people = createAsyncSource(Array.from({ length: 3000 }, (_, id) => ({ id, site: id % 3 })), { delayMs: 1 });
    const sites = createAsyncSource([{ site: 0, name: 'north' }, { site: 1, name: 'south' }], { delayMs: 3 });
    const database = new Database();
    await database.registerSource('people', people.source);
    await database.registerSource('sites', sites.source);
    database.register('wanted', [{ name: 'south' }]);
    const sql = 'SELECT s.name AS name, COUNT(*) AS n FROM people p LEFT JOIN sites s ON s.site = p.site LEFT JOIN wanted w ON w.name = s.name GROUP BY s.name ORDER BY name';
    assert.deepEqual((await database.query(sql)).toRows(), [{ name: 'north', n: 1000 }, { name: 'south', n: 1000 }, { name: null, n: 1000 }]);
    assert.deepEqual([people.log.ended, sites.log.ended], [1, 1]);
});

/* ### querySync ### */

test('subqueries, windows, views, and stored tables wait for an asynchronous source', async () => {
    const database = new Database();
    database.register('t', [{ id: 1 }, { id: 9 }]);
    const { source, log } = createAsyncSource([{ id: 1, n: 5 }, { id: 2, n: 7 }], { delayMs: 2 });
    await database.registerSource('late', source);
    const rowsOf = async (/** @type {string} */ sql) => (await database.query(sql)).toRows().map((row) => Object.values(row));
    assert.deepEqual(await rowsOf('SELECT id, id IN (SELECT id FROM late) AS found, (SELECT MAX(n) FROM late) AS most FROM t ORDER BY id'), [[1, true, 7], [9, false, 7]]);
    assert.deepEqual(await rowsOf('SELECT id, SUM(n) OVER (ORDER BY id) AS total FROM late UNION ALL SELECT id, NULL FROM t'), [[1, 5], [2, 12], [1, null], [9, null]]);
    const scans = log.scans.length;
    // Creating a view reads nothing, so it needs no wait.
    database.querySync('CREATE VIEW v AS SELECT id FROM late WHERE n > 5');
    assert.equal(log.scans.length, scans);
    await failure(async () => database.querySync('SELECT id FROM v'), ERROR_CODES.INVALID_ARGUMENT, /querySync cannot read the table "late"/);
    await failure(async () => database.querySync('CREATE TABLE copy AS SELECT id FROM v'), ERROR_CODES.INVALID_ARGUMENT, /querySync cannot read the table "late"/);
    await failure(async () => database.querySync('SELECT id FROM t WHERE id IN (SELECT id FROM v)'), ERROR_CODES.INVALID_ARGUMENT, /querySync cannot read the table "late"/);
    const stored = await database.query('CREATE TABLE copy AS SELECT id FROM v');
    assert.equal(stored.change?.rowCount, 1);
    assert.equal(await stored.export('jsonl'), '');
    assert.deepEqual(database.querySync('SELECT id FROM copy').toRows(), [{ id: 2 }]);
});

test('querySync refuses an asynchronous source before it reads anything', async () => {
    const { source, log } = createAsyncSource([{ id: 1 }]);
    const database = new Database();
    await database.registerSource('later', source);
    let read = 0;
    database.register('now', [{ get id() { read += 1; return 1; } }]);
    const before = read;
    for (const sql of ['SELECT id FROM later', 'SELECT n.id FROM now n JOIN later l ON l.id = n.id', 'SELECT id FROM (SELECT id FROM later) q', 'WITH w AS (SELECT id FROM later) SELECT 1 AS one FROM w', 'SELECT id FROM later LIMIT 0']) {
        const error = await failure(() => database.querySync(sql), ERROR_CODES.INVALID_ARGUMENT, /querySync cannot read the table "later", because its source answers asynchronously/);
        assert.match(String(error.suggestion), /Run the statement with query/);
    }
    assert.equal(read, before);
    assert.equal(log.scans.length, 0);
    assert.deepEqual(database.querySync('SELECT id FROM now').toRows(), [{ id: 1 }]);
});

/* ### Memory ### */

test('a scan holds one batch at a time, and what it holds counts toward the memory limit', async () => {
    const rowsPerBatch = 10000;
    let given = 0;
    let open = 0;
    let most = 0;
    const batches = {
        async *[Symbol.asyncIterator]() {
            for (; given < 200; given += 1) {
                open += 1;
                most = Math.max(most, open);
                yield { length: rowsPerBatch, columns: [integers(Array.from({ length: rowsPerBatch }, (_, index) => index))] };
                open -= 1;
            }
        }
    };
    // All batches together take 8 million bytes, and one takes 40000.
    const database = new Database({ limits: { memoryBytes: 200000 } });
    await database.registerSource('t', sourceOf(batches));
    assert.deepEqual((await database.query('SELECT COUNT(*) AS n, MAX(n) AS m FROM t')).toRows(), [{ n: 2000000, m: 9999 }]);
    assert.equal(most, 1);
    // A statement that keeps the rows passes the limit, and it stops asking for more.
    given = 0;
    await failure(() => database.query('SELECT n FROM t ORDER BY n'), ERROR_CODES.RESOURCE_LIMIT, /The statement needs more memory than its limit of 200000 bytes/);
    assert.ok(given < 10, String(given));
    // One batch that does not fit is refused before it is copied.
    const small = new Database({ limits: { memoryBytes: 20000 } });
    await small.registerSource('t', sourceOf([{ length: rowsPerBatch, columns: [integers(new Array(rowsPerBatch).fill(1))] }]));
    await failure(() => small.query('SELECT COUNT(n) AS c FROM t'), ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 20000 bytes/);
});

test('storage that a source counts stays counted until the scan ends, and a wrong count is refused', async () => {
    const database = new Database({ limits: { memoryBytes: 100000 } });
    let bytes = 60000;
    /** @type {any} */
    let kept;
    await database.registerSource('t', /** @type {any} */ ({ ...sourceOf([]), scan: async (/** @type {any} */ request) => { kept = request; request.reserve(bytes); return { batches: [{ length: 1, columns: [integers([1])] }] }; } }));
    assert.equal((await database.query('SELECT n FROM t')).rowCount, 1);
    // A source that still counts after the statement has ended does no harm.
    kept.reserve(1e9);
    // Two scans in one statement count together. The right input of the join is still held then.
    await failure(() => database.query('SELECT a.n AS a, b.n AS b FROM t a CROSS JOIN t b'), ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 100000 bytes/);
    assert.equal((await database.query('SELECT n FROM t')).rowCount, 1);
    for (const wrong of [-1, NaN, Infinity, '5']) {
        bytes = /** @type {any} */ (wrong);
        await failure(() => database.query('SELECT n FROM t'), ERROR_CODES.SOURCE_FAILED, /The source of the table "t" counted an amount of memory that is not a number of bytes/);
    }
});

/* ### Cancellation and time ### */

test('a statement that waits for a source can be cancelled and keeps to its time limit, also when the source never answers', async () => {
    const rows = Array.from({ length: 5000 }, (_, id) => ({ id }));
    // One session has time to reach the cancellation, and the other one reaches its time limit.
    const patient = new Database();
    const database = new Database({ limits: { timeMs: 150 } });
    const started = Date.now();
    /** @type {Array<[string, ReturnType<typeof createAsyncSource>]>} */
    const sources = [['first', createAsyncSource(rows, { never: 0 })], ['later', createAsyncSource(rows, { never: 2 })]];
    for (const [name, { source, log }] of sources) {
        await patient.registerSource(name, source);
        await database.registerSource(name, source);
        for (const sql of [`SELECT id FROM ${name}`, `SELECT COUNT(*) AS n FROM ${name} a JOIN ${name} b ON a.id = b.id`]) {
            log.scans.length = 0;
            log.ended = 0;
            const controller = new AbortController();
            setTimeout(() => controller.abort(), 5);
            await failure(() => patient.query(sql, undefined, { signal: controller.signal }), ERROR_CODES.CANCELLED, /The statement was cancelled/);
            assert.equal(log.scans.length, 1);
            assert.ok(log.scans[0].signal.aborted, 'The source was not told to stop.');
            assert.equal(log.ended, 1);
            await failure(() => database.query(sql), ERROR_CODES.RESOURCE_LIMIT, /longer than its time limit of 150 milliseconds/);
            assert.ok(log.scans[1].signal.aborted);
            assert.equal(log.ended, 2);
        }
    }
    // A scan function that never answers, a statement that is cancelled before it starts, and a signal that is never used.
    let asked = 0;
    await database.registerSource('silent', { ...sourceOf([]), scan: () => { asked += 1; return new Promise(() => undefined); } });
    await failure(() => database.query('SELECT n FROM silent'), ERROR_CODES.RESOURCE_LIMIT, /time limit/);
    await failure(() => database.query('SELECT n FROM silent', undefined, { signal: AbortSignal.abort() }), ERROR_CODES.CANCELLED);
    assert.equal(asked, 1);
    assert.ok(Date.now() - started < 10000);
});

test('the listeners and timers of a wait are removed when the wait ends', async () => {
    const { source } = createAsyncSource(Array.from({ length: 9000 }, (_, id) => ({ id })), { delayMs: 1 });
    const database = new Database();
    await database.registerSource('t', source);
    let listening = 0;
    let most = 0;
    const signal = { aborted: false, addEventListener() { listening += 1; most = Math.max(most, listening); }, removeEventListener() { listening -= 1; } };
    assert.equal((await database.query('SELECT id FROM t', undefined, { signal })).rowCount, 9000);
    assert.deepEqual([listening, most], [0, 1]);
});

test('a source that stops because the statement was cancelled does not replace the error for the cancellation', async () => {
    const database = new Database();
    const batches = { [Symbol.asyncIterator]: () => ({ next: () => new Promise((_, reject) => { controller.signal.addEventListener('abort', () => reject(new Error(SECRET))); }) }) };
    const controller = new AbortController();
    await database.registerSource('t', sourceOf(batches));
    setTimeout(() => controller.abort(), 2);
    await failure(() => database.query('SELECT n FROM t', undefined, { signal: controller.signal }), ERROR_CODES.CANCELLED);
});

test('a source whose batches are always ready lets other work run, so that a request to cancel arrives', async () => {
    const database = new Database({ limits: { timeMs: 5000 } });
    for (const length of [0, 100]) {
        const endless = { [Symbol.asyncIterator]: () => ({ next: async () => ({ done: false, value: { length, columns: [integers(new Array(length).fill(1))] } }) }) };
        await database.registerSource(`t${length}`, sourceOf(endless));
        const controller = new AbortController();
        setTimeout(() => controller.abort(), 0);
        await failure(() => database.query(`SELECT MAX(n) AS n FROM t${length}`, undefined, { signal: controller.signal }), ERROR_CODES.CANCELLED);
    }
});

/* ### Errors of a source ### */

test('a source that fails or returns something other than its schema says is an error that names the table', async () => {
    const schema = [{ name: 'n', type: INTEGER, nullable: false }];
    const describe = async () => ({ schema });
    const scanOf = (/** @type {any} */ batches) => ({ describe, scan: async () => ({ batches: typeof batches === 'function' ? batches() : batches }) });
    /** @type {Array<[any, RegExp]>} */
    const cases = [
        [{ describe, scan: () => { throw new Error(SECRET); } }, /failed while it started to read/],
        [{ describe, scan: async () => { throw new TallykeetError(ERROR_CODES.CANCELLED, SECRET); } }, /failed while it started to read/],
        [{ describe, scan: async () => null }, /returned no batches from its scan function/],
        [{ describe, scan: async () => ({ batches: SECRET }) }, /returned no batches from its scan function/],
        [{ describe, scan: async () => ({ get batches() { throw new Error(SECRET); } }) }, /failed while it read its input/],
        [scanOf({}), /failed while it read its input/],
        [scanOf(async function* give() { yield { length: 1, columns: [integers([1])] }; throw new TallykeetError(ERROR_CODES.SOURCE_FAILED, SECRET); }), /failed while it read its input/],
        [scanOf({ [Symbol.asyncIterator]: () => ({ next: async () => null }) }), /failed while it read its input/],
        [scanOf([null]), /does not have a row count and exactly the 1 columns of its schema/],
        [scanOf([{ length: 1, columns: [] }]), /exactly the 1 columns/],
        [scanOf([{ length: 2, columns: [integers([1])] }]), /returned a column "n" with another number of rows than its batch, which has 2/],
        [scanOf([{ length: 1, columns: [{ ...integers([1]), type: { name: 'TEXT' } }] }]), /that does not have the type INTEGER/],
        [scanOf([{ length: 1, columns: [{ ...integers([1]), validity: Uint8Array.of(0) }] }]), /with a NULL, although its schema says/],
        [scanOf([{ length: 1, columns: [integers([1])] }, { length: 1, columns: [{ get type() { throw new Error(SECRET); } }] }]), /failed while it read its input/]
    ];
    for (const [source, pattern] of cases) {
        const database = new Database();
        await database.registerSource('visits', source);
        const error = await failure(() => database.query('SELECT n FROM visits'), ERROR_CODES.SOURCE_FAILED, pattern);
        assert.match(error.message, /^The source of the table "visits" /);
        assert.equal(error.profile, 'native');
        await failure(() => database.query('SELECT COUNT(*) AS c FROM visits a JOIN visits b ON a.n = b.n'), ERROR_CODES.SOURCE_FAILED);
    }
});

test('a batch is copied, so a source that changes its arrays afterward changes no result', async () => {
    const shared = integers([1, 2, 3]);
    const batches = { async *[Symbol.asyncIterator]() { yield { length: 3, columns: [shared] }; shared.values.fill(99); } };
    const database = new Database();
    await database.registerSource('t', sourceOf(batches));
    assert.deepEqual((await database.query('SELECT n FROM t')).toRows(), [{ n: 1 }, { n: 2 }, { n: 3 }]);
});

/* ### The end of a scan and of a source ### */

test('a scan ends on every path, and the source stays open for the next statement', async () => {
    const rows = Array.from({ length: 10000 }, (_, id) => ({ id }));
    const { source, log } = createAsyncSource(rows);
    const database = new Database();
    await database.registerSource('t', source);
    // A statement that needs only the first rows does not read the rest, and it tells the source to stop.
    assert.equal((await database.query('SELECT id FROM t LIMIT 5')).rowCount, 5);
    assert.deepEqual([log.batches, log.ended, log.scans[0].signal.aborted], [1, 1, true]);
    // A statement that needs no row does not start the scan.
    assert.equal((await database.query('SELECT id FROM t LIMIT 0')).rowCount, 0);
    assert.equal(log.scans.length, 1);
    // An error of another part of the statement ends the scan too.
    await failure(() => database.query('SELECT id FROM t', undefined, { maxRows: 100 }), ERROR_CODES.RESOURCE_LIMIT, /more rows than the limit of 100/);
    assert.deepEqual([log.scans.length, log.ended, log.scans[1].signal.aborted], [2, 2, true]);
    assert.equal(log.closed, 0);
    // A source that fails while it ends changes nothing.
    const batches = { [Symbol.asyncIterator]: () => ({ next: async () => ({ done: false, value: { length: 1, columns: [integers([7])] } }), return() { throw new Error(SECRET); } }) };
    await database.registerSource('rude', sourceOf(batches));
    assert.deepEqual((await database.query('SELECT n FROM rude LIMIT 1')).toRows(), [{ n: 7 }]);
});

test('a scan that starts to answer after the statement has ended is told that nobody reads', async () => {
    let returned = 0;
    let asked = 0;
    /** @type {(scan: any) => void} */
    let answer = () => undefined;
    const database = new Database();
    const controller = new AbortController();
    await database.registerSource('t', /** @type {any} */ ({ ...sourceOf([]), scan: () => new Promise((resolve) => { answer = resolve; setTimeout(() => controller.abort(), 0); }) }));
    await failure(() => database.query('SELECT n FROM t', undefined, { signal: controller.signal }), ERROR_CODES.CANCELLED);
    answer({ batches: { [Symbol.asyncIterator]: () => ({ next: async () => { asked += 1; return { done: true }; }, return: async () => { returned += 1; } }) } });
    await settle();
    assert.deepEqual([asked, returned], [0, 1]);
});

test('a source is closed once when its table is removed, and a running statement can finish first', async () => {
    const rows = Array.from({ length: 6000 }, (_, id) => ({ id }));
    /** @type {Array<(database: Database) => unknown>} */
    const removals = [(database) => database.unregister('t'), (database) => database.replace('t', [{ id: 5 }]), (database) => database.close()];
    for (const remove of removals) {
        const { source, log } = createAsyncSource(rows, { delayMs: 1 });
        const database = new Database();
        await database.registerSource('t', source);
        const running = database.query('SELECT COUNT(*) AS n FROM t');
        remove(database);
        await settle();
        assert.equal(log.closed, 0, 'The source was closed while a statement read it.');
        assert.deepEqual((await running).toRows(), [{ n: 6000 }]);
        await settle();
        assert.equal(log.closed, 1);
        database.close();
        await settle();
        assert.equal(log.closed, 1);
    }
    const { source, log } = createAsyncSource(rows);
    const database = new Database();
    await database.registerSource('t', source);
    assert.equal(database.touch('t'), 2);
    database.replace('t', [{ id: 5 }]);
    assert.deepEqual(database.querySync('SELECT id FROM t').toRows(), [{ id: 5 }]);
    assert.equal(database.querySync('SHOW TABLES').toRows()[0].revision, 3);
    await settle();
    assert.equal(log.closed, 1);
    // A replacement that the engine refuses leaves the source in place.
    const other = createAsyncSource(rows);
    await database.registerSource('u', other.source);
    await failure(() => database.replace('u', [{ id: { nested: 1 } }]), ERROR_CODES.NOT_IMPLEMENTED);
    await settle();
    assert.equal(other.log.closed, 0);
    assert.equal((await database.query('SELECT id FROM u')).rowCount, 6000);
});

test('a source stays open until a statement has ended, also when the statement has not read it yet', async () => {
    const statements = [
        'SELECT 1 AS n UNION ALL SELECT n FROM t', 'SELECT a.n FROM first AS a JOIN t ON a.n = t.n', 'SELECT CASE WHEN n = 1 THEN (SELECT MAX(n) FROM t) END AS n FROM first',
        'CREATE TABLE copy AS SELECT n FROM first WHERE n IN (SELECT n FROM t)', 'SELECT n FROM v'
    ];
    for (const sql of statements) {
        for (const remove of /** @type {Array<(database: Database) => unknown>} */ ([(database) => database.unregister('t'), (database) => database.close()])) {
            const database = new Database();
            const [first, second] = [1, 2].map(() => createAsyncSource([{ n: 1 }], { delayMs: 1 }));
            // How many scans had ended when the source was closed.
            let endedBefore = -1;
            const { close } = second.source;
            second.source.close = async () => {
                endedBefore = second.log.ended;
                return close?.();
            };
            await database.registerSource('first', first.source);
            await database.registerSource('t', second.source);
            database.querySync('CREATE VIEW v AS SELECT n FROM first WHERE EXISTS (SELECT 1 FROM t)');
            const running = database.query(sql);
            remove(database);
            // A Database that is closed refuses the new table, after the rows were read.
            const outcome = await running.then(() => 'result', (error) => error.code);
            assert.equal(outcome, sql.startsWith('CREATE') && database.closed ? ERROR_CODES.INVALID_ARGUMENT.code : 'result', sql);
            await settle();
            assert.deepEqual([second.log.scans.length, second.log.closed, endedBefore], [1, 1, 1], sql);
        }
    }
    // A statement that fails or that is cancelled gives its sources back too.
    for (const [sql, options] of /** @type {Array<[string, import('../../src/database.js').QueryOptions]>} */ ([['SELECT n FROM t', { signal: AbortSignal.abort() }], ['SELECT n FROM t', { maxRows: 0 }]])) {
        const database = new Database();
        const { source, log } = createAsyncSource([{ n: 1 }]);
        await database.registerSource('t', source);
        await assert.rejects(database.query(sql, undefined, options), TallykeetError);
        database.unregister('t');
        await settle();
        assert.equal(log.closed, 1);
    }
});

test('the scan operator asks for one batch at a time and gives back all memory when it closes', async () => {
    const { source, log } = createAsyncSource([{ id: 1 }, { id: 2 }]);
    const lease = createLease(() => undefined);
    const checked = await createCheckedSource({ describe: source.describe, scan: async (request) => { request.reserve?.(700); return source.scan(request); } }, createBoundary('The source'), lease);
    const { context } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 1000000, timeMs: 30000 } });
    let held = 0;
    const counting = { ...context, reserve: (/** @type {number} */ bytes) => { held += bytes; }, release: (/** @type {number} */ bytes) => { held -= bytes; } };
    const scan = asyncScanOperator(checked, checked.describe().schema);
    // An operator can be opened again after it was closed.
    for (const round of [1, 2]) {
        scan.open(counting);
        assert.equal(scan.next(), NOT_READY);
        const wait = counting.takeWait();
        // A second call before the answer waits for the same batch.
        assert.equal(scan.next(), NOT_READY);
        assert.equal(counting.takeWait(), wait);
        await wait;
        assert.equal(log.batches, round);
        assert.deepEqual([.../** @type {any} */ (scan.next()).columns[0].values], [1, 2]);
        assert.ok(held > 700, String(held));
        scan.close();
        scan.close();
        assert.equal(held, 0);
        assert.equal(scan.next(), null);
    }
    // An answer to an earlier scan that was closed while it waited changes nothing about the present one.
    scan.open(counting);
    scan.next();
    const abandoned = counting.takeWait();
    scan.close();
    scan.open(counting);
    scan.next();
    const wait = counting.takeWait();
    await abandoned;
    assert.equal(scan.next(), NOT_READY);
    assert.equal(counting.takeWait(), wait);
    await wait;
    assert.deepEqual([.../** @type {any} */ (scan.next()).columns[0].values], [1, 2]);
    scan.close();
    assert.equal(held, 0);
});

test('a batch that arrives after the end of a scan is dropped and not counted', async () => {
    /** @type {(step: any) => void} */
    let answer = () => undefined;
    const batches = { [Symbol.asyncIterator]: () => ({ next: () => new Promise((resolve) => { answer = resolve; }) }) };
    const schema = [{ name: 'n', type: INTEGER, nullable: false }];
    const rows = await startReading({ scan: () => ({ batches }) }, schema, { columns: ['n'] }, createBoundary('The source'));
    let held = 0;
    const waiting = rows.next((bytes) => { held += bytes; });
    await settle();
    await rows.end();
    answer({ done: false, value: { length: 1, columns: [integers([1])] } });
    assert.equal(await waiting, null);
    assert.equal(held, 0);
    assert.equal(await rows.next(() => undefined), null);
});

test('something with a lease is closed once, after its last use', async () => {
    let closed = 0;
    const lease = createLease(() => { closed += 1; });
    lease.take();
    lease.take();
    lease.retire();
    lease.give();
    await settle();
    assert.equal(closed, 0);
    lease.give();
    lease.retire();
    lease.take();
    lease.give();
    await settle();
    assert.equal(closed, 1);
});

/* ### Registration ### */

test('registerSource checks its arguments and the description of the source', async () => {
    const good = sourceOf([]);
    const database = new Database();
    database.register('taken', [{ id: 1 }]);
    /** @type {Array<[any, any, {code: string}, RegExp]>} */
    const cases = [
        [' ', good, ERROR_CODES.INVALID_ARGUMENT, /table name/],
        ['Taken', good, ERROR_CODES.INVALID_ARGUMENT, /A table named "Taken" already exists/],
        ['t', null, ERROR_CODES.INVALID_ARGUMENT, /must be an object with the functions describe and scan/],
        ['t', [{ id: 1 }], ERROR_CODES.INVALID_ARGUMENT, /must be an object with the functions describe and scan/],
        ['t', { describe: good.describe }, ERROR_CODES.INVALID_ARGUMENT, /describe and scan/],
        ['t', { get describe() { throw new Error(SECRET); } }, ERROR_CODES.SOURCE_FAILED, /The source of the table "t" failed while it worked/],
        ['t', { get connector() { throw new Error(SECRET); } }, ERROR_CODES.SOURCE_FAILED, /failed while the engine read it/],
        ['t', { ...good, describe: async () => { throw new Error(SECRET); } }, ERROR_CODES.SOURCE_FAILED, /failed while it described its columns/],
        ['t', { ...good, describe: async () => null }, ERROR_CODES.SOURCE_FAILED, /stated no list of columns/],
        ['t', { ...good, describe: async () => ({ schema: [{ name: 'a', type: { name: SECRET }, nullable: true }] }) }, ERROR_CODES.SOURCE_FAILED, /stated a type for the column "a" that the engine cannot store yet/],
        ['t', { ...good, describe: async () => ({ schema: [], estimatedRows: 1.5 }) }, ERROR_CODES.SOURCE_FAILED, /estimated number of rows that is not a whole number/],
        ['t', { ...good, describe: async () => ({ schema: [], readOnce: true }) }, ERROR_CODES.NOT_IMPLEMENTED, /read a source that can be read only once/]
    ];
    for (const [name, source, definition, pattern] of cases) {
        await failure(() => database.registerSource(name, source), definition, pattern);
    }
    assert.deepEqual(database.querySync('SHOW TABLES').toRows().map((row) => row.name), ['taken']);
});

test('a registration keeps to the limits of the session, and a source that was asked is closed when it fails', async () => {
    let closed = 0;
    const silent = /** @type {any} */ ({ describe: () => new Promise(() => undefined), scan: async () => ({}), close: () => { closed += 1; throw new Error(SECRET); } });
    const database = new Database({ limits: { timeMs: 20 } });
    await failure(() => database.registerSource('t', silent), ERROR_CODES.RESOURCE_LIMIT, /The registration of the table "t" ran longer than the time limit of 20 milliseconds/);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 2);
    await failure(() => database.registerSource('t', silent, { signal: controller.signal }), ERROR_CODES.CANCELLED, /The registration of the table "t" was cancelled/);
    await settle();
    assert.equal(closed, 2);
    // The name can be taken, and the session can be closed, while the source answers.
    const first = createAsyncSource([{ id: 1 }], { delayMs: 5 });
    const waiting = database.registerSource('t', first.source);
    database.register('T', [{ id: 2 }]);
    await failure(() => waiting, ERROR_CODES.INVALID_ARGUMENT, /already exists/);
    const second = createAsyncSource([{ id: 1 }], { delayMs: 5 });
    const late = database.registerSource('u', second.source);
    database.close();
    await failure(() => late, ERROR_CODES.INVALID_ARGUMENT, /closed/);
    await settle();
    assert.deepEqual([first.log.closed, second.log.closed], [1, 1]);
    await failure(() => database.registerSource('v', second.source), ERROR_CODES.INVALID_ARGUMENT, /closed/);
});

/* ### Connectors ### */

test('a registration that passes its time limit without a pause adds no table and closes the source', async () => {
    const database = new Database({ limits: { timeMs: 30 } });
    /** Works on the calling thread for longer than the limit. */
    const work = () => {
        const end = performance.now() + 60;
        while (performance.now() < end) { /* No pause, so no timer can fire. */ }
    };
    const { source, log } = createAsyncSource([{ id: 1 }]);
    const { describe } = source;
    const slow = { ...source, describe: () => { work(); return describe(); } };
    await failure(() => database.registerSource('t', slow), ERROR_CODES.RESOURCE_LIMIT, /registration of the table "t" ran longer than the time limit of 30/);
    await settle();
    assert.equal(log.closed, 1);
    assert.equal(database.querySync('SHOW TABLES').rowCount, 0);
    const { addin } = createMockConnector('remote', { t: [{ id: 1 }] });
    const install = addin.install.bind(addin);
    database.use({ ...addin, install: (registry) => install({ ...registry, connector: (connector) => registry.connector({ ...connector, describe: async (relation) => { work(); return connector.describe?.(relation); } }) }) }, { grants: ['network'] });
    await failure(() => database.registerSource('t', { connector: 'remote' }), ERROR_CODES.RESOURCE_LIMIT, /time limit/);
    assert.equal(database.querySync('SHOW TABLES').rowCount, 0);
});

test('a relation of a connector is read by its schema name and joins with a local table', async () => {
    const visits = Array.from({ length: 4000 }, (_, id) => ({ id, participant: `P${id % 4}`, score: id % 7 === 0 ? null : id }));
    const { addin, log } = createMockConnector('warehouse', { visits, Notes: [{ id: 1, note: 'x' }] });
    const database = new Database({ addins: [addin], grants: ['network'] });
    database.register('visits', [{ participant: 'P1', site: 'north' }, { participant: 'P9', site: 'south' }]);
    assert.deepEqual(await database.registerSource('visits', { connector: 'warehouse' }), {
        schema: [{ name: 'id', type: INTEGER, nullable: false }, { name: 'participant', type: { name: 'TEXT' }, nullable: false }, { name: 'score', type: INTEGER, nullable: true }], revision: 1
    });
    const sql = 'SELECT l.site AS site, COUNT(r.score) AS n FROM warehouse.visits AS r JOIN visits AS l ON l.participant = r.participant WHERE r.id < 100 GROUP BY l.site';
    const result = await database.query(sql);
    assert.deepEqual(result.toRows(), [{ site: 'north', n: visits.filter((row) => row.participant === 'P1' && row.id < 100 && row.score !== null).length }]);
    // The connector gets the names of the columns. The filter of the statement is not sent.
    assert.deepEqual(log.calls, ['describe visits', 'scan visits: id, participant, score']);
    assert.deepEqual(database.describe(sql).relations, ['visits', 'warehouse.visits']);
    assert.ok(result.columns[1].lineage.some((edge) => edge.sourceRelation === 'warehouse.visits' && edge.sourceColumn === 'score'));
    assert.match(database.explain(sql).text, /Scan: "warehouse\.visits", columns "id", "participant", "score", asynchronous/);
    assert.deepEqual(database.querySync('SHOW TABLES').toRows().map((row) => [row.name, row.kind]), [['visits', 'table'], ['warehouse.visits', 'remote']]);
    await failure(() => database.querySync(sql), ERROR_CODES.INVALID_ARGUMENT, /cannot read the table "warehouse\.visits"/);
    assert.equal((await database.registerSource('visits', { connector: 'warehouse' })).revision, 2);
    await failure(() => database.query('SELECT 1 AS one FROM warehouse.other'), ERROR_CODES.UNKNOWN_RELATION);
    const unknown = await failure(() => database.registerSource('other', { connector: 'warehouse' }), ERROR_CODES.SOURCE_FAILED, /The connector "warehouse" of the add-in "mock-warehouse" failed while it described its columns/);
    assert.ok(unknown.cause instanceof Error);
    await failure(() => database.registerSource('visits', { connector: 'lake' }), ERROR_CODES.INVALID_ARGUMENT, /No installed add-in supplies a connector/);
    assert.equal(log.closed, 0);
    const running = database.query('SELECT COUNT(*) AS n FROM warehouse.visits');
    database.close();
    database.close();
    assert.deepEqual((await running).toRows(), [{ n: 4000 }]);
    await settle();
    assert.equal(log.closed, 1);
});

test('a relation that leaves the catalog does not close the connector, which other relations use', async () => {
    const { addin, log } = createMockConnector('warehouse', { visits: [{ id: 1 }] });
    const store = createAddinStore();
    store.install(addin, ['network']);
    const { context } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 1000000, timeMs: 30000 } });
    const installed = store.connector('warehouse');
    assert.ok(installed !== undefined);
    (await openRemoteRelation(installed, 'visits', context)).retire();
    await settle();
    assert.equal(log.closed, 0);
    store.close();
    await settle();
    assert.equal(log.closed, 1);
});

test('a connector is closed only after a registration that is under way has ended', async () => {
    const { addin, log } = createMockConnector('warehouse', { visits: [{ id: 1 }] }, { delayMs: 10 });
    const database = new Database({ addins: [addin], grants: ['network'] });
    const waiting = database.registerSource('visits', { connector: 'warehouse' });
    database.close();
    await settle();
    assert.equal(log.closed, 0, 'The connector was closed while it described a relation.');
    await failure(() => waiting, ERROR_CODES.INVALID_ARGUMENT, /closed/);
    await settle();
    assert.equal(log.closed, 1);
});

test('a connector is not called without the grant of the host, also when its add-in does not say that it needs one', async () => {
    const relations = { visits: [{ id: 1 }] };
    const honest = createMockConnector('warehouse', relations);
    await failure(() => new Database().use(honest.addin), ERROR_CODES.CAPABILITY_NOT_GRANTED, /needs the capability "network"/);
    const silent = createMockConnector('warehouse', relations, { needs: [] });
    const database = new Database();
    /** @type {Array<string>} */
    const grants = [];
    database.use(silent.addin, { grants });
    // The list of the grants is copied when the add-in is installed, so a later entry grants nothing.
    grants.push('network');
    await failure(() => database.registerSource('visits', { connector: 'warehouse' }), ERROR_CODES.CAPABILITY_NOT_GRANTED, /The connector "warehouse" reaches a remote database, and the host did not grant the capability "network"/);
    assert.deepEqual(silent.log.calls, []);
});

test('a connector is checked when it is installed', async () => {
    const database = new Database();
    const install = (/** @type {any} */ connector, name = 'c') => database.use({ name, version: '1', apiVersion: 1, needs: ['network'], install: (registry) => registry.connector(connector) }, { grants: ['network'] });
    const scan = async () => ({ applied: { filters: [], order: false, limit: false }, batches: [] });
    await failure(() => install({ name: 'Bad Name', scan }), ERROR_CODES.ADDIN_REJECTED, /supplied a connector that the engine cannot use\. A connector needs a function named scan/);
    await failure(() => install({ name: 'c' }), ERROR_CODES.ADDIN_REJECTED, /supplied a connector that the engine cannot use/);
    await failure(() => install({ name: 'main', scan }), ERROR_CODES.ADDIN_REJECTED, /named "main", which is the name of the schema for the tables of the host/);
    install({ name: 'c', scan });
    await failure(() => install({ name: 'c', scan }, 'd'), ERROR_CODES.ADDIN_REJECTED, /a connector with that name is installed already/);
    await failure(() => database.registerSource('t', { connector: 'c' }), ERROR_CODES.NOT_IMPLEMENTED, /a connector that has no function named describe/);
});
