// This file is part of Tallykeet
// tests/engine/table-functions.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests table functions in FROM: their syntax, the checks of the rows that a host returns, the limits, and GENERATE_SERIES.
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
import { Database, ERROR_CODES, LINEAGE_KINDS, LINEAGE_ROLES, TallykeetError } from '../../src/index.js';
import { BATCH_ROWS } from '../../src/exec/vectors.js';

// A text that stands for a data value. No message of an error may hold it.
const SECRET = 'participant-0001';

/**
 * Runs code that has to fail with a safe error of the engine.
 * @param {() => unknown} work
 * @param {{code: string}} definition
 * @param {RegExp} [pattern] What the message says.
 * @returns {TallykeetError}
 */
function failure(work, definition, pattern) {
    try {
        work();
    } catch (error) {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, definition.code, error.message);
        assert.ok(!`${error.message} ${error.suggestion}`.includes(SECRET), error.message);
        if (pattern !== undefined) {
            assert.match(error.message, pattern);
        }
        return error;
    }
    return assert.fail(`The call did not fail with ${definition.code}.`);
}

/**
 * Creates a database with one table function named ROWS_OF, which has the columns id INTEGER and title TEXT.
 * @param {(...values: Array<any>) => any} implementation
 * @param {object} [changes] Parts of the signature to replace.
 * @param {import('../../src/database.js').DatabaseOptions} [options]
 * @returns {Database}
 */
function databaseWith(implementation, changes = {}, options = {}) {
    const database = new Database(options);
    database.registerTableFunction('Rows_Of', { args: [], columns: [{ name: 'id', type: 'INTEGER' }, { name: 'title', type: 'TEXT' }], ...changes }, implementation);
    return database;
}

/* ### Syntax and names ### */

test('the rows of a table function have the names that the statement gives them', () => {
    const database = databaseWith(() => [{ id: 1, title: 'a' }, { id: 2 }]);
    const all = [{ id: 1, title: 'a' }, { id: 2, title: null }];
    assert.deepEqual(database.querySync('SELECT * FROM rows_of()').toRows(), all);
    assert.deepEqual(database.querySync('SELECT rows_of.id, ROWS_OF.title FROM Rows_Of()').toRows(), all);
    assert.deepEqual(database.querySync('SELECT r.id, title FROM rows_of() AS r').toRows(), all);
    assert.deepEqual(database.querySync('SELECT r.a, r.b FROM rows_of() r (a, b)').toRows(), [{ a: 1, b: 'a' }, { a: 2, b: null }]);
    assert.deepEqual(database.querySync('SELECT r.* FROM rows_of() AS r (a, "Title Two") WHERE a = 2').toRows(), [{ a: 2, 'Title Two': null }]);
    failure(() => database.querySync('SELECT id FROM rows_of() AS r (a, b)'), ERROR_CODES.UNKNOWN_COLUMN, /The function ROWS_OF has no column named "id"/);
    failure(() => database.querySync('SELECT rows_of.id FROM rows_of() AS r'), ERROR_CODES.UNKNOWN_RELATION);
    failure(() => database.querySync('SELECT a FROM rows_of() AS r (a)'), ERROR_CODES.PARSE_ERROR, /The function returns 2 columns, and the list after its name has 1 name\./);
    failure(() => database.querySync('SELECT a FROM rows_of() AS r (a, a)'), ERROR_CODES.PARSE_ERROR, /the name "a" twice/);
    failure(() => database.querySync('SELECT * FROM rows_of(), rows_of()'), ERROR_CODES.PARSE_ERROR, /calls two tables/);
    failure(() => database.querySync('SELECT * FROM rows_of('), ERROR_CODES.PARSE_ERROR);
    failure(() => database.querySync('SELECT * FROM rows_of(1,)'), ERROR_CODES.PARSE_ERROR);
    // A table and a function can share a name, because only a call has parentheses.
    database.register('rows_of', [{ z: 9 }]);
    assert.deepEqual(database.querySync('SELECT z, id FROM rows_of AS t CROSS JOIN rows_of() AS f WHERE id = 1').toRows(), [{ z: 9, id: 1 }]);
});

test('an argument is a constant or a parameter, and never a column', () => {
    /** @type {Array<Array<unknown>>} */
    const calls = [];
    const database = databaseWith((...values) => { calls.push(values); return []; }, { args: ['INTEGER', 'DATE', 'BOOLEAN'] });
    database.registerFunction('TWICE', { args: ['INTEGER'], returns: 'INTEGER' }, (/** @type {number} */ value) => 2 * value);
    database.register('t', [{ a: 1 }]);
    database.querySync("SELECT * FROM rows_of(TWICE(?) + 1, DATE '2026-12-31' - 1, 1 < 2)", [5]);
    assert.deepEqual(calls, [[11, '2026-12-30', true]]);
    // Preparing a statement calls nothing, and neither does a NULL argument, which gives no rows.
    database.describe("SELECT * FROM rows_of(1, DATE '2026-12-31', TRUE)");
    database.explain("SELECT * FROM rows_of(1, DATE '2026-12-31', TRUE)");
    assert.equal(database.querySync('SELECT * FROM rows_of(NULL, NULL, NULL)').rowCount, 0);
    assert.equal(calls.length, 1);
    failure(() => database.querySync("SELECT * FROM t, rows_of(a, DATE '2026-12-31', TRUE)"), ERROR_CODES.NOT_IMPLEMENTED, /pass a column to a table function/);
    failure(() => database.querySync("SELECT * FROM t CROSS JOIN rows_of(1 + t.a, DATE '2026-12-31', TRUE)"), ERROR_CODES.NOT_IMPLEMENTED, /pass a column to a table function/);
    failure(() => database.querySync("SELECT 1 AS a FROM rows_of(COUNT(*), DATE '2026-12-31', TRUE)"), ERROR_CODES.GROUPING_ERROR, /cannot be used in FROM/);
    failure(() => database.querySync('SELECT * FROM rows_of(*)'), ERROR_CODES.PARSE_ERROR);
    failure(() => database.querySync(`SELECT * FROM rows_of('${SECRET}', '2026-12-31', TRUE)`), ERROR_CODES.TYPE_MISMATCH, /ROWS_OF does not take \(TEXT, TEXT, BOOLEAN\)/);
    failure(() => database.querySync('SELECT * FROM rows_of(1)'), ERROR_CODES.TYPE_MISMATCH);
    // A date becomes midnight in the time zone of the session when the function takes an instant.
    const moments = databaseWith((...values) => { calls.push(values); return []; }, { args: ['TIMESTAMP WITH TIME ZONE', 'DOUBLE'] }, { timeZone: 'America/Detroit' });
    moments.querySync("SELECT * FROM rows_of(DATE '2026-01-02', 3)");
    assert.deepEqual(calls[1], [new Date('2026-01-02T05:00:00Z'), 3]);
    const asking = databaseWith((value) => [{ id: value === null ? 0 : 1 }], { args: ['INTEGER'], onNull: 'call' });
    assert.deepEqual(asking.querySync('SELECT id FROM rows_of(NULL)').toRows(), [{ id: 0 }]);
});

test('only a table function can stand in FROM, and it can stand nowhere else', () => {
    const database = databaseWith(() => []);
    assert.match(String(failure(() => database.querySync('SELECT * FROM row_of()'), ERROR_CODES.UNKNOWN_FUNCTION, /no table function named "row_of"/).suggestion), /Did you mean "ROWS_OF"/);
    for (const call of ['UPPER(1)', 'COUNT(1)']) {
        assert.match(String(failure(() => database.querySync(`SELECT * FROM ${call}`), ERROR_CODES.UNKNOWN_FUNCTION).suggestion), /gives one value and no rows/);
    }
    failure(() => database.querySync('SELECT * FROM COALESCE(1)'), ERROR_CODES.UNKNOWN_FUNCTION);
    failure(() => database.querySync('SELECT rows_of() AS a'), ERROR_CODES.NOT_IMPLEMENTED, /call the table function ROWS_OF here/);
});

test('the plan, the description, and the lineage name the function', () => {
    const database = databaseWith(() => []);
    database.register('t', [{ a: 1 }]);
    const sql = 'SELECT UPPER(q.b) AS c, a FROM (SELECT title AS b, id FROM rows_of()) AS q JOIN t ON t.a = q.id AND a <> 54321';
    assert.equal(database.explain(sql).text, [
        'Project: 2 columns',
        '  Join: INNER, 1 equal key, a condition for each pair',
        '    Subquery: "q"',
        '      Project: 2 columns',
        '        Table function: ROWS_OF, columns "id", "title"',
        '    Scan: "t", column "a"'
    ].join('\n'));
    const { columns, relations } = database.describe(sql);
    // The function is no relation that a host could load.
    assert.deepEqual(relations, ['t']);
    const [edge] = columns[0].lineage;
    assert.deepEqual([edge.sourceRelation, edge.sourceColumn, edge.role, edge.kind, edge.hop, edge.via], ['ROWS_OF', 'title', LINEAGE_ROLES.VALUE, LINEAGE_KINDS.OPAQUE, 2, ['q']]);
    const typeOf = (/** @type {string} */ call) => database.describe(`SELECT value AS v FROM ${call}`).columns.map((column) => [column.type.name, column.nullable]);
    assert.deepEqual(typeOf('GENERATE_SERIES(1, 2)'), [['INTEGER', false]]);
    assert.deepEqual(typeOf('GENERATE_SERIES(1, 5000000000)'), [['BIGINT', false]]);
    assert.equal(database.explain('SELECT COUNT(*) AS n FROM GENERATE_SERIES(12345, 54321) AS g (day)').text, 'Project: 1 column\n  Aggregate: 0 keys, COUNT\n    Table function: GENERATE_SERIES, column "day"');
});

/* ### Rows of the host ### */

test('the rows come from an array, a generator, or an iterator, through both drivers', async () => {
    const rows = Array.from({ length: BATCH_ROWS + 5 }, (_, index) => ({ title: index % 3 === 0 ? null : `t${index}`, id: index }));
    const expected = rows.map(({ id, title }) => ({ id, title }));
    const sources = [
        () => rows,
        () => new Set(rows),
        function* give() { yield* rows; },
        () => { let index = -1; return { [Symbol.iterator]: () => ({ next() { index += 1; return { done: index >= rows.length, value: rows[index] }; } }) }; }
    ];
    for (const source of sources) {
        assert.deepEqual(databaseWith(source).querySync('SELECT * FROM rows_of()').toRows(), expected);
        assert.deepEqual((await databaseWith(source).query('SELECT * FROM rows_of()')).toRows(), expected);
    }
    // A number of rows that ends exactly at a batch, and none.
    assert.equal(databaseWith(() => rows.slice(0, BATCH_ROWS)).querySync('SELECT * FROM rows_of()').rowCount, BATCH_ROWS);
    assert.deepEqual(databaseWith(() => []).querySync('SELECT COUNT(*) AS n, MAX(id) AS top FROM rows_of()').toRows(), [{ n: 0, top: null }]);
});

test('every type is read in the form that a result has, and a hostile key name is a column like any other', () => {
    const names = ['__proto__', 'constructor', 'b', 'i', 'g', 'x', 'd', 'c', 's', 'z'];
    const types = ['TEXT', 'TEXT', 'BOOLEAN', 'INTEGER', 'BIGINT', 'DOUBLE', 'DATE', 'TIME', 'TIMESTAMP', 'TIMESTAMP WITH TIME ZONE'];
    const values = ['p', 'q', false, -5, 5000000000, NaN, '2026-12-31', '14:30:00', '2026-12-31 14:30:00', new Date(5)];
    // Object.fromEntries defines own keys, also for "__proto__".
    const row = Object.fromEntries(names.map((name, index) => [name, values[index]]));
    const bare = Object.assign(Object.create(null), { i: 7n });
    const database = databaseWith(() => [row, bare], { columns: names.map((name, index) => ({ name, type: types[index] })) });
    const result = database.querySync('SELECT "__proto__" AS a, "constructor" AS k, b, i, g, x, d, c, s, z FROM rows_of()').toRows();
    assert.deepEqual(result.map((entry) => Object.values(entry)), [values, [null, null, null, 7, null, null, null, null, null, null]]);
});

test('a row or an answer that does not fit the signature ends the statement', async () => {
    const hostile = new Proxy({}, { ownKeys() { throw new Error(SECRET); } });
    /** @type {Array<[() => unknown, {code: string}, RegExp]>} */
    const cases = [
        [() => [{ id: SECRET }], ERROR_CODES.FUNCTION_FAILED, /The function ROWS_OF returned a value in the column "id" that does not fit its declared type INTEGER/],
        [() => [{ id: NaN }], ERROR_CODES.FUNCTION_FAILED, /in the column "id"/],
        [() => [{ id: 1, title: 5 }], ERROR_CODES.FUNCTION_FAILED, /in the column "title" that does not fit its declared type TEXT/],
        [() => [{ id: Promise.reject(new Error(SECRET)) }], ERROR_CODES.FUNCTION_FAILED, /returned a promise/],
        [() => [{ id: 1, [SECRET]: 2 }], ERROR_CODES.FUNCTION_FAILED, /a key that is not one of its declared columns/],
        [() => [[1, 'a']], ERROR_CODES.FUNCTION_FAILED, /a row that is not a plain object/],
        [() => [null], ERROR_CODES.FUNCTION_FAILED, /not a plain object/],
        [() => [new Map()], ERROR_CODES.FUNCTION_FAILED, /not a plain object/],
        [() => SECRET, ERROR_CODES.FUNCTION_FAILED, /returned no rows/],
        [() => undefined, ERROR_CODES.FUNCTION_FAILED, /returned no rows/],
        [() => [hostile], ERROR_CODES.FUNCTION_FAILED, /threw an error/],
        [() => [{ get id() { throw new Error(SECRET); } }], ERROR_CODES.FUNCTION_FAILED, /threw an error/],
        [() => { throw new TallykeetError(ERROR_CODES.CANCELLED, SECRET); }, ERROR_CODES.FUNCTION_FAILED, /The function ROWS_OF threw an error/],
        [function* give() { yield { id: 1 }; throw new Error(SECRET); }, ERROR_CODES.FUNCTION_FAILED, /threw an error/],
        [() => ({ [Symbol.iterator]: () => ({ next: () => null }) }), ERROR_CODES.FUNCTION_FAILED, /threw an error/],
        // These answers are a part of the design that is not built.
        [() => ({ id: [1, 2], title: ['a', 'b'] }), ERROR_CODES.NOT_IMPLEMENTED, /anything but an array or an iterator/],
        [async () => { throw new Error(SECRET); }, ERROR_CODES.NOT_IMPLEMENTED, /anything but an array or an iterator/],
        [async function* give() { yield { id: 1 }; }, ERROR_CODES.NOT_IMPLEMENTED, /anything but an array or an iterator/]
    ];
    for (const [implementation, definition, pattern] of cases) {
        const database = databaseWith(implementation);
        failure(() => database.querySync('SELECT * FROM rows_of()'), definition, pattern);
        // A column is checked also when the statement does not use it.
        failure(() => database.querySync('SELECT COUNT(*) AS n FROM rows_of()'), definition, pattern);
        await assert.rejects(database.query('SELECT * FROM rows_of()'), (error) => error instanceof TallykeetError && error.code === definition.code);
    }
    const strict = { columns: [{ name: 'id', type: 'INTEGER', nullable: false }] };
    failure(() => databaseWith(() => [{ id: null }], strict).querySync('SELECT * FROM rows_of()'), ERROR_CODES.FUNCTION_FAILED, /without a value in the column "id"/);
    failure(() => databaseWith(() => [{}], strict).querySync('SELECT * FROM rows_of()'), ERROR_CODES.FUNCTION_FAILED, /without a value in the column "id"/);
    // A rejected promise that nobody handles would fail this test while it waits.
    await new Promise((resolve) => { setTimeout(resolve, 5); });
});

test('the signature of a table function is checked', () => {
    /** @type {Array<[any, {code: string}, RegExp]>} */
    const cases = [
        [undefined, ERROR_CODES.INVALID_ARGUMENT, /needs the list columns/],
        [[], ERROR_CODES.INVALID_ARGUMENT, /at least one column/],
        [[null], ERROR_CODES.INVALID_ARGUMENT, /Column 1 .* needs a name/],
        [[{ name: 'a', type: 'TEXT' }, { name: 'a', type: 'TEXT' }], ERROR_CODES.INVALID_ARGUMENT, /Column 2 .* no other column has/],
        [[{ name: 'a', type: SECRET }], ERROR_CODES.INVALID_ARGUMENT, /Column 1 .* needs the name of an SQL type/],
        [[{ name: 'a', type: 'TEXT', nullable: 1 }], ERROR_CODES.INVALID_ARGUMENT, /The key nullable of column 1/],
        [[{ name: 'a', type: 'LIST' }], ERROR_CODES.NOT_IMPLEMENTED, /the type LIST/]
    ];
    for (const [columns, definition, pattern] of cases) {
        failure(() => databaseWith(() => [], { columns }), definition, pattern);
    }
    failure(() => databaseWith(() => [], { returns: 'TEXT' }), ERROR_CODES.INVALID_ARGUMENT, /has a key/);
});

/* ### Closing and limits ### */

/**
 * Creates an iterable without an end that records how it is used.
 * @param {{next?: () => void, end?: () => unknown}} [hooks]
 * @returns {{rows: () => Iterable<{id: number}>, log: {read: number, closed: number}}}
 */
function endless(hooks = {}) {
    const log = { read: 0, closed: 0 };
    return {
        log,
        rows: () => ({
            [Symbol.iterator]: () => ({
                next() { log.read += 1; hooks.next?.(); return { done: false, value: { id: log.read } }; },
                return() { log.closed += 1; return /** @type {any} */ (hooks.end === undefined ? { done: true, value: undefined } : hooks.end()); }
            })
        })
    };
}

test('the iterator is closed once when the statement needs no more rows, fails, or is cancelled', async () => {
    const enough = endless();
    const database = databaseWith(enough.rows);
    assert.deepEqual(database.querySync('SELECT id FROM rows_of() LIMIT 2').toRows(), [{ id: 1 }, { id: 2 }]);
    assert.deepEqual(enough.log, { read: BATCH_ROWS, closed: 1 });
    assert.equal((await database.query('SELECT id FROM rows_of() LIMIT 2')).rowCount, 2);
    assert.equal(enough.log.closed, 2);
    // A statement that needs no row does not call the function.
    database.querySync('SELECT id FROM rows_of() LIMIT 0');
    assert.deepEqual(enough.log, { read: 2 * BATCH_ROWS, closed: 2 });

    // An error behind the operator closes the iterator, and so does a row that does not fit or that cannot be read.
    for (const row of [{ get n() { throw new Error('bad'); } }, new Proxy({}, { ownKeys() { throw new Error('bad'); } })]) {
        let ended = 0;
        const unreadable = new Database();
        unreadable.registerTableFunction('BROKEN', { args: [], columns: [{ name: 'n', type: 'INTEGER' }] }, function* broken() {
            try {
                yield row;
            } finally {
                ended += 1;
            }
        });
        assert.throws(() => unreadable.querySync('SELECT n FROM BROKEN() AS b'), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.FUNCTION_FAILED.code);
        assert.equal(ended, 1);
    }
    const beside = endless();
    failure(() => databaseWith(beside.rows).querySync('SELECT 2147483647 + id AS a FROM rows_of()'), ERROR_CODES.NUMERIC_OVERFLOW);
    assert.equal(beside.log.closed, 1);
    const wrong = endless();
    failure(() => databaseWith(wrong.rows, { columns: [{ name: 'id', type: 'TEXT' }] }).querySync('SELECT id FROM rows_of()'), ERROR_CODES.FUNCTION_FAILED);
    assert.deepEqual(wrong.log, { read: 1, closed: 1 });

    // An iterator that threw is not closed, as in a loop of JavaScript.
    const breaks = endless({ next() { throw new Error(SECRET); } });
    failure(() => databaseWith(breaks.rows).querySync('SELECT id FROM rows_of()'), ERROR_CODES.FUNCTION_FAILED);
    assert.equal(breaks.log.closed, 0);

    // A failure to close changes nothing about the result.
    for (const end of [() => { throw new Error(SECRET); }, () => Promise.reject(new Error(SECRET)), () => null]) {
        assert.equal(databaseWith(endless({ end }).rows).querySync('SELECT id FROM rows_of() LIMIT 1').rowCount, 1);
    }

    const controller = new AbortController();
    /** @type {ReturnType<typeof endless>} */
    const stopped = endless({ next() { if (stopped.log.read === 10) { controller.abort(); } } });
    failure(() => databaseWith(stopped.rows).querySync('SELECT COUNT(*) AS n FROM rows_of()', undefined, { signal: controller.signal }), ERROR_CODES.CANCELLED);
    assert.deepEqual(stopped.log, { read: 10, closed: 1 });
    // A request to cancel also arrives during a pause of the asynchronous driver.
    const later = new AbortController();
    setTimeout(() => later.abort(), 20);
    const running = endless();
    await assert.rejects(databaseWith(running.rows).query('SELECT COUNT(*) AS n FROM rows_of()', undefined, { signal: later.signal }), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.CANCELLED.code);
    assert.equal(running.log.closed, 1);
});

test('the memory limit and the time limit stop a function that gives too much or takes too long', async () => {
    const wide = endless();
    const large = databaseWith(function* give() { for (const { id } of wide.rows()) { yield { id, title: 'x'.repeat(50000) }; } }, {}, { limits: { memoryBytes: 1000000 } });
    failure(() => large.querySync('SELECT COUNT(*) AS n FROM rows_of()'), ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit/);
    // The text counts as it arrives, so a few rows already pass the limit.
    assert.ok(wide.log.read < 15 && wide.log.closed === 1, JSON.stringify(wide.log));
    // Rows that the statement does not keep give their memory back.
    const steady = databaseWith(() => Array.from({ length: 100000 }, (_, id) => ({ id })), {}, { limits: { memoryBytes: 1000000 } });
    assert.deepEqual(steady.querySync('SELECT COUNT(*) AS n FROM rows_of()').toRows(), [{ n: 100000 }]);
    failure(() => steady.querySync('SELECT id, id + 1 AS next FROM rows_of()'), ERROR_CODES.RESOURCE_LIMIT);

    const slow = endless({ next() { const end = Date.now() + 4; while (Date.now() < end) { /* Work that takes time. */ } } });
    const impatient = databaseWith(slow.rows, {}, { limits: { timeMs: 40 } });
    failure(() => impatient.querySync('SELECT COUNT(*) AS n FROM rows_of()'), ERROR_CODES.RESOURCE_LIMIT, /time limit/);
    assert.ok(slow.log.read < 50 && slow.log.closed === 1, JSON.stringify(slow.log));
    await assert.rejects(impatient.query('SELECT COUNT(*) AS n FROM rows_of()'), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.RESOURCE_LIMIT.code);
    failure(() => new Database({ limits: { timeMs: 40 } }).querySync('SELECT COUNT(*) AS n FROM GENERATE_SERIES(1, 9007199254740991)'), ERROR_CODES.RESOURCE_LIMIT, /time limit/);
});

test('a table function cannot use the database while a statement reads its rows', () => {
    /** @type {Database} */
    const database = databaseWith(function* give() { yield { id: database.querySync('SELECT 1 AS a').rowCount }; });
    const error = failure(() => database.querySync('SELECT id FROM rows_of()'), ERROR_CODES.FUNCTION_FAILED);
    assert.match(String(error.cause), /The function ROWS_OF called the Database/);
    assert.equal(database.querySync('SELECT 1 AS a').rowCount, 1);
});

/* ### GENERATE_SERIES ### */

test('GENERATE_SERIES takes whole numbers only, and a statement that reads too many functions is refused', () => {
    const database = new Database();
    assert.deepEqual(database.querySync('SELECT * FROM GENERATE_SERIES(?, ?, ?)', [3, 1, -1]).toRows(), [{ value: 3 }, { value: 2 }, { value: 1 }]);
    for (const args of ['1e0, 5', "'1', 5", "DATE '2026-01-01', DATE '2026-01-05'", '1', '1, 2, 3, 4', '']) {
        failure(() => database.querySync(`SELECT * FROM GENERATE_SERIES(${args})`), ERROR_CODES.TYPE_MISMATCH, /GENERATE_SERIES does not take/);
    }
    failure(() => database.querySync('SELECT * FROM GENERATE_SERIES(1, 5, 0)'), ERROR_CODES.INVALID_ARGUMENT, /The step of GENERATE_SERIES cannot be zero/);
    // Each query of WITH doubles the number of functions that are read.
    const steps = Array.from({ length: 12 }, (_, index) => `s${index + 1} AS (SELECT a.v AS v FROM s${index} AS a CROSS JOIN s${index} AS b)`);
    failure(() => database.querySync(`WITH s0 AS (SELECT value AS v FROM GENERATE_SERIES(1, 1)), ${steps.join(', ')} SELECT COUNT(*) AS n FROM s12`), ERROR_CODES.RESOURCE_LIMIT, /more than 1000/);
});
