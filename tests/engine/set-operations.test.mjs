// This file is part of Tallykeet
// tests/engine/set-operations.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests of UNION, UNION ALL, and SELECT DISTINCT.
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

// The file tests/fixtures/set-operations-and-subqueries.json holds the answers of PostgreSQL. The tests here
// cover names, types, the order of rows, lineage, plans, errors, and limits.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { MAX_RELATIONS } from '../../src/plan/binder.js';

/** @param {import('../../src/database.js').DatabaseOptions} [options] @returns {Database} */
function createDatabase(options) {
    const database = new Database(options);
    // Grain: one row for each id, and one row for each vid.
    database.register('people', [{ id: 3, name: 'Cleo', site: 'n' }, { id: 1, name: 'Ada', site: 'n' }, { id: 2, name: 'Ben', site: null }]);
    database.register('visits', [{ vid: 10, id: 1, score: 5.5 }, { vid: 11, id: 1, score: 2 }, { vid: 12, id: null, score: null }]);
    return database;
}

/**
 * @param {string} sql
 * @param {Database} [database]
 * @returns {Array<Array<unknown>>} The values of each row.
 */
const rowsOf = (sql, database = createDatabase()) => database.querySync(sql).toRows().map((row) => Object.values(row));

/**
 * Checks that a statement ends with an error of the engine.
 * @param {string} sql
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} pattern What the message has to say.
 * @param {RegExp} [suggestion] What the suggestion has to say.
 * @param {Database} [database]
 */
function failure(sql, definition, pattern, suggestion, database = createDatabase()) {
    assert.throws(() => database.querySync(sql), (error) => {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, definition.code, `${sql}: ${error.message}`);
        assert.match(error.message, pattern);
        if (suggestion !== undefined) {
            assert.match(String(error.suggestion), suggestion);
        }
        return true;
    }, sql);
}

/* ### Columns ### */

test('the first query gives the names, and each column has the type that both queries fit', () => {
    const database = createDatabase();
    const describe = (/** @type {string} */ sql) => database.querySync(`DESCRIBE ${sql}`).toRows().map((row) => `${row.name} ${row.type}${row.nullable ? ' NULL' : ''}`);
    assert.deepEqual(describe('SELECT id AS a, name FROM people UNION ALL SELECT vid, NULL FROM visits'), ['a INTEGER', 'name TEXT NULL']);
    assert.deepEqual(describe('SELECT id FROM people UNION SELECT score FROM visits'), ['id DOUBLE NULL']);
    assert.deepEqual(describe('SELECT 1 AS v UNION ALL SELECT 5000000000'), ['v BIGINT']);
    assert.deepEqual(describe('SELECT NULL AS v UNION ALL SELECT NULL'), ['v NULL NULL']);
    assert.deepEqual(describe("(SELECT DATE '2026-12-31' AS day) UNION SELECT TIMESTAMP '2026-12-31 08:00:00'"), ['day TIMESTAMP']);
    // Every batch has the type of the column, so the arrays of the result have one form.
    const columns = database.querySync('SELECT id AS v FROM people UNION ALL SELECT 2.5e0').toColumns();
    assert.deepEqual(columns.v, Float64Array.from([3, 1, 2, 2.5]));
    // The labels of the second query are not used, so two of them can be equal.
    assert.deepEqual(rowsOf('SELECT 1 AS a, 2 AS b UNION ALL SELECT 0, 0 UNION ALL SELECT id, id FROM people WHERE id = 1'), [[1, 2], [0, 0], [1, 1]]);
    failure('SELECT 0, 0 UNION ALL SELECT 1, 2', ERROR_CODES.NOT_IMPLEMENTED, /two columns/);
});

test('a text that stands alone next to a date is read as a date, and a text column is not', () => {
    const database = createDatabase({ timeZone: 'America/Detroit' });
    assert.deepEqual(rowsOf("SELECT DATE '2026-12-31' AS day UNION ALL SELECT '2026-01-01'", database), [['2026-12-31'], ['2026-01-01']]);
    assert.deepEqual(database.querySync("SELECT DATE '2026-12-31' AS day UNION ALL SELECT ?", ['2026-01-01']).toRows().map((row) => row.day), ['2026-12-31', '2026-01-01']);
    // A date next to an instant stands for its midnight in the time zone of the session.
    assert.deepEqual(rowsOf("SELECT DATE '2026-12-31' AS moment UNION SELECT TIMESTAMP WITH TIME ZONE '2026-12-31 05:00:00Z'", database), [[new Date(Date.UTC(2026, 11, 31, 5))]]);
    failure("SELECT DATE '2026-12-31' AS day UNION ALL SELECT 'soon'", ERROR_CODES.INVALID_CAST, /./);
    failure("SELECT DATE '2026-12-31' AS day UNION ALL SELECT name FROM people", ERROR_CODES.TYPE_MISMATCH, /column 1 .* DATE and TEXT/, /CAST/);
    failure("SELECT '2026-12-30' AS day UNION ALL SELECT '2026-12-31' UNION ALL SELECT DATE '2026-12-31'", ERROR_CODES.TYPE_MISMATCH, /TEXT and DATE/);
});

test('ORDER BY after a set operation names a column of the result', () => {
    const { AMBIGUOUS_COLUMN, NOT_IMPLEMENTED, PARSE_ERROR, UNKNOWN_COLUMN } = ERROR_CODES;
    assert.deepEqual(rowsOf('SELECT id FROM people UNION SELECT vid FROM visits ORDER BY ID DESC LIMIT 2 OFFSET 1'), [[11], [10]]);
    failure('SELECT id FROM people UNION SELECT vid AS other FROM visits ORDER BY other', UNKNOWN_COLUMN, /"other" is none/, /first query/);
    failure('SELECT id FROM people UNION SELECT vid FROM visits ORDER BY people.id', UNKNOWN_COLUMN, /name of a table in front/);
    failure('SELECT id FROM people UNION SELECT vid FROM visits ORDER BY id + 1', NOT_IMPLEMENTED, /by an expression/, /FROM/);
    failure('SELECT id FROM people UNION SELECT vid FROM visits ORDER BY 1', NOT_IMPLEMENTED, /position/);
    failure('SELECT 1 AS ab, 2 AS "AB" UNION SELECT 1, 2 ORDER BY "aB"', AMBIGUOUS_COLUMN, /./);
    failure('SELECT id FROM people UNION SELECT id, vid FROM visits', PARSE_ERROR, /before UNION returns 1 column, and the query after it returns 2 columns/, /same number/);
    failure('SELECT id FROM people UNION SELECT name FROM people', ERROR_CODES.TYPE_MISMATCH, /INTEGER and TEXT/);
    for (const operator of ['INTERSECT', 'EXCEPT', 'EXCEPT ALL']) {
        failure(`SELECT id FROM people ${operator} SELECT id FROM visits`, NOT_IMPLEMENTED, new RegExp(`combine queries with ${operator.split(' ')[0]}`));
    }
    const database = createDatabase();
    assert.throws(() => database.querySync('SELECT 1 AS a UNION SELECT 2 ORDER BY ?', ['a']), (error) => error instanceof TallykeetError && error.code === PARSE_ERROR.code);
    assert.deepEqual(database.querySync('SELECT 1 AS a UNION SELECT 2 LIMIT $1', [1]).toRows(), [{ a: 1 }]);
});

/* ### Rows ### */

test('UNION ALL returns the left rows and then the right rows, and UNION and DISTINCT keep the first of equal rows in its place', () => {
    assert.deepEqual(rowsOf('SELECT id FROM people UNION ALL SELECT vid FROM visits UNION ALL SELECT 1'), [[3], [1], [2], [10], [11], [12], [1]]);
    assert.deepEqual(rowsOf('SELECT id FROM people UNION SELECT 0 UNION SELECT 1'), [[3], [1], [2], [0]]);
    assert.deepEqual(rowsOf('SELECT DISTINCT site FROM people'), [['n'], [null]]);
    assert.deepEqual(rowsOf('SELECT DISTINCT id FROM visits UNION ALL SELECT DISTINCT id FROM visits'), [[1], [null], [1], [null]]);
});

test('NaN equals NaN, zero equals negative zero, and an empty text differs from NULL when repeated rows are removed', () => {
    const database = new Database();
    database.register('x', [{ x: NaN, t: '' }, { x: -0, t: null }, { x: null, t: '' }, { x: 0, t: null }, { x: NaN, t: '' }, { x: null, t: null }, { x: Infinity, t: 'a' }]);
    assert.deepEqual(rowsOf('SELECT DISTINCT x FROM x', database), [[NaN], [-0], [null], [Infinity]]);
    assert.deepEqual(rowsOf('SELECT DISTINCT t FROM x', database), [[''], [null], ['a']]);
    assert.deepEqual(rowsOf('SELECT DISTINCT x, t FROM x', database), [[NaN, ''], [-0, null], [null, ''], [null, null], [Infinity, 'a']]);
    // The parts of a row are never joined into one text.
    assert.deepEqual(rowsOf("SELECT 'a|b' AS p, 'c' AS q UNION SELECT 'a', 'b|c'"), [['a|b', 'c'], ['a', 'b|c']]);
    const empty = new Database();
    empty.register('nothing', []);
    assert.deepEqual(rowsOf('SELECT DISTINCT 1 AS v FROM nothing UNION ALL SELECT 2 FROM nothing', empty), []);
});

test('columns with the names of parts of an object are combined like any other', () => {
    const database = new Database();
    database.register('a', JSON.parse('[{"__proto__": 1, "constructor": "x"}, {"__proto__": 1, "constructor": "x"}]'));
    const result = database.querySync('SELECT DISTINCT "__proto__", "constructor" FROM a UNION SELECT 1, \'y\' ORDER BY "constructor"');
    assert.deepEqual(result.columns.map((column) => column.name), ['__proto__', 'constructor']);
    assert.deepEqual(result.toRows().map((row) => Object.entries(row)), [[['__proto__', 1], ['constructor', 'x']], [['__proto__', 1], ['constructor', 'y']]]);
});

test('SELECT DISTINCT can be ordered only by what it returns', () => {
    assert.deepEqual(rowsOf('SELECT DISTINCT site AS s, site IS NULL AS missing FROM people ORDER BY site IS NULL DESC'), [[null, true], ['n', false]]);
    assert.deepEqual(rowsOf('SELECT DISTINCT site, COUNT(*) AS n FROM people GROUP BY site ORDER BY COUNT(*)'), [[null, 1], ['n', 2]]);
    failure('SELECT DISTINCT site FROM people ORDER BY id', ERROR_CODES.GROUPING_ERROR, /only by what it returns/, /GROUP BY/);
    assert.deepEqual(rowsOf('SELECT DISTINCT site FROM people LIMIT 0'), []);
    // An expression of the SELECT list is computed for every row, also for one that is then removed.
    failure('SELECT DISTINCT 2147483646 + id AS v FROM people', ERROR_CODES.NUMERIC_OVERFLOW, /./);
});

test('a set operation over many batches gives the same rows through both drivers', async () => {
    const database = new Database();
    // Grain: one row for each i. Every k occurs 4 times.
    database.register('l', Array.from({ length: 9000 }, (_, i) => ({ i, k: i % 2250, t: `t${i % 2250}` })));
    const sql = 'SELECT k, t FROM l UNION SELECT k + 1000, t FROM l WHERE k < 5 UNION SELECT k, t FROM l';
    const expected = [...Array.from({ length: 2250 }, (_, k) => [k, `t${k}`]), ...Array.from({ length: 5 }, (_, k) => [k + 1000, `t${k}`])];
    assert.deepEqual(rowsOf(sql, database), expected);
    assert.deepEqual((await database.query(sql)).toRows().map((row) => Object.values(row)), expected);
    assert.deepEqual(rowsOf('SELECT COUNT(*) AS n, SUM(i) AS total FROM (SELECT i FROM l UNION ALL SELECT -i FROM l) AS q', database), [[18000, 0]]);
});

/* ### Places ### */

test('a set operation stands wherever a query stands', () => {
    const database = createDatabase();
    const union = 'SELECT id AS v FROM people UNION SELECT id FROM visits';
    assert.deepEqual(rowsOf(`SELECT COUNT(*) AS n, COUNT(v) AS m FROM (${union}) AS q`), [[4, 3]]);
    assert.deepEqual(rowsOf(`WITH q AS (${union}) SELECT v FROM q UNION ALL SELECT -v FROM q WHERE v = 3`), [[3], [1], [2], [null], [-3]]);
    assert.deepEqual(rowsOf(`WITH q (a) AS ((${union}) LIMIT 1) SELECT a FROM q`), [[3]]);
    assert.deepEqual(rowsOf('WITH a AS (SELECT 1 AS v) SELECT v FROM a UNION ALL (WITH a AS (SELECT 2 AS v) SELECT v FROM a) UNION ALL SELECT v FROM a'), [[1], [2], [1]]);
    assert.deepEqual(database.querySync(`EXPLAIN ${union} ORDER BY v LIMIT 2`).toRows().map((row) => row.plan), [
        'Limit: LIMIT',
        '  Sort: 1 key',
        '    Distinct: 1 column',
        '      Union all: 1 column',
        '        Project: 1 column',
        '          Scan: "people", column "id"',
        '        Project: 1 column',
        '          Scan: "visits", column "id"'
    ]);
    assert.deepEqual(database.describe(union).relations, ['people', 'visits']);
});

test('the lineage of a column names the columns of both queries, and UNION makes every column decide which rows there are', () => {
    const edgesOf = (/** @type {string} */ sql, index = 0) => createDatabase().querySync(sql).columns[index].lineage.map((edge) =>
        `${edge.column} ${edge.ordinal} ${edge.sourceRelation}.${edge.sourceColumn} ${edge.role} ${edge.kind} ${edge.hop}`);
    assert.deepEqual(edgesOf('SELECT id AS v FROM people UNION ALL SELECT score FROM visits WHERE vid > 10'),
        ['v 1 people.id value cast 1', 'v 1 visits.score value copy 1', 'v 1 visits.vid filter expression 1']);
    assert.deepEqual(edgesOf('SELECT id AS v, name AS w FROM people UNION SELECT vid, NULL FROM visits ORDER BY v'), [
        'v 1 people.id value copy 1', 'v 1 visits.vid value copy 1', 'v 1 people.id group expression 1', 'v 1 visits.vid group expression 1',
        'v 1 people.name group expression 1', 'v 1 people.id order expression 1', 'v 1 visits.vid order expression 1']);
    assert.deepEqual(edgesOf('SELECT DISTINCT site, name FROM people', 1), ['name 2 people.name value copy 1', 'name 2 people.site group expression 1', 'name 2 people.name group expression 1']);
    assert.deepEqual(edgesOf('SELECT v FROM (SELECT name AS v FROM people UNION ALL SELECT UPPER(name) FROM people) AS q'), ['v 1 people.name value copy 2']);
});

test('the notes of both queries are reported once for the statement', () => {
    const result = createDatabase().querySync('SELECT 1 / 0 AS v, INV_LOGIT(0) AS p UNION ALL SELECT id / 0, INV_LOGIT(1) FROM people');
    assert.deepEqual(result.diagnostics.map((note) => [note.code, note.count]), [['experimental_function', 1], ['division_by_zero', 4]]);
});

/* ### Limits ### */

test('DISTINCT and UNION count the memory that they hold, and give it back', async () => {
    const texts = new Database({ limits: { memoryBytes: 6000000, timeMs: 30000 } });
    texts.register('t', Array.from({ length: 3000 }, (_, i) => ({ i, note: `${i}`.padEnd(1000, 'x') })));
    const count = (/** @type {string} */ query) => `SELECT COUNT(*) AS n FROM (${query}) AS q`;
    // The texts of the table belong to the host. An operator that keeps them counts them.
    assert.deepEqual(rowsOf(count('SELECT note FROM t UNION ALL SELECT note FROM t'), texts), [[6000]]);
    failure(count('SELECT DISTINCT note FROM t'), ERROR_CODES.RESOURCE_LIMIT, /memory/, undefined, texts);
    failure(count('SELECT note FROM t UNION SELECT note FROM t'), ERROR_CODES.RESOURCE_LIMIT, /memory/, undefined, texts);
    await assert.rejects(texts.query(count('SELECT DISTINCT note FROM t')), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.RESOURCE_LIMIT.code);
    // The two sides of UNION ALL hold their memory one after the other.
    const side = 'SELECT COUNT(*) AS n FROM (SELECT DISTINCT note FROM t WHERE i < 1700) AS q';
    assert.deepEqual(rowsOf(`${side} UNION ALL ${side} UNION ALL ${side}`, texts), [[1700], [1700], [1700]]);
});

test('a set operation stops at the time limit and when it is cancelled', async () => {
    const rows = Array.from({ length: 60000 }, (_, i) => ({ i }));
    const long = 'SELECT 1 AS v UNION ALL SELECT COUNT(*) FROM m a CROSS JOIN m b';
    const short = new Database({ limits: { memoryBytes: 512 * 1024 * 1024, timeMs: 100 } });
    short.register('m', rows);
    failure(long, ERROR_CODES.RESOURCE_LIMIT, /time limit/, undefined, short);
    const database = new Database();
    database.register('m', rows);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(database.query(long, undefined, { signal: controller.signal }), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.CANCELLED.code);
});

test('a chain of set operations and nested parentheses are refused before they exhaust the platform', () => {
    const chain = (/** @type {number} */ count) => `SELECT COUNT(*) AS n FROM (SELECT 1 AS a${' UNION ALL SELECT 2'.repeat(count)}) AS q`;
    assert.deepEqual(rowsOf(chain(150)), [[151]]);
    failure(chain(5000), ERROR_CODES.PARSE_ERROR, /more than 200 parts/);
    const nested = (/** @type {number} */ depth) => `${'('.repeat(depth)}SELECT 1 AS a${')'.repeat(depth)}`;
    assert.deepEqual(rowsOf(nested(150)), [[1]]);
    failure(nested(20000), ERROR_CODES.PARSE_ERROR, /more than 200 parts/);
    // Each query reads the one before it twice, so the number of tables doubles with every step.
    const doubled = (/** @type {number} */ steps) => `WITH t0 AS (SELECT 1 AS a)${Array.from({ length: steps }, (_, i) => `, t${i + 1} AS (SELECT a FROM t${i} UNION ALL SELECT a FROM t${i})`).join('')} SELECT COUNT(*) AS n FROM t${steps}`;
    assert.deepEqual(rowsOf(doubled(6)), [[64]]);
    failure(doubled(40), ERROR_CODES.RESOURCE_LIMIT, new RegExp(`more than ${MAX_RELATIONS} tables`));
    // The last query reads 511 tables and subqueries, and two of them together read more than the limit.
    const last = doubled(8).replace('COUNT(*) AS n', 'a');
    assert.deepEqual(rowsOf(`${last} LIMIT 1`), [[1]]);
    failure(`${last} UNION ALL SELECT a FROM t8`, ERROR_CODES.RESOURCE_LIMIT, new RegExp(`more than ${MAX_RELATIONS} tables`));
});
