// This file is part of Tallykeet
// tests/engine/relations.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests joins, subqueries in FROM, and WITH.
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

// The file tests/fixtures/several-relations.json holds the answers of PostgreSQL. The tests here
// cover names, errors, limits, plans, and lineage, and joins that are larger than one batch.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { MAX_RELATIONS } from '../../src/plan/binder.js';

/**
 * Creates a database with two small tables. Each has a NULL key, a key that occurs twice, and a key that the other table lacks.
 * @param {import('../../src/database.js').DatabaseOptions} [options]
 * @returns {Database}
 */
function createDatabase(options) {
    const database = new Database(options);
    // Grain: one row for each id, and one row for each vid.
    database.register('people', [{ id: 1, name: 'Ada', site: 'n' }, { id: 2, name: 'Ben', site: null }, { id: 3, name: 'Cleo', site: 's' }]);
    database.register('visits', [{ vid: 10, id: 1, score: 5 }, { vid: 11, id: 1, score: 7 }, { vid: 12, id: null, score: 1 }, { vid: 13, id: 9, score: 2 }]);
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

/* ### Names ### */

test('a column is found by its name alone, by the name of its table, and by the alias of its table', () => {
    assert.deepEqual(rowsOf('SELECT NAME, people.ID, Visits.vid FROM people JOIN visits ON people.id = visits.id ORDER BY vid'), [['Ada', 1, 10], ['Ada', 1, 11]]);
    assert.deepEqual(rowsOf('SELECT p.*, score FROM people AS p JOIN visits v ON p.id = v.id WHERE v.score > 5'), [[1, 'Ada', 'n', 7]]);
    // A column of USING has one name, and each table still has its own.
    assert.deepEqual(rowsOf('SELECT id, p.id AS a, v.id AS b FROM people p FULL JOIN visits v USING (id) ORDER BY id, vid'),
        [[1, 1, 1], [1, 1, 1], [2, 2, null], [3, 3, null], [9, null, 9], [null, null, null]]);
    const names = createDatabase().querySync('SELECT * FROM people JOIN visits USING (id)').columns.map((column) => column.name);
    assert.deepEqual(names, ['id', 'name', 'site', 'vid', 'score']);
});

test('a name that is unknown, ambiguous, or out of reach is an error that says what to write', () => {
    const { AMBIGUOUS_COLUMN, NOT_IMPLEMENTED, PARSE_ERROR, TYPE_MISMATCH, UNKNOWN_COLUMN, UNKNOWN_RELATION } = ERROR_CODES;
    failure('SELECT id FROM people p JOIN visits v ON p.id = v.id', AMBIGUOUS_COLUMN, /More than one table .* "id"/, /such as p\.id/);
    failure('SELECT nam FROM people p JOIN visits v ON p.id = v.id', UNKNOWN_COLUMN, /None of the 2 tables .* "nam"/, /name/);
    failure('SELECT v.name FROM people p JOIN visits v ON p.id = v.id', UNKNOWN_COLUMN, /The table "visits" has no column named "name"/);
    failure('SELECT people.id FROM people p JOIN visits v ON p.id = v.id', UNKNOWN_RELATION, /no table that it calls "people"/);
    failure('SELECT 1 AS one FROM people JOIN people ON 1 = 1', PARSE_ERROR, /calls two tables "people"/, /name of its own/);
    // The condition of a join can name its own two sides only, and never an alias of the SELECT list.
    failure('SELECT 1 AS one FROM people p JOIN visits v ON p.id = w.id JOIN visits w ON w.id = v.id', UNKNOWN_RELATION, /"w"/);
    failure('SELECT p.id AS key FROM people p JOIN visits v ON key = v.id', UNKNOWN_COLUMN, /"key"/);
    failure('SELECT 1 AS one FROM people p JOIN visits v ON p.id', TYPE_MISMATCH, /ON needs a condition/);
    failure('SELECT 1 AS one FROM people p JOIN visits v ON p.name = v.id', TYPE_MISMATCH, /TEXT and INTEGER|INTEGER and TEXT/);
    failure('SELECT 1 AS one FROM people p JOIN visits v ON COUNT(*) = 1', ERROR_CODES.GROUPING_ERROR, /./);
    failure('SELECT 1 AS one FROM people JOIN visits USING (name)', UNKNOWN_COLUMN, /USING names the column "name", and the right side/, /ON/);
    failure('SELECT 1 AS one FROM people JOIN visits USING (id, ID)', PARSE_ERROR, /twice/);
    failure('SELECT 1 AS one FROM people JOIN visits', PARSE_ERROR, /the word ON or the word USING/);
    failure('SELECT 1 AS one FROM people CROSS JOIN visits ON 1 = 1', PARSE_ERROR, /./);
    failure('SELECT * FROM people p JOIN visits v ON p.id = v.id', NOT_IMPLEMENTED, /both named "id"/, /in place of the asterisk/);
    // A key of the prototype of an object is a name like any other.
    failure('SELECT 1 AS one FROM people JOIN visits USING (constructor)', UNKNOWN_COLUMN, /"constructor"/);
});

test('columns with the names of parts of an object join like any other', () => {
    const database = new Database();
    database.register('a', JSON.parse('[{"__proto__": 1, "constructor": "x"}, {"__proto__": 2, "constructor": "y"}]'));
    database.register('b', JSON.parse('[{"__proto__": 2, "toString": "z"}]'));
    assert.deepEqual(rowsOf('SELECT "constructor" AS c, "toString" AS t FROM a JOIN b USING ("__proto__")', database), [['y', 'z']]);
});

/* ### Subqueries and WITH ### */

test('a subquery and a query of WITH have the columns that they return, under the names after their own', () => {
    assert.deepEqual(rowsOf('SELECT q.total FROM (SELECT SUM(score) AS total FROM visits) AS q'), [[15]]);
    assert.deepEqual(rowsOf('SELECT total FROM (SELECT SUM(score) AS total FROM visits)'), [[15]]);
    assert.deepEqual(rowsOf('SELECT b, a FROM (SELECT id, name FROM people WHERE id < 2) AS q (a, b)'), [['Ada', 1]]);
    assert.deepEqual(rowsOf('WITH t (x) AS (SELECT 1 AS one), u AS (SELECT x + 1 AS x FROM t) SELECT t.x, u.x AS y FROM t, u'), [[1, 2]]);
    // An inner definition hides an outer one only where it stands.
    assert.deepEqual(rowsOf('WITH t AS (SELECT 1 AS v) SELECT q.v, t.v AS w FROM (WITH t AS (SELECT 2 AS v) SELECT v FROM t) AS q, t'), [[2, 1]]);
    failure('SELECT a FROM (SELECT id, name FROM people) AS q (a)', ERROR_CODES.PARSE_ERROR, /returns 2 columns, and the list after its name has 1 name\./);
    failure('SELECT a FROM (SELECT id, name FROM people) AS q (a, a)', ERROR_CODES.PARSE_ERROR, /"a" twice/);
    failure('WITH t AS (SELECT 1 AS a), T AS (SELECT 2 AS a) SELECT a FROM t', ERROR_CODES.PARSE_ERROR, /defines the name "T" twice/);
    // A query sees the definitions before it, and is checked also when nothing reads it.
    failure('WITH t AS (SELECT a FROM u), u AS (SELECT 1 AS a) SELECT a FROM t', ERROR_CODES.UNKNOWN_RELATION, /"u"/);
    failure('WITH t AS (SELECT nothing FROM people) SELECT 1 AS one', ERROR_CODES.UNKNOWN_COLUMN, /"nothing"/);
    failure('SELECT q.id FROM (SELECT name FROM people) AS q', ERROR_CODES.UNKNOWN_COLUMN, /The subquery has no column named "id"/);
    failure('SELECT id FROM (SELECT p.id FROM people p) AS q WHERE p.id = 1', ERROR_CODES.UNKNOWN_RELATION, /"p"/);
});

test('parameters, DESCRIBE, EXPLAIN, and the list of tables work with joins and subqueries', () => {
    const database = createDatabase();
    const sql = 'WITH v AS (SELECT id, score FROM visits WHERE score > ?) SELECT p.name, v.score FROM people p LEFT JOIN v ON p.id = v.id AND v.score < ? ORDER BY name';
    assert.deepEqual(database.querySync(sql, [5, 100]).toRows(), [{ name: 'Ada', score: 7 }, { name: 'Ben', score: null }, { name: 'Cleo', score: null }]);
    assert.deepEqual(database.describe(sql, { params: [5, 100] }).relations, ['people', 'visits']);
    // The column of the right side of a left join can be NULL, also when the column of the table cannot.
    assert.deepEqual(database.querySync('DESCRIBE SELECT p.id AS a, v.vid AS b FROM people p LEFT JOIN visits v ON p.id = v.id').toRows().map((row) => row.nullable), [false, true]);
    assert.deepEqual(database.querySync('DESCRIBE SELECT p.id AS a, v.vid AS b FROM people p RIGHT JOIN visits v ON p.id = v.id').toRows().map((row) => row.nullable), [true, false]);
    assert.deepEqual(database.querySync(`EXPLAIN ${sql}`, [5, 100]).toRows().map((row) => row.plan), [
        'Sort: 1 key',
        '  Project: 2 columns',
        '    Join: LEFT, 1 equal key, a condition for each pair',
        '      Scan: "people", columns "id", "name"',
        '      Subquery: "v"',
        '        Project: 2 columns',
        '          Filter: WHERE',
        '            Scan: "visits", columns "id", "score"'
    ]);
});

test('the lineage of a column names the tables behind a subquery and the columns of a join condition', () => {
    const result = createDatabase().querySync(`SELECT p.name AS name, q.total AS total, COUNT(*) AS n
        FROM people p JOIN (SELECT id AS key, SUM(score) AS total FROM visits WHERE vid > 0 GROUP BY id) AS q ON p.id = q.key GROUP BY p.name, q.total`);
    const edgesOf = (/** @type {number} */ index) => result.columns[index].lineage.map((edge) =>
        `${edge.sourceRelation}.${edge.sourceColumn} ${edge.role} ${edge.kind} ${edge.hop}${edge.via.map((name) => ` via ${name}`).join('')}`);
    const rows = ['people.name group expression 1', 'visits.score group aggregate 2 via q', 'visits.vid group expression 2 via q', 'visits.id group expression 2 via q',
        'people.id join expression 1', 'visits.id join expression 2 via q', 'visits.vid join expression 2 via q', 'visits.vid filter expression 2 via q'];
    assert.deepEqual(edgesOf(0), ['people.name value copy 1', ...rows]);
    assert.ok(edgesOf(1).includes('visits.score value aggregate 2 via q'), edgesOf(1).join('\n'));
    // A count reads no column, and the columns that decide which rows exist still belong to it.
    assert.deepEqual(edgesOf(2), rows);
});

/* ### Rows ### */

test('two values that are equal under the comparison operators are equal as keys, whatever their types', () => {
    const database = new Database();
    database.register('a', [{ i: 1, x: NaN }, { i: 0, x: -0 }, { i: null, x: 5000000000 }, { i: 7, x: null }]);
    database.register('b', [{ y: 1.5e0, z: 5000000000 }, { y: 0, z: 1 }, { y: NaN, z: null }, { y: null, z: 0 }]);
    // An INTEGER, a BIGINT, and a DOUBLE compare as numbers. NaN equals NaN, and zero equals negative zero.
    assert.deepEqual(rowsOf('SELECT i, z FROM a JOIN b ON i = z ORDER BY i', database), [[0, 0], [1, 1]]);
    assert.deepEqual(rowsOf('SELECT y FROM a JOIN b ON x = y ORDER BY y', database), [[0], [NaN]]);
    assert.deepEqual(rowsOf('SELECT z FROM a JOIN b ON x = z ORDER BY z', database), [[0], [5000000000]]);
    // A column that holds only NULL equals nothing.
    assert.deepEqual(rowsOf('SELECT i, q.k FROM a LEFT JOIN (SELECT NULL AS k) AS q ON i = q.k WHERE i > 0 ORDER BY i', database), [[1, null], [7, null]]);
    assert.deepEqual(rowsOf('SELECT COUNT(*) AS n FROM (SELECT NULL AS k) AS q JOIN (SELECT NULL AS k) AS r ON q.k = r.k'), [[0]]);
    assert.deepEqual(rowsOf('SELECT COUNT(*) AS n FROM (SELECT NULL AS k) AS q FULL JOIN (SELECT NULL AS k) AS r USING (k)'), [[2]]);
});

test('a join that spans many batches returns each pair once, in the order of the left rows and then of the right rows', async () => {
    const database = new Database();
    // Grain: one row for each i. Every key occurs 3 times on the left and 2 times on the right, and some keys on one side only.
    const left = Array.from({ length: 9000 }, (_, i) => ({ i, k: i % 3000 }));
    const right = Array.from({ length: 5000 }, (_, j) => ({ j, k: (j % 2500) + 1000 }));
    database.register('l', left);
    database.register('r', right);
    for (const type of ['JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN']) {
        const expected = [];
        const partners = new Set();
        for (const { i, k } of left) {
            const matches = right.filter((row) => row.k === k && i + row.j > 2000);
            matches.forEach((row) => {
                partners.add(row.j);
                expected.push(`${i} ${row.j}`);
            });
            if (matches.length === 0 && (type === 'LEFT JOIN' || type === 'FULL JOIN')) {
                expected.push(`${i} null`);
            }
        }
        if (type === 'RIGHT JOIN' || type === 'FULL JOIN') {
            right.filter((row) => !partners.has(row.j)).forEach((row) => expected.push(`null ${row.j}`));
        }
        const sql = `SELECT i, j FROM l ${type} r ON l.k = r.k AND i + j > 2000`;
        assert.deepEqual(rowsOf(sql, database).map((row) => row.join(' ')), expected.map((pair) => pair.replaceAll('null', '')), type);
        assert.equal((await database.query(sql)).rowCount, expected.length, type);
    }
    assert.deepEqual(rowsOf('SELECT COUNT(*) AS n FROM l CROSS JOIN (SELECT j FROM r WHERE j < 100) AS few', database), [[900000]]);
});

test('a key is computed for each row of its side, and the rest of the condition only for rows with equal keys', () => {
    const { NUMERIC_OVERFLOW } = ERROR_CODES;
    // No pair has equal keys, so the sum that leaves the range of its type is never computed.
    assert.deepEqual(rowsOf('SELECT COUNT(*) AS n FROM people p JOIN visits v ON p.id = v.vid AND 2147483647 + v.score > 0'), [[0]]);
    assert.deepEqual(rowsOf('SELECT COUNT(*) AS n FROM people p JOIN visits v ON 2147483647 + v.score > 0 AND p.id = v.vid'), [[0]]);
    failure('SELECT COUNT(*) AS n FROM people p JOIN visits v ON p.id = 2147483647 + v.score', NUMERIC_OVERFLOW, /./);
    // A subquery computes each of its columns, also one that nothing reads.
    failure('SELECT id FROM (SELECT id, 2147483647 + id AS big FROM people) AS q', NUMERIC_OVERFLOW, /./);
    const counted = createDatabase().querySync('SELECT COUNT(*) AS n FROM people p JOIN visits v ON p.id = v.id AND v.score / 0 IS NULL');
    assert.deepEqual([counted.toRows()[0].n, counted.diagnostics.map((note) => [note.code, note.count])], [2, [['division_by_zero', 2]]]);
});

/* ### Limits ### */

test('a join counts the memory that it holds, and stops at the time limit and when it is cancelled', async () => {
    const rows = Array.from({ length: 60000 }, (_, i) => ({ i, k: i % 100 }));
    const tooSmall = new Database({ limits: { memoryBytes: 2000000, timeMs: 30000 } });
    tooSmall.register('m', rows);
    failure('SELECT COUNT(*) AS n FROM m a JOIN m b ON a.i = b.i', ERROR_CODES.RESOURCE_LIMIT, /memory/, undefined, tooSmall);
    // The rows of the right side stay in memory, so their text counts in full.
    const texts = new Database({ limits: { memoryBytes: 3000000, timeMs: 30000 } });
    texts.register('t', Array.from({ length: 2000 }, (_, i) => ({ i, note: `${i}`.padEnd(1000, 'x') })));
    assert.deepEqual(rowsOf('SELECT COUNT(a.note) AS n FROM t a JOIN (SELECT i FROM t) AS b ON a.i = b.i', texts), [[2000]]);
    failure('SELECT COUNT(b.note) AS n FROM t a JOIN t b ON a.i = b.i', ERROR_CODES.RESOURCE_LIMIT, /memory/, undefined, texts);
    // The memory of a statement that failed is free again.
    assert.deepEqual(rowsOf('SELECT COUNT(*) AS n FROM m WHERE i < 5', tooSmall), [[5]]);
    const short = new Database({ limits: { memoryBytes: 512 * 1024 * 1024, timeMs: 100 } });
    short.register('m', rows);
    failure('SELECT COUNT(*) AS n FROM m a CROSS JOIN m b', ERROR_CODES.RESOURCE_LIMIT, /time limit/, undefined, short);
    const database = new Database();
    database.register('m', rows);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(database.query('SELECT COUNT(*) AS n FROM m a CROSS JOIN m b', undefined, { signal: controller.signal }),
        (error) => error instanceof TallykeetError && error.code === ERROR_CODES.CANCELLED.code);
});

test('a statement that nests or repeats queries too often is refused before it runs', () => {
    const nested = (/** @type {number} */ depth) => `${'SELECT a FROM ('.repeat(depth)}SELECT 1 AS a${')'.repeat(depth)}`;
    assert.deepEqual(rowsOf(nested(150)), [[1]]);
    failure(nested(5000), ERROR_CODES.PARSE_ERROR, /nests or chains more than 200 parts/, /fewer expressions or queries/);
    const chain = (/** @type {number} */ count) => `SELECT COUNT(*) AS n FROM people p0${Array.from({ length: count }, (_, i) => ` JOIN people p${i + 1} ON p${i + 1}.id = p0.id`).join('')}`;
    assert.deepEqual(rowsOf(chain(150)), [[3]]);
    failure(chain(300), ERROR_CODES.PARSE_ERROR, /more than 200 parts/);
    // Each query reads the one before it twice, so the number of tables doubles with every step.
    const doubled = (/** @type {number} */ steps) => `WITH t0 AS (SELECT 1 AS a)${Array.from({ length: steps }, (_, i) => `, t${i + 1} AS (SELECT x.a FROM t${i} x JOIN t${i} y ON x.a = y.a)`).join('')} SELECT a FROM t${steps}`;
    assert.deepEqual(rowsOf(doubled(6)), [[1]]);
    failure(doubled(40), ERROR_CODES.RESOURCE_LIMIT, new RegExp(`more than ${MAX_RELATIONS} tables`));
});
