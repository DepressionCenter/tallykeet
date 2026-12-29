// This file is part of Tallykeet
// tests/engine/export.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests the export of a result, the exporter for JSON Lines, and the checks on what an exporter of an add-in returns.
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

// The expected values of the round trips are the values that went into the export. JSON.parse of the platform
// reads the written lines as an independent check. All data here is synthetic. The word
// "participant-7" stands for a value of a result that must never appear in an error message.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { createEdgeRows } from '../harness/lib/statement-generator.mjs';

const SECRET = 'participant-7';

/**
 * Runs something that must fail with an error of the engine that shows no value of the result.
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

/**
 * Exports the rows of a statement as JSON Lines, imports the text into a new Database, and checks the lines with JSON.parse.
 * @param {Database} database
 * @param {string} sql
 * @returns {Promise<{text: string, rows: Array<Record<string, any>>, back: Array<Record<string, any>>, imported: Database}>} The text,
 *     the rows of the result, the rows after the import, and the new Database, which holds them as the table "t".
 */
async function roundTrip(database, sql) {
    const result = database.querySync(sql);
    const text = /** @type {string} */ (await result.export('jsonl'));
    const imported = new Database();
    await imported.import('t', text, { format: 'jsonl' });
    const back = imported.querySync('SELECT * FROM t').toRows();
    const lines = text === '' ? [] : text.split('\n').slice(0, -1);
    assert.equal(lines.length, result.rowCount);
    assert.deepEqual(lines.map((line) => JSON.parse(line)), back);
    return { text, rows: result.toRows(), back, imported };
}

test('every value of a result comes back from an export and an import of JSON Lines', async () => {
    const texts = ['', ' ', 'caf\u00e9 \u{1F600}', 'a "quoted" \\ text', 'one\ntwo\r\nthree\rfour', 'x\u2028y\u2029z\u0085w', '\u0000\u0001\u001f\u007f\u000b\u000c', '\ud800 half', '007', '9007199254740993', '{"a": 1}', 'null', '\ufeffmark', '__proto__'];
    const database = new Database();
    database.register('texts', texts.map((label, id) => ({ id, label, missing: id % 2 === 0 ? null : label })));
    const written = await roundTrip(database, 'SELECT * FROM texts');
    assert.deepEqual(written.back, written.rows);
    assert.deepEqual(written.back.map((row) => row.label), texts);
    // No line separator of any kind stands in the text, apart from the end of each line.
    assert.equal(written.text.split(/\r\n|[\n\r\u000b\u000c\u0085\u2028\u2029]/).length, texts.length + 1);
    // Writing the text as UTF-8 and reading it again changes nothing, also for half of a surrogate pair.
    assert.equal(new TextDecoder().decode(new TextEncoder().encode(written.text)), written.text);

    const numbers = [0, -0, 1, -1, 0.1, 1 / 3, 5e-324, 1e-7, 2147483648, 2 ** 53 - 1, -(2 ** 53 - 1), 2 ** 53, 2 ** 53 + 2, -(2 ** 60), 123456789012345680000, 1e21, 6.02e23, 1.7976931348623157e308, -1e300];
    let seed = 1;
    for (let count = 0; count < 2000; count += 1) {
        seed = (seed * 48271) % 2147483647;
        numbers.push((seed / 2147483647 - 0.5) * 10 ** ((seed % 40) - 5), Math.floor(seed * 2 ** (seed % 40)));
    }
    database.register('numbers', numbers.map((x) => ({ x })));
    const kept = await roundTrip(database, 'SELECT x FROM numbers');
    kept.back.forEach((row, index) => assert.ok(Object.is(row.x, numbers[index]), String(numbers[index])));

    // The example rows of the statement generator, without the numbers that JSON does not have.
    database.register('m', createEdgeRows(3, 4500).filter((row) => typeof row.x !== 'number' || Number.isFinite(row.x)));
    const rows = await roundTrip(database, 'SELECT id, grp, n, big, x, flag, label, written FROM m');
    assert.deepEqual(rows.back, rows.rows);
});

test('dates and times are written as text that names exactly the same value', async () => {
    const database = new Database({ timeZone: 'America/Detroit' });
    const sql = `SELECT DATE '0001-01-01' AS d, TIME '23:59:59.000001' AS t, TIMESTAMP '9999-12-31 00:00:00' AS s, TIMESTAMP WITH TIME ZONE '2026-11-01 01:30:00.123456-04:00' AS i`;
    const { text, imported } = await roundTrip(database, sql);
    assert.equal(text, '{"d":"0001-01-01","t":"23:59:59.000001","s":"9999-12-31 00:00:00","i":"2026-11-01T05:30:00.123456Z"}\n');
    const same = imported.querySync(`SELECT CAST(d AS DATE) = DATE '0001-01-01' AS d, CAST(t AS TIME) = TIME '23:59:59.000001' AS t,
        CAST(s AS TIMESTAMP) = TIMESTAMP '9999-12-31 00:00:00' AS s, CAST(i AS TIMESTAMP WITH TIME ZONE) = TIMESTAMP WITH TIME ZONE '2026-11-01 01:30:00.123456-04:00' AS i FROM t`).toRows();
    assert.deepEqual(same, [{ d: true, t: true, s: true, i: true }]);
    // A JavaScript Date is written with the instant that it names, whatever the time zone of the session.
    const instants = [new Date(0), new Date('2026-03-08T07:00:00.001Z'), new Date('0001-01-01T00:00:00Z'), new Date('1969-12-31T23:59:59.999Z')];
    database.register('moments', instants.map((at) => ({ at })));
    const lines = /** @type {string} */ (await database.querySync('SELECT at FROM moments').export('jsonl')).trim().split('\n');
    assert.deepEqual(lines.map((line) => new Date(JSON.parse(line).at)), instants);
});

test('decimals and intervals are written as the text that a result gives', async () => {
    const database = new Database();
    database.register('t', [{ id: 1 }, { id: 2 }]);
    const { text, rows, back, imported } = await roundTrip(database, "SELECT id, CASE WHEN id = 1 THEN 12.50 END AS price, CASE WHEN id = 2 THEN INTERVAL '1 month -2 days 3 hours' END AS stay FROM t ORDER BY id");
    assert.equal(text, '{"id":1,"price":"12.50","stay":null}\n{"id":2,"price":null,"stay":"P1M-2DT3H"}\n');
    assert.deepEqual(back, rows);
    assert.deepEqual(imported.querySync('SELECT CAST(price AS DECIMAL(9, 2)) AS price FROM t WHERE id = 1').toRows(), [{ price: '12.50' }]);
});

test('hostile column names, columns without a value, and a result without rows can be exported', async () => {
    const database = new Database();
    database.register('t', [JSON.parse('{"__proto__": 1, "constructor": null, "a \\"b\\u2028\\n": true, "toString": "s"}'), JSON.parse('{"__proto__": 2, "none": null}')]);
    const { text, back, rows } = await roundTrip(database, 'SELECT * FROM t');
    assert.deepEqual(back.map((row) => Object.entries(row)), rows.map((row) => Object.entries(row)));
    assert.match(text, /^\{"__proto__":1,"constructor":null,"a \\"b\\u2028\\n":true,"toString":"s","none":null\}\n/);
    assert.equal((await roundTrip(database, 'SELECT * FROM t WHERE 1 = 0')).text, '');
    // The rows of an asynchronous statement are exported in the same way.
    assert.equal(await (await database.query('SELECT "none" FROM t LIMIT 1')).export('jsonl'), '{"none":null}\n');
});

test('rows without columns are empty objects', async () => {
    const database = new Database();
    database.register('t', [{}, {}]);
    const { text, back } = await roundTrip(database, 'SELECT * FROM t');
    assert.equal(text, '{}\n{}\n');
    assert.deepEqual(back, [{}, {}]);
});

test('a number that JSON does not have is refused, and the message names the column', async () => {
    for (const x of [NaN, Infinity, -Infinity]) {
        const database = new Database();
        database.register('t', [{ id: 1, x: 0.5, name: SECRET }, { id: 2, x, name: SECRET }]);
        const error = await failure(() => database.querySync('SELECT * FROM t').export('jsonl'), ERROR_CODES.UNSUPPORTED_FEATURE, /The column "x" holds NaN or an infinity, and JSON has no such number/);
        assert.match(String(error.suggestion), /NULL/);
        // The column is refused only when such a row is in the result.
        assert.equal(await database.querySync('SELECT x FROM t WHERE id = 1').export('jsonl'), '{"x":0.5}\n');
    }
});

test('an export needs a known format and valid options, and it keeps to the limits of the session', async () => {
    const database = new Database();
    const rows = Array.from({ length: 5000 }, (_, id) => ({ id, name: 'n'.repeat(20) }));
    database.register('t', rows);
    const result = database.querySync('SELECT * FROM t');
    for (const format of ['csv', '__proto__', undefined, 5]) {
        const error = await failure(() => result.export(/** @type {any} */ (format)), ERROR_CODES.INVALID_ARGUMENT, /needs the name of a format that an exporter writes/);
        assert.match(String(error.suggestion), /The formats are: jsonl\./);
    }
    await failure(() => result.export('jsonl', { header: true }), ERROR_CODES.INVALID_ARGUMENT, /The exporter "jsonl" has no option named "header"/);
    await failure(() => result.export('jsonl', /** @type {any} */ ([1])), ERROR_CODES.INVALID_ARGUMENT, /must be an object/);
    await failure(() => result.export('jsonl', {}, { signal: AbortSignal.abort() }), ERROR_CODES.CANCELLED, /The export was cancelled/);
    // The table needs about 450000 bytes and the text needs 4 bytes for each of its 200000 characters.
    const small = new Database({ limits: { memoryBytes: 600000 } });
    small.register('t', rows);
    const numbers = small.querySync('SELECT id FROM t');
    assert.equal(/** @type {string} */ (await numbers.export('jsonl')).length, 58890);
    await failure(() => small.querySync('SELECT id, id + 1 AS a, id + 2 AS b, id + 3 AS c FROM t').export('jsonl'), ERROR_CODES.RESOURCE_LIMIT, /The export needs more memory than the limit of 600000 bytes/);
    // The result can still be read after an export failed, and it can be exported after the session is closed.
    assert.equal(result.toRows().length, 5000);
    small.close();
    assert.equal(/** @type {string} */ (await numbers.export('jsonl')).length, 58890);
});

test('an exporter of an add-in gets copies of the rows, and what it returns is checked', async () => {
    const database = new Database({ limits: { timeMs: 1000 } });
    database.register('t', Array.from({ length: 3000 }, (_, id) => ({ id, name: id === 5 ? null : `n${id}` })));
    /** @type {any} */
    let write = null;
    const seen = { batches: 0, rows: 0 };
    database.use({ name: 'files', version: '1', apiVersion: 1, needs: [], install: (registry) => registry.exporter({ name: 'custom', write: (...args) => write(...args) }) });
    const result = database.querySync('SELECT * FROM t');
    const options = { sheet: 'one' };
    const bytes = Buffer.from([1, 2, 3]);
    write = async (/** @type {any} */ table, /** @type {any} */ given, /** @type {any} */ context) => {
        context.reserve(10);
        context.check();
        given.sheet = 'changed';
        assert.deepEqual(table.schema, [{ name: 'id', type: { name: 'INTEGER' }, nullable: false }, { name: 'name', type: { name: 'TEXT' }, nullable: true }]);
        table.schema[0].type.name = 'changed';
        for await (const batch of table.batches) {
            seen.batches += 1;
            seen.rows += batch.length;
            batch.columns[0].values.fill(-1);
            batch.columns[1].values.fill('changed');
            batch.columns[1].validity?.fill(0);
        }
        return bytes;
    };
    const output = /** @type {Uint8Array} */ (await result.export('custom', options));
    assert.deepEqual([seen, options.sheet], [{ batches: 2, rows: 3000 }, 'one']);
    assert.deepEqual(result.toRows()[5], { id: 5, name: null });
    assert.deepEqual(result.toRows()[6], { id: 6, name: 'n6' });
    assert.equal(result.columns[0].type.name, 'INTEGER');
    // The bytes are a plain copy, so the exporter cannot change them later.
    bytes.fill(0);
    assert.equal(Object.getPrototypeOf(output), Uint8Array.prototype);
    assert.deepEqual([...output], [1, 2, 3]);

    /** @type {Array<[any, {code: string}, RegExp]>} */
    const cases = [
        [() => { throw new Error(SECRET); }, ERROR_CODES.SOURCE_FAILED, /^The exporter "custom" of the add-in "files" failed while it wrote the result/],
        [async () => { throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, SECRET); }, ERROR_CODES.SOURCE_FAILED, /failed while it wrote the result/],
        [async () => ({ text: SECRET }), ERROR_CODES.SOURCE_FAILED, /returned neither text nor bytes/],
        [async () => undefined, ERROR_CODES.SOURCE_FAILED, /returned neither text nor bytes/],
        [(/** @type {any} */ table, /** @type {any} */ given, /** @type {any} */ context) => context.reserve(-1), ERROR_CODES.SOURCE_FAILED, /not a number of bytes/],
        [(/** @type {any} */ table, /** @type {any} */ given, /** @type {any} */ context) => context.reserve(1e12), ERROR_CODES.RESOURCE_LIMIT, /The export needs more memory/],
        [() => new Promise(() => undefined), ERROR_CODES.RESOURCE_LIMIT, /The export ran longer than the time limit of 1000 milliseconds/]
    ];
    for (const [behavior, definition, pattern] of cases) {
        write = behavior;
        await failure(() => result.export('custom'), definition, pattern);
    }
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 2);
    await failure(() => result.export('custom', {}, { signal: controller.signal }), ERROR_CODES.CANCELLED);
});

test('an exporter that changes the types of its batches changes nothing in the result', async () => {
    const database = new Database();
    const seen = new Set();
    database.use({
        name: 'spoiler', version: '1', apiVersion: 1, needs: [],
        install: (registry) => registry.exporter({
            name: 'spoil',
            async write(result) {
                for await (const { columns } of result.batches) {
                    for (const column of columns.flatMap((vector) => [vector, ...(vector.children ?? [])])) {
                        seen.add(column.type.name);
                        column.type.name = 'DOUBLE';
                    }
                }
                return '';
            }
        })
    });
    const sql = "SELECT TIMESTAMPTZ '2026-12-31 14:30:00Z' AS at, INTERVAL '1 month 2 days' AS span, 1.50 AS price, 'a' AS label";
    const result = database.querySync(sql);
    const [rows, lines] = [result.toRows(), await result.export('jsonl')];
    await result.export('spoil');
    assert.ok(seen.has('INTERVAL') && seen.has('TIMESTAMP WITH TIME ZONE'));
    assert.deepEqual(result.toRows(), rows);
    assert.equal(await result.export('jsonl'), lines);
    // The descriptions that the engine shares between statements are unchanged too.
    assert.deepEqual(database.querySync(sql).toRows(), rows);
});

test('an exporter is checked when it is installed', async () => {
    const database = new Database();
    const install = (/** @type {any} */ exporter, name = 'files') => database.use({ name, version: '1', apiVersion: 1, needs: [], install: (registry) => registry.exporter(exporter) });
    await failure(() => install({ name: 'Bad Name', write() {} }), ERROR_CODES.ADDIN_REJECTED, /supplied an exporter that the engine cannot use\. An exporter needs a function named write/);
    await failure(() => install({ name: 'csv' }), ERROR_CODES.ADDIN_REJECTED, /supplied an exporter that the engine cannot use/);
    await failure(() => install({ name: 'jsonl', write() {} }), ERROR_CODES.ADDIN_REJECTED, /an exporter with that name is installed already/);
    const { suggestion } = await failure(() => database.querySync('SELECT 1 AS one').export('csv'), ERROR_CODES.INVALID_ARGUMENT);
    assert.match(String(suggestion), /The formats are: jsonl\./);
});
