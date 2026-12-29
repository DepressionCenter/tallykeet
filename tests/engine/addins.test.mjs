// This file is part of Tallykeet
// tests/engine/addins.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Tests the installing of add-ins, the import of JSON Lines, and the checks on what an importer returns.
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


// All data here is synthetic. The word "participant-7" stands for a value from a file
// that must never appear in an error message.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADDIN_INTERFACE_VERSION, Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { createEdgeRows } from '../harness/lib/statement-generator.mjs';

const SECRET = 'participant-7';
const INTEGER = { name: 'INTEGER' };
const TEXT = { name: 'TEXT' };

/**
 * Runs something that must fail with an error of the engine.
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
 * Creates an add-in with one importer for tests.
 * @param {string} format The name of the importer.
 * @param {(input: any, options: Record<string, unknown>, context: import('../../src/core/addins.js').ImportContext) => any} open
 * @param {Partial<import('../../src/core/addins.js').Addin>} [changes] Parts of the add-in to replace.
 * @returns {import('../../src/core/addins.js').Addin}
 */
function addinWith(format, open, changes = {}) {
    return { name: `test-${format}`, version: '1', apiVersion: ADDIN_INTERFACE_VERSION, needs: [], install: (registry) => registry.importer({ name: format, open }), ...changes };
}

/**
 * Creates the source of an importer from a schema and batches.
 * @param {Array<unknown>} schema
 * @param {Array<unknown>} batches
 * @returns {any}
 */
function sourceOf(schema, batches) {
    return { describe: async () => ({ schema }), scan: async () => ({ applied: { filters: [], order: false, limit: false }, batches: (async function* give() { yield* batches; })() }) };
}

/** @param {Array<number>} values @returns {any} An INTEGER column without NULL. */
const integers = (values) => ({ type: INTEGER, storage: 'int32', length: values.length, values: Int32Array.from(values), validity: null });

/* ### Installing ### */

test('an add-in is checked before it is installed, and a refused add-in leaves nothing behind', async () => {
    const database = new Database();
    const open = () => sourceOf([], []);
    const cases = [
        [null, ERROR_CODES.ADDIN_REJECTED, /must be an object with a name/],
        [addinWith('a', open, { name: ' ' }), ERROR_CODES.ADDIN_REJECTED, /must be an object with a name/],
        [addinWith('a', open, { version: /** @type {any} */ (1) }), ERROR_CODES.ADDIN_REJECTED, /The add-in "test-a" needs a version as text/],
        [addinWith('a', open, { apiVersion: 2 }), ERROR_CODES.ADDIN_REJECTED, /written for another version of the add-in interface\. This engine serves version 1/],
        [addinWith('a', open, { needs: ['everything'] }), ERROR_CODES.ADDIN_REJECTED, /asks for a capability that this engine does not know/],
        [addinWith('a', open, { needs: ['network'] }), ERROR_CODES.CAPABILITY_NOT_GRANTED, /needs the capability "network", and the host did not grant it/],
        [addinWith('Bad Name', open), ERROR_CODES.ADDIN_REJECTED, /supplied an importer that the engine cannot use/],
        [addinWith('jsonl', open), ERROR_CODES.ADDIN_REJECTED, /an importer with that name is installed already/],
        [addinWith('a', open, { install: () => { throw new Error(SECRET); } }), ERROR_CODES.ADDIN_REJECTED, /The add-in "test-a" failed while it was installed/],
        [addinWith('a', open, { install: (registry) => registry.exporter(/** @type {any} */ ({})) }), ERROR_CODES.ADDIN_REJECTED, /supplied an exporter that the engine cannot use/],
        [addinWith('a', open, { install: (registry) => registry.connector(/** @type {any} */ (null)) }), ERROR_CODES.ADDIN_REJECTED, /supplied a connector that the engine cannot use/],
        [addinWith('a', open, { install: (registry) => registry.function(/** @type {any} */ ({})) }), ERROR_CODES.ADDIN_REJECTED, /supplied a function that does not say its kind/],
        [addinWith('a', open, { install: /** @type {any} */ (async () => { throw new Error(SECRET); }) }), ERROR_CODES.ADDIN_REJECTED, /has an install function that works asynchronously/],
        // A property of an add-in can be a getter that throws.
        [{ get name() { throw new Error(SECRET); } }, ERROR_CODES.ADDIN_REJECTED, /An add-in failed while the engine checked or installed it/],
        [Object.defineProperty(addinWith('a', open), 'needs', { get() { throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, SECRET); } }), ERROR_CODES.ADDIN_REJECTED, /An add-in failed while the engine checked or installed it/],
        // An error of the engine's class from the code of an add-in is not trusted either.
        [addinWith('a', open, { install: () => { throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, SECRET); } }), ERROR_CODES.ADDIN_REJECTED, /The add-in "test-a" failed while it was installed/],
        // The first importer is fine and the second is not, so neither is kept.
        [addinWith('a', open, { install: (registry) => { registry.importer({ name: 'a', open }); registry.importer({ name: 'a', open }); } }), ERROR_CODES.ADDIN_REJECTED, /installed already/]
    ];
    for (const [addin, definition, pattern] of cases) {
        await failure(() => database.use(/** @type {any} */ (addin)), /** @type {{code: string}} */ (definition), /** @type {RegExp} */ (pattern));
    }
    await failure(() => database.use(addinWith('a', open), { grants: /** @type {any} */ ('network') }), ERROR_CODES.INVALID_ARGUMENT, /grants must be a list/);
    // Nothing of the refused add-ins is installed: the format "a" is unknown, and the name "test-a" is free.
    const unknown = await failure(() => database.import('t', '', { format: 'a' }), ERROR_CODES.INVALID_ARGUMENT, /needs the option format/);
    assert.match(String(unknown.suggestion), /The formats are: jsonl\./);
    database.use(addinWith('a', open, { needs: ['network'] }), { grants: ['network'] });
    await failure(() => database.use(addinWith('a', open)), ERROR_CODES.ADDIN_REJECTED, /An add-in named "test-a" is installed already/);
    assert.deepEqual(await database.import('t', '', { format: 'a' }), { schema: [], revision: 1, rowCount: 0 });
});

test('an add-in can add things only while it is installed, and the options of a Database install add-ins too', async () => {
    /** @type {any} */
    let kept = null;
    const database = new Database({ addins: [addinWith('a', () => sourceOf([], []), { install: (registry) => { kept = registry; registry.importer({ name: 'a', open: () => sourceOf([], []) }); } })] });
    assert.equal((await database.import('t', '', { format: 'a' })).rowCount, 0);
    await failure(() => kept.importer({ name: 'late', open: () => sourceOf([], []) }), ERROR_CODES.ADDIN_REJECTED, /tried to add something after it was installed/);
    assert.ok(Object.isFrozen(kept));
    await failure(() => new Database({ addins: [addinWith('n', () => null, { needs: ['network'] })] }), ERROR_CODES.CAPABILITY_NOT_GRANTED);
    assert.doesNotThrow(() => new Database({ addins: [addinWith('n', () => null, { needs: ['network'] })], grants: ['network'] }));
    await failure(() => new Database({ addins: /** @type {any} */ ('x') }), ERROR_CODES.INVALID_ARGUMENT, /addins and grants must each be a list/);
    database.close();
    await failure(() => database.use(addinWith('b', () => null)), ERROR_CODES.INVALID_ARGUMENT, /closed/);
    await failure(() => database.import('u', '', { format: 'jsonl' }), ERROR_CODES.INVALID_ARGUMENT, /closed/);
});

/* ### JSON Lines ### */

test('JSON Lines text becomes a table with the types that a registered array of objects gets', async () => {
    const database = new Database();
    const text = '{"id": 1, "site": "north", "steps": 100, "x": 1.5, "ok": true, "code": "007"}\r\n\n  \t\r\n{"id": 2, "site": null, "steps": 5000000000, "x": 2, "__proto__": "p"}\n{"id": 3}';
    const imported = await database.import('Visits', text, { format: 'jsonl' });
    assert.equal(imported.rowCount, 3);
    assert.equal(imported.revision, 1);
    assert.deepEqual(imported.schema.map((column) => [column.name, column.type.name, column.nullable]),
        [['id', 'INTEGER', false], ['site', 'TEXT', true], ['steps', 'BIGINT', true], ['x', 'DOUBLE', true], ['ok', 'BOOLEAN', true], ['code', 'TEXT', true], ['__proto__', 'TEXT', true]]);
    const rows = database.querySync('SELECT id, site, steps, x, ok, code, "__proto__" AS proto FROM visits ORDER BY id').toRows();
    assert.deepEqual(rows, [
        { id: 1, site: 'north', steps: 100, x: 1.5, ok: true, code: '007', proto: null },
        { id: 2, site: null, steps: 5000000000, x: 2, ok: null, code: null, proto: 'p' },
        { id: 3, site: null, steps: null, x: null, ok: null, code: null, proto: null }
    ]);
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n, SUM(steps) AS total FROM visits WHERE site IS NULL').toRows(), [{ n: 2, total: 5000000000 }]);
    // The table behaves as a registered one: its name is taken, a new revision can be published, and it can be removed.
    await failure(() => database.import('visits', '{}', { format: 'jsonl' }), ERROR_CODES.INVALID_ARGUMENT, /A table named "visits" already exists/);
    await failure(() => database.register('VISITS', []), ERROR_CODES.INVALID_ARGUMENT, /already exists/);
    assert.equal(database.touch('visits'), 2);
    assert.equal(database.querySync('SELECT COUNT(*) AS n FROM visits').toRows()[0].n, 3);
    assert.equal(database.unregister('visits'), true);
    assert.equal((await database.import('visits', '', { format: 'jsonl' })).rowCount, 0);
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n FROM visits').toRows(), [{ n: 0 }]);
});

test('bytes and a stream of bytes are read as UTF-8, also when a piece ends inside a character', async () => {
    const database = new Database();
    const bytes = new TextEncoder().encode('\ufeff{"a": "caf\u00e9 \u{1F600}"}\r\n{"a": "x"}\n');
    assert.deepEqual((await database.import('whole', bytes, { format: 'jsonl' })).rowCount, 2);
    for (const size of [1, 2, 3, 7]) {
        const pieces = (async function* give() {
            for (let start = 0; start < bytes.length; start += size) {
                yield bytes.subarray(start, start + size);
            }
        })();
        await database.import(`pieces${size}`, pieces, { format: 'jsonl' });
        assert.deepEqual(database.querySync(`SELECT a FROM pieces${size}`).toRows(), [{ a: 'caf\u00e9 \u{1F600}' }, { a: 'x' }]);
    }
    assert.deepEqual(database.querySync('SELECT a FROM whole').toRows(), [{ a: 'caf\u00e9 \u{1F600}' }, { a: 'x' }]);
    // A byte-order mark at the start of text is dropped as well.
    assert.equal((await database.import('marked', '\ufeff{"a": 1}', { format: 'jsonl' })).schema[0].name, 'a');
});

test('an imported table gives the same answers as the same rows registered as objects', async () => {
    // JSON cannot hold NaN or an infinity, and JSON.stringify writes negative zero as 0, so those rows are left out.
    // A JavaScript Date becomes text in JSON, so the column of dates is left out as well. The table has more rows than one batch.
    const rows = createEdgeRows(7, 5000).filter((row) => typeof row.x !== 'number' || (Number.isFinite(row.x) && !Object.is(row.x, -0))).map(({ at, ...row }) => row);
    const database = new Database();
    database.register('registered', rows);
    const imported = await database.import('imported', rows.map((row) => JSON.stringify(row)).join('\n'), { format: 'jsonl' });
    assert.equal(imported.rowCount, rows.length);
    for (const sql of ['SELECT * FROM $T ORDER BY id', 'SELECT grp, COUNT(*) AS n, SUM(n) AS s, AVG(x) AS a, MIN(label) AS low FROM $T GROUP BY grp ORDER BY grp',
        "SELECT id, IFBLANK(label, 'none') AS l, x * 2e0 AS twice FROM $T WHERE flag OR big > 12 ORDER BY id LIMIT 50 OFFSET 2100"]) {
        const expected = database.querySync(sql.replace('$T', 'registered'));
        const actual = database.querySync(sql.replace('$T', 'imported'));
        assert.deepEqual(actual.columns.map((column) => [column.name, column.type.name]), expected.columns.map((column) => [column.name, column.type.name]), sql);
        assert.deepEqual(actual.toRows(), expected.toRows(), sql);
    }
});

test('an input that is not valid JSON Lines is an error that names a line and no value', async () => {
    const database = new Database();
    const cases = [
        [`{"id": 1}\n{"id": ${SECRET}}`, ERROR_CODES.SOURCE_FAILED, /Line 2 of the JSON Lines input is not valid JSON/],
        [`{"id": 1,\n"name": "${SECRET}"}`, ERROR_CODES.SOURCE_FAILED, /Line 1 of the JSON Lines input is not valid JSON/],
        [`\n["${SECRET}"]`, ERROR_CODES.SOURCE_FAILED, /Line 2 of the JSON Lines input holds a JSON value that is not an object/],
        [`"${SECRET}"`, ERROR_CODES.SOURCE_FAILED, /not an object/],
        ['null', ERROR_CODES.SOURCE_FAILED, /not an object/],
        [`{"id": 9007199254740993, "name": "${SECRET}"}`, ERROR_CODES.NOT_IMPLEMENTED, /store a whole number above 9007199254740991/],
        [`{"id": 9007199254740993e0, "name": "${SECRET}"}`, ERROR_CODES.NOT_IMPLEMENTED, /store a whole number above 9007199254740991/],
        [`{"id": 9007199254740993.0, "name": "${SECRET}"}`, ERROR_CODES.NOT_IMPLEMENTED, /store a whole number above 9007199254740991/],
        [`{"id": -900719925474099.3E+1, "name": "${SECRET}"}`, ERROR_CODES.NOT_IMPLEMENTED, /store a whole number above 9007199254740991/],
        [`{"id": 1e999, "name": "${SECRET}"}`, ERROR_CODES.NOT_IMPLEMENTED, /store a whole number above 9007199254740991/],
        ['{"id": -9007199254740992}', ERROR_CODES.NOT_IMPLEMENTED, /store a whole number/],
        [`{"a": {"name": "${SECRET}"}}`, ERROR_CODES.NOT_IMPLEMENTED, /store a nested value/],
        [`{"a": 1}\n{"a": "${SECRET}"}`, ERROR_CODES.NOT_IMPLEMENTED, /holds values of more than one kind/],
        [new Uint8Array([0x7B, 0xFF, 0x7D]), ERROR_CODES.SOURCE_FAILED, /not valid UTF-8 text/],
        [5, ERROR_CODES.INVALID_ARGUMENT, /must be text, a Uint8Array of bytes, or a stream/],
        [(async function* give() { yield SECRET; })(), ERROR_CODES.INVALID_ARGUMENT, /must give Uint8Array pieces/]
    ];
    for (const [input, definition, pattern] of cases) {
        const error = await failure(() => database.import('t', /** @type {any} */ (input), { format: 'jsonl' }), /** @type {{code: string}} */ (definition), /** @type {RegExp} */ (pattern));
        // The platform's own message quotes the input, so it is not attached either.
        assert.equal(error.cause, undefined);
    }
    const big = await failure(() => database.import('t', '{"id": 1}\n\n{"id": 12345678901234567890}', { format: 'jsonl' }), ERROR_CODES.NOT_IMPLEMENTED);
    assert.match(String(big.suggestion), /Line 3 of the JSON Lines input holds such a number\. Write it as text/);
    // A long number inside a text, a number with a fraction, and the largest exact whole number are fine.
    const fine = await database.import('fine', '{"a": "12345678901234567890 \\" 99999999999999999999", "b": 1e300, "c": 12345678901234567890.5, "d": 9007199254740991, "e": -1}', { format: 'jsonl' });
    assert.deepEqual(fine.schema.map((column) => column.type.name), ['TEXT', 'DOUBLE', 'DOUBLE', 'BIGINT', 'INTEGER']);
    assert.equal(database.querySync('SELECT d FROM fine').toRows()[0].d, 9007199254740991);
    // Negative zero in the text stays negative zero.
    await database.import('zero', '{"z": -0.0}', { format: 'jsonl' });
    assert.ok(Object.is(database.querySync('SELECT z FROM zero').toRows()[0].z, -0));
    // No failed import left a table behind.
    await failure(() => database.querySync('SELECT 1 AS one FROM t'), ERROR_CODES.UNKNOWN_RELATION);
    await failure(() => database.import('t', '{}', /** @type {any} */ ({})), ERROR_CODES.INVALID_ARGUMENT, /needs the option format/);
    await failure(() => database.import('t', '{}', { format: 'jsonl', options: { header: true } }), ERROR_CODES.INVALID_ARGUMENT, /The importer "jsonl" has no option named "header"/);
    await failure(() => database.import('t', '{}', { format: 'jsonl', options: /** @type {any} */ ([1]) }), ERROR_CODES.INVALID_ARGUMENT, /must be an object/);
    await failure(() => database.import(' ', '{}', { format: 'jsonl' }), ERROR_CODES.INVALID_ARGUMENT, /table name/);
});

test('an import keeps to the memory limit and the time limit, and it can be cancelled', async () => {
    const line = `{"id": 1, "name": "${'n'.repeat(90)}"}\n`;
    const small = new Database({ limits: { memoryBytes: 20000 } });
    await failure(() => small.import('t', line.repeat(200), { format: 'jsonl' }), ERROR_CODES.RESOURCE_LIMIT, /The import needs more memory than the limit of 20000 bytes/);
    // A stream is counted piece by piece, so the import stops before the stream ends.
    let given = 0;
    const endless = (async function* give() {
        for (;;) {
            given += 1;
            yield new TextEncoder().encode(line);
        }
    })();
    await failure(() => small.import('t', endless, { format: 'jsonl' }), ERROR_CODES.RESOURCE_LIMIT, /more memory/);
    assert.ok(given < 300, String(given));
    // The stored columns count too: this input fits, and its columns together with it do not.
    const numbers = Array.from({ length: 1500 }, (_, id) => `{"a":${id}}`).join('\n');
    await failure(() => new Database({ limits: { memoryBytes: 2 * numbers.length + 4000 } }).import('t', numbers, { format: 'jsonl' }), ERROR_CODES.RESOURCE_LIMIT, /more memory/);
    assert.equal((await small.import('fits', line, { format: 'jsonl' })).rowCount, 1);

    const stopped = { aborted: true, addEventListener() {}, removeEventListener() {} };
    await failure(() => new Database().import('t', line, { format: 'jsonl', signal: stopped }), ERROR_CODES.CANCELLED, /The import was cancelled/);
    const signal = { aborted: false, addEventListener() {}, removeEventListener() {} };
    const cancelledLater = (async function* give() {
        yield new TextEncoder().encode(line);
        signal.aborted = true;
        yield new TextEncoder().encode(line);
    })();
    await failure(() => new Database().import('t', cancelledLater, { format: 'jsonl', signal }), ERROR_CODES.CANCELLED);
    const slow = new Database({ limits: { timeMs: 1 } });
    const late = (async function* give() {
        await new Promise((resolve) => setTimeout(resolve, 20));
        yield new TextEncoder().encode(line);
    })();
    await failure(() => slow.import('t', late, { format: 'jsonl' }), ERROR_CODES.RESOURCE_LIMIT, /The import ran longer than the time limit of 1 milliseconds/);

    // The rows that the importer parses count too, so many small lines cannot pass the limit unseen.
    await failure(() => new Database({ limits: { memoryBytes: 2000000 } }).import('t', '{}\n'.repeat(250000), { format: 'jsonl' }), ERROR_CODES.RESOURCE_LIMIT, /more memory/);
    // An import can be cancelled while the importer parses. This signal reports a stop from its fourth reading on.
    let readings = 0;
    const duringParse = { get aborted() { readings += 1; return readings > 3; }, addEventListener() {}, removeEventListener() {} };
    await failure(() => new Database().import('t', '{"a": 1}\n'.repeat(20000), { format: 'jsonl', signal: duringParse }), ERROR_CODES.CANCELLED);
    assert.ok(readings < 12, String(readings));
    // Empty pieces of a stream hold no memory, so they cannot pass the limit unseen, and the import still reads what follows them.
    const mostlyEmpty = (async function* give() {
        for (let index = 0; index < 50000; index += 1) {
            yield new Uint8Array(0);
        }
        yield new TextEncoder().encode('{"a": 1}');
    })();
    assert.equal((await new Database({ limits: { memoryBytes: 4096 } }).import('t', mostlyEmpty, { format: 'jsonl' })).rowCount, 1);
    const tinyPieces = (async function* give() {
        for (;;) {
            yield new TextEncoder().encode(' ');
        }
    })();
    await failure(() => new Database({ limits: { memoryBytes: 4096 } }).import('t', tinyPieces, { format: 'jsonl' }), ERROR_CODES.RESOURCE_LIMIT, /more memory/);
    // A stream whose pieces are ready at once still lets a request to cancel arrive.
    const busy = new AbortController();
    setTimeout(() => busy.abort(), 0);
    const ready = (async function* give() {
        for (;;) {
            yield new Uint8Array(0);
        }
    })();
    await failure(() => new Database({ limits: { timeMs: 5000 } }).import('t', ready, { format: 'jsonl', signal: busy.signal }), ERROR_CODES.CANCELLED);
    // The columns that an importer builds for a scan count before they exist. Here each line has a key of its own.
    const sparse = Array.from({ length: 2000 }, (_, index) => `{"k${index}": ${index}}`).join('\n');
    await failure(() => new Database({ limits: { memoryBytes: 512000 } }).import('t', sparse, { format: 'jsonl' }), ERROR_CODES.RESOURCE_LIMIT, /more memory/);
    // A stream whose function for the end of reading cannot be read changes nothing about the import.
    const guarded = {
        [Symbol.asyncIterator]() {
            let given = false;
            const pieces = { next: async () => (given ? { done: true, value: undefined } : ((given = true), { done: false, value: new TextEncoder().encode('{"a": 1}') })) };
            Object.defineProperty(pieces, 'return', { get() { throw new TallykeetError(ERROR_CODES.SOURCE_FAILED, 'synthetic private value'); } });
            return pieces;
        },
    };
    assert.equal((await new Database().import('t', guarded, { format: 'jsonl' })).rowCount, 1);
    // The answer of a stream is read inside the safe boundary, so an error of its properties is not shown.
    for (const property of ['done', 'value']) {
        const answer = { done: false, value: new TextEncoder().encode('{"a": 1}') };
        Object.defineProperty(answer, property, { get() { throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT, SECRET); } });
        const odd = { [Symbol.asyncIterator]: () => ({ next: async () => answer }) };
        const shown = await failure(() => new Database().import('t', odd, { format: 'jsonl' }), ERROR_CODES.SOURCE_FAILED, /The stream that the host gave for the import failed while it was read/);
        assert.ok(!shown.message.includes(SECRET));
    }
    // The same holds for an input whose stream function cannot be read, and for a piece that cannot be inspected.
    const unreadable = {};
    Object.defineProperty(unreadable, Symbol.asyncIterator, { get() { throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT, SECRET); } });
    const opaque = new Proxy({}, { getPrototypeOf() { throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT, SECRET); } });
    for (const odd of [unreadable, { [Symbol.asyncIterator]: () => ({ next: async () => ({ done: false, value: opaque }) }) }]) {
        const shown = await failure(() => new Database().import('t', odd, { format: 'jsonl' }), ERROR_CODES.SOURCE_FAILED, /The stream that the host gave for the import failed while it was read/);
        assert.ok(!shown.message.includes(SECRET));
    }
    // A stream whose next piece never comes is told that nobody reads on when the import is cancelled.
    let ended = 0;
    const silent = { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}), return: async () => { ended += 1; return { done: true, value: undefined }; } }) };
    const halt = new AbortController();
    setTimeout(() => halt.abort(), 5);
    await failure(() => new Database().import('t', silent, { format: 'jsonl', signal: halt.signal }), ERROR_CODES.CANCELLED);
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(ended, 1);
    // A stream that never gives its next piece does not hold the import: a cancel request and the time limit still end it.
    const never = () => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => undefined) }) });
    const stalled = new AbortController();
    setTimeout(() => stalled.abort(), 5);
    const startedAt = Date.now();
    await failure(() => new Database().import('t', /** @type {any} */ (never()), { format: 'jsonl', signal: stalled.signal }), ERROR_CODES.CANCELLED);
    await failure(() => new Database({ limits: { timeMs: 20 } }).import('t', /** @type {any} */ (never()), { format: 'jsonl' }), ERROR_CODES.RESOURCE_LIMIT, /time limit of 20 milliseconds/);
    assert.ok(Date.now() - startedAt < 2000);
    // A time limit above the longest wait of a platform timer still gives the import its time.
    const patient = (async function* give() {
        await new Promise((resolve) => setTimeout(resolve, 30));
        yield new TextEncoder().encode(line);
    })();
    assert.equal((await new Database({ limits: { timeMs: 3000000000 } }).import('t', patient, { format: 'jsonl' })).rowCount, 1);
    // An importer that never answers is closed when the import is cancelled.
    let closedWhileWaiting = 0;
    const waiting = new Database();
    waiting.use(addinWith('waits', () => ({ describe: () => new Promise(() => undefined), scan: async () => ({}), close: async () => { closedWhileWaiting += 1; } })));
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 5);
    await failure(() => waiting.import('t', '', { format: 'waits', signal: stop.signal }), ERROR_CODES.CANCELLED);
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(closedWhileWaiting, 1);
    // A request to cancel that arrives while the importer works stops the import, because the importer pauses at intervals.
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 0);
    const cancelled = new Database();
    await failure(() => cancelled.import('t', '{"a": 1, "b": "text"}\n'.repeat(250000), { format: 'jsonl', signal: controller.signal }), ERROR_CODES.CANCELLED);
    await failure(() => cancelled.querySync('SELECT 1 AS one FROM t'), ERROR_CODES.UNKNOWN_RELATION);
    // An importer of a host can count memory through the same context, and a count that is no number of bytes is refused.
    const counting = new Database({ limits: { memoryBytes: 1000 } });
    counting.use(addinWith('greedy', (input, options, context) => { context.reserve(5000); return sourceOf([], []); }));
    counting.use(addinWith('odd', (input, options, context) => { context.reserve(-1); return sourceOf([], []); }));
    await failure(() => counting.import('t', '', { format: 'greedy' }), ERROR_CODES.RESOURCE_LIMIT, /more memory than the limit of 1000 bytes/);
    await failure(() => counting.import('t', '', { format: 'odd' }), ERROR_CODES.SOURCE_FAILED, /counted an amount of memory that is not a number of bytes/);

    // The stream is code of the host. Its error is not shown, whatever its class, and the stream is told when nobody reads on.
    for (const thrown of [new Error(SECRET), new TallykeetError(ERROR_CODES.RESOURCE_LIMIT, SECRET)]) {
        const failing = (async function* give() {
            yield new TextEncoder().encode(line);
            throw thrown;
        })();
        const error = await failure(() => new Database().import('t', failing, { format: 'jsonl' }), ERROR_CODES.SOURCE_FAILED, /The stream that the host gave for the import failed while it was read/);
        assert.equal(error.cause, thrown);
    }
    let returned = 0;
    const watched = { [Symbol.asyncIterator]: () => ({ next: async () => ({ done: false, value: new TextEncoder().encode(line) }), return: async () => { returned += 1; return { done: true, value: undefined }; } }) };
    await failure(() => small.import('t', /** @type {any} */ (watched), { format: 'jsonl' }), ERROR_CODES.RESOURCE_LIMIT, /more memory/);
    assert.equal(returned, 1);
});

/* ### What an importer returns ### */

test('an importer that returns something other than its schema says is an error that names the add-in', async () => {
    const schema = [{ name: 'n', type: INTEGER, nullable: false }];
    const text = (/** @type {Array<unknown>} */ values) => ({ type: TEXT, storage: 'strings', length: values.length, values, validity: null });
    const textSchema = [{ name: 's', type: TEXT, nullable: false }];
    /** @type {Array<[string, () => any, RegExp]>} */
    const cases = [
        // Acceptance example A01 of the specification: a column shorter than its batch.
        ['short', () => sourceOf(schema, [{ length: 3, columns: [integers([1, 2])] }]), /returned a column "n" with another number of rows than its batch, which has 3/],
        ['fewer', () => sourceOf(schema, [{ length: 1, columns: [] }]), /does not have a row count and exactly the 1 columns of its schema/],
        ['nobatch', () => sourceOf(schema, [null]), /does not have a row count/],
        ['type', () => sourceOf(schema, [{ length: 1, columns: [text(['x'])] }]), /a column "n" that does not have the type INTEGER of its schema/],
        ['array', () => sourceOf(schema, [{ length: 1, columns: [{ ...integers([1]), values: [1] }] }]), /whose values are not in the kind of array that the type INTEGER needs/],
        ['nottext', () => sourceOf(textSchema, [{ length: 2, columns: [text(['x', 5])] }]), /a column "s" of the type TEXT with a value that is not text/],
        ['null', () => sourceOf(schema, [{ length: 2, columns: [{ ...integers([1, 2]), validity: Uint8Array.of(1) }] }]), /with a NULL, although its schema says that the column has none/],
        ['bitmap', () => sourceOf(schema, [{ length: 9, columns: [{ ...integers([1, 2, 3, 4, 5, 6, 7, 8, 9]), validity: Uint8Array.of(255) }] }]), /whose list of NULL rows is not a Uint8Array with one bit for each row/],
        ['boolean', () => sourceOf([{ name: 'b', type: { name: 'BOOLEAN' }, nullable: false }], [{ length: 1, columns: [{ type: { name: 'BOOLEAN' }, length: 1, values: Uint8Array.of(7), validity: null }] }]), /of the type BOOLEAN with a value other than 0 and 1/],
        ['bigint', () => sourceOf([{ name: 'b', type: { name: 'BIGINT' }, nullable: false }], [{ length: 1, columns: [{ type: { name: 'BIGINT' }, length: 1, values: Float64Array.of(1.5), validity: null }] }]), /of the type BIGINT with a value that is not a whole number/],
        ['huge', () => sourceOf([], [{ length: 2000000, columns: [] }]), /returned a batch with more than 1048576 rows/],
        ['twice', () => sourceOf([...schema, ...schema], []), /two columns with one name/],
        ['date', () => sourceOf([{ name: 'd', type: { name: 'INTERVAL' }, nullable: true }], []), /stated a type for the column "d" that the engine cannot store yet/],
        ['day', () => sourceOf([{ name: 'd', type: { name: 'DATE' }, nullable: false }], [{ length: 1, columns: [{ type: { name: 'DATE' }, length: 1, values: Int32Array.of(2932897), validity: null }] }]), /of the type DATE with a value that names no date or time in the years 1 to 9999/],
        ['clock', () => sourceOf([{ name: 'd', type: { name: 'TIME' }, nullable: false }], [{ length: 1, columns: [{ type: { name: 'TIME' }, length: 1, values: Float64Array.of(86400000000), validity: null }] }]), /of the type TIME with a value/],
        ['moment', () => sourceOf([{ name: 'd', type: { name: 'TIMESTAMP' }, nullable: false }], [{ length: 1, columns: [{ type: { name: 'TIMESTAMP' }, length: 1, values: Float64Array.of(NaN), validity: null }] }]), /of the type TIMESTAMP with a value/],
        ['digits', () => sourceOf([{ name: 'd', type: { name: 'TIMESTAMP' }, nullable: false }], [{ length: 1, columns: [{ type: { name: 'TIMESTAMP' }, length: 1, values: Float64Array.of(2 ** 53 - 1), validity: null }] }]), /or one that the engine cannot keep exactly/],
        ['noschema', () => ({ describe: async () => SECRET, scan: async () => ({}) }), /stated no list of columns/],
        ['nosource', () => SECRET, /returned no source/],
        // A property of an importer's object can be a getter that throws.
        ['getter', () => ({ describe: async () => ({ get schema() { throw new Error(SECRET); } }), scan: async () => ({}) }), /failed while it worked/],
        ['getter2', () => ({ get describe() { throw new TallykeetError(ERROR_CODES.SOURCE_FAILED, SECRET); }, scan: async () => ({}) }), /failed while it worked/],
        ['getter3', () => ({ describe: async () => ({ schema }), scan: async () => ({ batches: (async function* give() { yield { length: 1, columns: [{ type: INTEGER, length: 1, get values() { throw new Error(SECRET); }, validity: null }] }; })() }), get close() { throw new Error(SECRET); } }), /failed while it read its input/],
        ['noscan', () => ({ describe: async () => ({ schema }), scan: async () => SECRET }), /returned no batches from its scan function/],
        ['throws', () => { throw new Error(SECRET); }, /The importer "throws" of the add-in "test-throws" failed while it opened its input/],
        ['later', () => ({ describe: async () => ({ schema }), scan: async () => ({ batches: (async function* give() { yield { length: 1, columns: [integers([1])] }; throw new TallykeetError(ERROR_CODES.SOURCE_FAILED, SECRET); })() }) }), /failed while it read its input/]
    ];
    const database = new Database();
    for (const [format, open, pattern] of cases) {
        database.use(addinWith(format, open));
        const error = await failure(() => database.import('t', '', { format }), ERROR_CODES.SOURCE_FAILED, pattern);
        assert.match(error.message, new RegExp(`^The importer "${format}" of the add-in "test-${format}" `));
    }
    await failure(() => database.querySync('SELECT 1 AS one FROM t'), ERROR_CODES.UNKNOWN_RELATION);
});

test('an import that fails in the middle ends the batches of the importer and then closes its source', async () => {
    /** @type {Array<string>} */
    const steps = [];
    const batches = { [Symbol.asyncIterator]: () => ({ next: async () => { steps.push('next'); return { done: false, value: null }; }, return: async () => { steps.push('return'); throw new Error(SECRET); } }) };
    const database = new Database();
    database.use(addinWith('a', () => ({ describe: async () => ({ schema: [{ name: 'n', type: { name: 'INTEGER' }, nullable: false }] }), scan: async () => ({ batches }), close: async () => { steps.push('close'); } })));
    await failure(() => database.import('t', '', { format: 'a' }), ERROR_CODES.SOURCE_FAILED, /does not have a row count/);
    assert.deepEqual(steps, ['next', 'return', 'close']);
});

test('the engine keeps its own copy of imported columns, splits a large batch, and closes the source', async () => {
    const values = Int32Array.from({ length: 5000 }, (_, index) => index);
    const names = Array.from({ length: 5000 }, (_, index) => `n${index}`);
    const validity = new Uint8Array(625).fill(255);
    validity[0] = 0b11111110;
    let closed = 0;
    /** @type {Record<string, unknown>} */
    let seenOptions = {};
    const hostOptions = { sheet: 'one' };
    const database = new Database();
    database.use(addinWith('columns', (input, options) => {
        seenOptions = options;
        options.sheet = 'changed';
        return {
            ...sourceOf([{ name: 'n', type: INTEGER, nullable: true }, { name: 's', type: TEXT, nullable: false }],
                [{ length: 5000, columns: [{ type: INTEGER, length: 5000, values, validity, extra: SECRET }, { type: TEXT, length: 5000, values: names, validity: null }] }]),
            close: async () => { closed += 1; throw new Error(SECRET); }
        };
    }));
    assert.equal((await database.import('t', '', { format: 'columns', options: hostOptions })).rowCount, 5000);
    assert.equal(closed, 1);
    assert.deepEqual([seenOptions.sheet, hostOptions.sheet], ['changed', 'one']);
    // The importer changes its arrays afterward, and the table does not change.
    values.fill(-1);
    names.fill(SECRET);
    validity.fill(0);
    const result = database.querySync('SELECT COUNT(*) AS rows, COUNT(n) AS filled, SUM(n) AS total, MIN(s) AS low, MAX(s) AS high FROM t').toRows();
    assert.deepEqual(result, [{ rows: 5000, filled: 4999, total: 12497500, low: 'n0', high: 'n999' }]);
    assert.deepEqual(database.querySync('SELECT n, s FROM t ORDER BY s LIMIT 2').toRows(), [{ n: null, s: 'n0' }, { n: 1, s: 'n1' }]);
    // The engine reads the name and the open function of an importer once, when it is installed. A later change does not count.
    const changing = { name: 'steady', open: () => sourceOf([], []) };
    database.use({ name: 'test-steady', version: '1', apiVersion: ADDIN_INTERFACE_VERSION, needs: [], install: (registry) => registry.importer(changing) });
    Object.defineProperty(changing, 'name', { get() { throw new Error(SECRET); } });
    Object.defineProperty(changing, 'open', { get() { throw new Error(SECRET); } });
    assert.equal((await database.import('steady', '', { format: 'steady' })).rowCount, 0);
    // A Buffer of Node.js is a Uint8Array whose slice method shares memory. The engine still gets its own copy.
    const flags = Buffer.from([1, 0, 1]);
    const marks = Buffer.from([0b111]);
    database.use(addinWith('buffers', () => sourceOf([{ name: 'b', type: { name: 'BOOLEAN' }, nullable: true }], [{ length: 3, columns: [{ type: { name: 'BOOLEAN' }, length: 3, values: flags, validity: marks }] }])));
    await database.import('flags', '', { format: 'buffers' });
    flags.fill(0);
    marks.fill(0);
    assert.deepEqual(database.querySync('SELECT b FROM flags').toRows(), [{ b: true }, { b: false }, { b: true }]);
    // The slot of a NULL row may hold anything, and nothing of it reaches the table.
    database.use(addinWith('slots', () => sourceOf([{ name: 's', type: TEXT, nullable: true }, { name: 'n', type: INTEGER, nullable: true }],
        [{ length: 3, columns: [{ type: TEXT, length: 3, values: ['ok', undefined, { secret: SECRET }], validity: Uint8Array.of(0b001) }, { type: INTEGER, length: 3, values: Int32Array.of(7, 8, 9), validity: Uint8Array.of(0b101) }] }])));
    assert.equal((await database.import('slots', '', { format: 'slots' })).rowCount, 3);
    assert.deepEqual(database.querySync("SELECT s, n, COALESCE(s, 'none') AS t, COALESCE(n, 0) AS m FROM slots").toRows(),
        [{ s: 'ok', n: 7, t: 'ok', m: 7 }, { s: null, n: null, t: 'none', m: 0 }, { s: null, n: 9, t: 'none', m: 9 }]);
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n FROM slots WHERE s IS NULL').toRows(), [{ n: 2 }]);
    // A statement counts the stored columns that it reads toward its memory limit.
    const tight = new Database({ limits: { memoryBytes: 301000 } });
    tight.use(addinWith('columns', () => sourceOf([{ name: 'n', type: INTEGER, nullable: false }, { name: 's', type: TEXT, nullable: false }],
        [{ length: 5000, columns: [integers(Array.from({ length: 5000 }, (_, index) => index)), { type: TEXT, length: 5000, values: Array.from({ length: 5000 }, () => 'x'.repeat(20)), validity: null }] }])));
    await tight.import('t', '', { format: 'columns' });
    assert.equal(tight.querySync('SELECT SUM(n) AS total FROM t').toRows()[0].total, 12497500);
    await failure(() => tight.querySync('SELECT s FROM t ORDER BY s'), ERROR_CODES.RESOURCE_LIMIT);

    // Batches without columns still count, so an importer cannot give rows without end for nothing.
    const rowsOnly = new Database({ limits: { memoryBytes: 100000 } });
    rowsOnly.use(addinWith('rows', () => ({ describe: async () => ({ schema: [] }), scan: async () => ({ batches: (async function* give() { for (;;) { yield { length: 1000000, columns: [] }; } })() }) })));
    await failure(() => rowsOnly.import('t', '', { format: 'rows' }), ERROR_CODES.RESOURCE_LIMIT, /more memory/);
    // A column of the type NULL can be NULL, whatever its importer says, and a table without columns keeps its rows.
    const odd = new Database();
    odd.use(addinWith('nulls', () => sourceOf([{ name: 'u', type: { name: 'NULL' }, nullable: false }], [{ length: 2, columns: [{ type: { name: 'NULL' }, length: 2, values: new Uint8Array(2), validity: null }] }])));
    odd.use(addinWith('bare', () => sourceOf([], [{ length: 3000, columns: [] }])));
    assert.deepEqual((await odd.import('n', '', { format: 'nulls' })).schema.map((column) => column.nullable), [true]);
    assert.deepEqual(odd.querySync('SELECT u, COALESCE(u, 1) AS v FROM n').toRows(), [{ u: null, v: 1 }, { u: null, v: 1 }]);
    assert.equal((await odd.import('b', '', { format: 'bare' })).rowCount, 3000);
    assert.deepEqual(odd.querySync('SELECT COUNT(*) AS n FROM b').toRows(), [{ n: 3000 }]);
});
