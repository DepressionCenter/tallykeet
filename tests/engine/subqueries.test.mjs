// This file is part of Tallykeet
// tests/engine/subqueries.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests of scalar subqueries, EXISTS, and IN with a subquery.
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
// cover the rules for NULL, the rows for which a subquery runs, names, plans, lineage, and limits.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../../src/catalog/memory-catalog.js';
import { DEFAULT_SCHEMA, RELATION_KINDS } from '../../src/core/catalog.js';
import { createTimeZone } from '../../src/core/time-zones.js';
import { SQL_TYPES } from '../../src/core/types.js';
import { NATIVE_PROFILE, PROFILES } from '../../src/core/profiles.js';
import { createExecutionContext, runPlan } from '../../src/exec/driver.js';
import { compileExpression } from '../../src/exec/expressions.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { createFunctionRegistry } from '../../src/functions/registry.js';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { createObjectRowsSource } from '../../src/sources/object-rows.js';
import { prepareStatement } from '../../src/statement.js';

/** @param {import('../../src/database.js').DatabaseOptions} [options] @returns {Database} */
function createDatabase(options) {
    const database = new Database(options);
    // Grain: one row for each id, and one row for each vid.
    database.register('people', [{ id: 1, name: 'Ada', site: 'n' }, { id: 2, name: 'Ben', site: null }, { id: 3, name: 'Cleo', site: 's' }]);
    database.register('visits', [{ vid: 10, id: 1, score: 5 }, { vid: 11, id: 1, score: 7 }, { vid: 12, id: null, score: null }]);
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

/* ### Rules for the rows of a subquery ### */

test('IN and NOT IN follow the rules for NULL, whatever the types of the two sides', () => {
    const database = new Database();
    database.register('a', [{ i: 1, x: NaN, t: '' }, { i: 0, x: -0, t: 'a' }, { i: null, x: 1.5, t: null }]);
    database.register('b', [{ y: 1.5, z: 5000000000, w: null, u: '' }, { y: NaN, z: 1, w: null, u: 'b' }, { y: 0, z: 2, w: null, u: 'b' }]);
    const inOf = (/** @type {string} */ value, /** @type {string} */ query) => rowsOf(`SELECT ${value} IN (${query}) AS yes, ${value} NOT IN (${query}) AS no FROM a`, database);
    // NaN equals NaN, zero equals negative zero, and an INTEGER compares with a BIGINT and a DOUBLE as a number.
    assert.deepEqual(inOf('x', 'SELECT y FROM b'), [[true, false], [true, false], [true, false]]);
    assert.deepEqual(inOf('i', 'SELECT z FROM b'), [[true, false], [false, true], [null, null]]);
    assert.deepEqual(inOf('i', 'SELECT y FROM b'), [[false, true], [true, false], [null, null]]);
    // An empty text is a value.
    assert.deepEqual(inOf('t', 'SELECT u FROM b'), [[true, false], [false, true], [null, null]]);
    // One NULL among the values makes the answer for every value that is not found unknown.
    assert.deepEqual(inOf('i', 'SELECT z FROM b UNION ALL SELECT NULL'), [[true, false], [null, null], [null, null]]);
    assert.deepEqual(inOf('i', 'SELECT w FROM b'), [[null, null], [null, null], [null, null]]);
    assert.deepEqual(inOf('NULL', 'SELECT w FROM b'), [[null, null], [null, null], [null, null]]);
    // Over no rows IN is FALSE, also for NULL.
    assert.deepEqual(inOf('i', 'SELECT z FROM b WHERE z < 0'), [[false, true], [false, true], [false, true]]);
    assert.deepEqual(inOf('NULL', 'SELECT w FROM b WHERE FALSE'), [[false, true], [false, true], [false, true]]);
    assert.deepEqual(inOf('(i > 0)', 'SELECT TRUE'), [[true, false], [false, true], [null, null]]);
});

test('a scalar subquery gives its one value in every type, and NULL without a row', () => {
    const database = createDatabase({ timeZone: 'America/Detroit' });
    assert.deepEqual(rowsOf("SELECT (SELECT 'a') AS t, (SELECT TRUE) AS b, (SELECT 1.5e0) AS x, (SELECT 5000000000) AS n, (SELECT DATE '2026-12-31') AS d, (SELECT NULL) AS u, (SELECT id FROM people WHERE FALSE) AS v", database),
        [['a', true, 1.5, 5000000000, '2026-12-31', null, null]]);
    assert.deepEqual(rowsOf("SELECT (SELECT TIMESTAMP WITH TIME ZONE '2026-12-31 05:00:00Z') = DATE '2026-12-31' AS v", database), [[true]]);
    assert.deepEqual(database.querySync('DESCRIBE SELECT (SELECT 1) AS a, EXISTS (SELECT 1) AS b, 1 IN (SELECT 1) AS c, 1 IN (SELECT id FROM visits) AS d').toRows().map((row) => `${row.type} ${row.nullable}`),
        ['INTEGER true', 'BOOLEAN false', 'BOOLEAN false', 'BOOLEAN true']);
    // The same text after IN is read once as dates and once as instants, as the value on the left needs.
    const days = "(SELECT DATE '2026-12-31')";
    assert.deepEqual(rowsOf(`SELECT DATE '2026-12-31' IN ${days} AS a, TIMESTAMP WITH TIME ZONE '2026-12-31 05:00:00Z' IN ${days} AS b, TIMESTAMP WITH TIME ZONE '2026-12-31 00:00:00Z' IN ${days} AS c`, database), [[true, true, false]]);
    // The statement can have several rows, and each of them gets the same value.
    assert.deepEqual(rowsOf('SELECT id, id * (SELECT MAX(score) FROM visits) AS v FROM people ORDER BY id'), [[1, 7], [2, 14], [3, 21]]);
});

test('a scalar subquery with more than one row is an error, also when the rows are equal or arrive in two batches', () => {
    const { CARDINALITY_VIOLATION } = ERROR_CODES;
    failure('SELECT (SELECT 1 FROM people) AS v', CARDINALITY_VIOLATION, /line 1, column 8 .* more than one row/, /MAX/);
    failure('SELECT id FROM people WHERE id = (SELECT id FROM visits)', CARDINALITY_VIOLATION, /./);
    failure('SELECT (SELECT 1 UNION ALL SELECT 1) AS v', CARDINALITY_VIOLATION, /./);
    assert.deepEqual(rowsOf('SELECT (SELECT id FROM people LIMIT 1) AS v'), [[1]]);
});

/* ### Subqueries that run ### */

test('a subquery runs only when a row needs it, and a condition or a CASE before it protects it', () => {
    const { CARDINALITY_VIOLATION, NUMERIC_OVERFLOW } = ERROR_CODES;
    const many = '(SELECT id FROM people)';
    const large = '(SELECT 2147483647 + id FROM people WHERE id = 1)';
    for (const [sql, rows] of /** @type {Array<[string, Array<Array<unknown>>]>} */ ([
        [`SELECT ${many} AS v FROM people WHERE FALSE`, []],
        [`SELECT ${many} AS v LIMIT 0`, []],
        [`SELECT id FROM people WHERE FALSE AND id = ${many}`, []],
        [`SELECT id FROM people WHERE id > 0 OR id = ${many} ORDER BY id`, [[1], [2], [3]]],
        [`SELECT CASE WHEN id > 0 THEN id ELSE ${large} END AS v FROM people WHERE id = 1`, [[1]]],
        [`SELECT COALESCE(id, ${large}) AS v FROM people WHERE id = 2`, [[2]]],
        [`SELECT id FROM people GROUP BY id HAVING id > 5 AND id = ${many}`, []],
        [`SELECT p.id FROM people p JOIN visits v ON p.id = v.vid AND v.score > ${many}`, []],
        [`SELECT NULL + ${large} AS v`, [[null]]],
        [`SELECT COUNT(${large}) AS n FROM people WHERE id > 5`, [[0]]]
    ])) {
        assert.deepEqual(rowsOf(sql), rows, sql);
    }
    failure(`SELECT id FROM people WHERE id = ${many} AND FALSE`, CARDINALITY_VIOLATION, /./);
    failure(`SELECT id FROM people WHERE NULL AND id = ${many}`, CARDINALITY_VIOLATION, /./);
    failure(`SELECT CASE WHEN id > 1 THEN ${large} END AS v FROM people`, NUMERIC_OVERFLOW, /./);
    failure(`SELECT id FROM people ORDER BY id + ${large}`, NUMERIC_OVERFLOW, /./);
    failure(`SELECT p.id FROM people p JOIN visits v ON p.id = v.id AND v.score > ${many}`, CARDINALITY_VIOLATION, /./);
    // The key of the right side is computed for each of its rows, also when the left side has none.
    failure(`SELECT p.id FROM people p JOIN visits v ON p.id = v.vid + ${large} WHERE p.id > 5`, NUMERIC_OVERFLOW, /./);
    // IN needs the rows of the subquery for every value, also for NULL.
    failure('SELECT NULL IN (SELECT 2147483647 + id FROM people) AS v', NUMERIC_OVERFLOW, /./);
});

test('a subquery runs once for a statement, however many rows and places use its answer', async () => {
    const countOf = async (/** @type {string} */ sql) => {
        const notes = (/** @type {import('../../src/database.js').QueryResult} */ result) => result.diagnostics.filter((note) => note.code === 'division_by_zero').map((note) => note.count);
        const database = createDatabase();
        const counts = notes(database.querySync(sql));
        assert.deepEqual(notes(await database.query(sql)), counts, sql);
        return counts;
    };
    const divides = '(SELECT COUNT(vid / 0) FROM visits)';
    assert.deepEqual(await countOf(`SELECT id, ${divides} AS n FROM people`), [3]);
    assert.deepEqual(await countOf(`SELECT id, ${divides} AS n FROM people WHERE id > ${divides} ORDER BY id + ${divides}`), [3]);
    assert.deepEqual(await countOf(`SELECT ${divides} AS n, n + 1 AS m, n + 2 AS k FROM people WHERE n < 5 GROUP BY n`), [3]);
    assert.deepEqual(await countOf(`SELECT id FROM people WHERE id IN (SELECT vid / 0 FROM visits) OR id > ${divides}`), [6]);
    // A subquery inside a query of WITH runs once, also when the query is read twice.
    assert.deepEqual(await countOf(`WITH q AS (SELECT id FROM people WHERE id > ${divides}) SELECT a.id FROM q AS a JOIN q AS b ON a.id = b.id`), [3]);
    assert.deepEqual(await countOf(`WITH q AS (SELECT id FROM people WHERE id > ${divides}) SELECT id FROM q UNION ALL SELECT id FROM q`), [3]);
    // The same holds when the optimizer changes the subquery, because every use of the name still reads one query.
    const joined = '(SELECT COUNT(v.vid / 0) FROM visits v, visits w WHERE v.vid = w.vid)';
    assert.deepEqual(await countOf(`WITH q AS (SELECT id FROM people WHERE id > ${joined}) SELECT a.id FROM q AS a JOIN q AS b ON a.id = b.id`), [3]);
    // A division next to a subquery counts each of its rows once, although the engine first tries whether the subquery is needed.
    assert.deepEqual(await countOf('SELECT id / 0 AS a, id / 0 + (SELECT MAX(id) FROM people) AS b FROM people'), [6]);
    // Two question marks are two parameters, so two subqueries with one stay two.
    assert.deepEqual(createDatabase().querySync('SELECT (SELECT ?) AS a, (SELECT ?) AS b', [1, 2]).toRows(), [{ a: 1, b: 2 }]);
});

test('subqueries in every clause give the same rows through both drivers, over several batches', async () => {
    const database = new Database();
    // Grain: one row for each i.
    database.register('big', Array.from({ length: 9000 }, (_, i) => ({ i, k: i % 100, t: `t${i % 7}` })));
    const sql = `SELECT k + (SELECT MIN(i) FROM big WHERE i > 4000) AS v, COUNT(*) AS n
        FROM big JOIN (SELECT i AS j FROM big) AS q ON i = j + (SELECT 1) AND i < (SELECT MAX(i) FROM big WHERE k = 50)
        WHERE i IN (SELECT i FROM big WHERE k < 3) AND EXISTS (SELECT 1 FROM big WHERE i = 8999) AND t <> (SELECT MAX(t) FROM big)
        GROUP BY k + (SELECT MIN(i) FROM big WHERE i > 4000) HAVING COUNT(*) > (SELECT COUNT(*) FROM big WHERE i < 10)
        ORDER BY v * (SELECT -1)`;
    const wanted = new Map();
    for (let i = 1; i < 8950; i += 1) {
        if (i % 100 < 3 && i % 7 !== 6) {
            wanted.set(i % 100, (wanted.get(i % 100) ?? 0) + 1);
        }
    }
    const expected = [2, 1, 0].map((k) => [k + 4001, wanted.get(k)]);
    assert.deepEqual(rowsOf(sql, database), expected);
    assert.deepEqual((await database.query(sql)).toRows().map((row) => Object.values(row)), expected);
    // EXISTS stops at the first row, so a row that would fail much later is not reached.
    assert.deepEqual(rowsOf('SELECT EXISTS (SELECT 2147483647 - 8999 + i + 1 FROM big WHERE i < 9000) AS v', database), [[true]]);
});

test('an outer join keeps the rows for which a condition with a subquery is not true', () => {
    for (const [type, rows] of /** @type {Array<[string, Array<Array<unknown>>]>} */ ([
        ['LEFT', [[1, 10], [2, null], [3, null]]], ['RIGHT', [[1, 10], [null, 11], [null, 12]]], ['FULL', [[1, 10], [2, null], [3, null], [null, 11], [null, 12]]]
    ])) {
        assert.deepEqual(rowsOf(`SELECT p.id, vid FROM people p ${type} JOIN visits v ON p.id = v.id AND score < (SELECT MAX(score) FROM visits) ORDER BY id, vid`), rows, type);
    }
});

/* ### Names ### */

test('a subquery that uses a column of the query around it is recognized', () => {
    const { AMBIGUOUS_COLUMN, NOT_IMPLEMENTED, UNKNOWN_COLUMN, UNKNOWN_RELATION } = ERROR_CODES;
    const correlated = (/** @type {string} */ sql, name = 'site') => failure(sql, NOT_IMPLEMENTED, /a subquery that uses a column of the query around it/, new RegExp(`"${name}" means a (column|table) of the outer query`));
    correlated('SELECT id FROM people p WHERE EXISTS (SELECT 1 FROM visits v WHERE v.id = p.id)', 'id');
    correlated('SELECT id FROM people WHERE EXISTS (SELECT 1 FROM visits WHERE site = \'n\')');
    correlated('SELECT (SELECT MAX(vid) FROM visits WHERE site IS NULL) AS v FROM people');
    correlated('SELECT (SELECT site) AS v FROM people');
    correlated('SELECT id FROM people WHERE id IN (SELECT vid FROM visits UNION SELECT vid FROM visits WHERE site IS NULL)');
    correlated('SELECT id FROM people p WHERE EXISTS (SELECT p.* FROM visits)', 'p');
    correlated('SELECT p.id FROM people p JOIN visits v ON EXISTS (SELECT 1 FROM people q WHERE q.id = v.vid)', 'vid');
    correlated('SELECT COUNT(*) AS n FROM people GROUP BY site HAVING COUNT(*) > (SELECT COUNT(*) FROM visits WHERE site IS NULL)');
    // The column can stand several queries further out, in a query in FROM, in a query of WITH, and in ORDER BY.
    correlated('SELECT id FROM people WHERE EXISTS (SELECT 1 FROM visits WHERE EXISTS (SELECT 1 FROM visits WHERE site IS NULL))');
    correlated('SELECT id FROM people WHERE EXISTS (SELECT 1 FROM (SELECT vid FROM visits WHERE site IS NULL) AS q)');
    correlated('SELECT id FROM people WHERE EXISTS (WITH q AS (SELECT site AS s) SELECT s FROM q)');
    correlated('SELECT (SELECT vid FROM visits ORDER BY site LIMIT 1) AS v FROM people');
    // A column of the outer query goes before an alias of the inner one, because SQL has no such use of an alias.
    correlated('SELECT id FROM people WHERE EXISTS (SELECT vid AS site FROM visits WHERE site > 1)');

    // A condition after ON does not see a table that is joined later, and WHERE does. The same text can therefore mean two things.
    const aliased = 'EXISTS (SELECT vid AS site FROM visits WHERE site > 1)';
    const joined = `SELECT a.vid FROM visits a LEFT JOIN visits b ON a.vid = b.vid AND ${aliased} CROSS JOIN people`;
    assert.equal(rowsOf(joined).length, 9);
    correlated(`${joined} WHERE ${aliased}`);

    // The nearest query that has the name wins, and a name that nobody has is unknown.
    assert.deepEqual(rowsOf('SELECT id FROM people WHERE id = (SELECT MAX(id) FROM visits)'), [[1]]);
    assert.deepEqual(rowsOf('SELECT id FROM people people WHERE EXISTS (SELECT people.vid FROM visits people) AND id = 2'), [[2]]);
    failure('SELECT id FROM people WHERE EXISTS (SELECT vod FROM visits)', UNKNOWN_COLUMN, /The table "visits" has no column named "vod"/, /vid/);
    failure('SELECT id FROM people p WHERE EXISTS (SELECT p.nam FROM visits)', UNKNOWN_COLUMN, /The table "people" has no column named "nam"/, /name/);
    failure('SELECT id FROM people p WHERE EXISTS (SELECT z.id FROM visits)', UNKNOWN_RELATION, /"z"/);
    failure('SELECT a.id FROM people a, people b WHERE EXISTS (SELECT vid FROM visits WHERE site IS NULL)', AMBIGUOUS_COLUMN, /"site"/);
    // A subquery in FROM cannot name the tables beside it.
    failure('SELECT 1 AS v FROM people p, (SELECT p.id) AS q', UNKNOWN_RELATION, /"p"/);
    // The table of a join condition that stands later is not in reach yet.
    failure('SELECT 1 AS v FROM people p JOIN visits v ON p.id = (SELECT w.id) JOIN visits w ON TRUE', UNKNOWN_RELATION, /"w"/);
});

test('columns with the names of parts of an object are found in a subquery', () => {
    const database = new Database();
    database.register('a', JSON.parse('[{"__proto__": 1, "constructor": "x"}, {"__proto__": 2, "constructor": "y"}]'));
    assert.deepEqual(rowsOf('SELECT "constructor" FROM a WHERE "__proto__" = (SELECT MAX("__proto__") FROM a) AND "constructor" IN (SELECT "constructor" FROM a)', database), [['y']]);
    failure('SELECT 1 AS v FROM a WHERE EXISTS (SELECT toString FROM a AS b)', ERROR_CODES.UNKNOWN_COLUMN, /"toString"/, undefined, database);
});

test('a wrong use of a subquery is an error that says what to write', () => {
    failure('SELECT (SELECT id, name FROM people) AS v', ERROR_CODES.PARSE_ERROR, /stands for a value has to return one column, and this one returns 2/, /one column/);
    failure('SELECT 1 IN (SELECT * FROM people) AS v', ERROR_CODES.PARSE_ERROR, /after IN has to return one column, and this one returns 3/);
    failure('SELECT 1 IN (SELECT name FROM people) AS v', ERROR_CODES.TYPE_MISMATCH, /INTEGER .* TEXT/, /same type/);
    failure("SELECT name IN (SELECT DATE '2026-12-31') AS v FROM people", ERROR_CODES.TYPE_MISMATCH, /TEXT .* DATE/, /CAST/);
    // The same subquery next to a text that is written in the statement is valid, and that changes nothing for the column.
    failure("SELECT '2026-12-31' IN (SELECT DATE '2026-12-31') AS a, name IN (SELECT DATE '2026-12-31') AS b FROM people", ERROR_CODES.TYPE_MISMATCH, /TEXT .* DATE/);
    failure('SELECT id FROM people WHERE (SELECT 1)', ERROR_CODES.TYPE_MISMATCH, /WHERE needs a condition/);
    failure('SELECT id FROM people WHERE id > ANY (SELECT 1)', ERROR_CODES.NOT_IMPLEMENTED, /ANY or ALL/);
    failure('SELECT SUM(id) AS s, id + (SELECT 1) AS v FROM people', ERROR_CODES.GROUPING_ERROR, /"id"/);
    failure('SELECT (SELECT COUNT(*) FROM people WHERE COUNT(*) > 1) AS v', ERROR_CODES.GROUPING_ERROR, /WHERE/);
});

/* ### Plans, lineage, and what a statement reads ### */

test('EXPLAIN shows a subquery below the step that uses it, and describe lists the tables that it reads', () => {
    const database = createDatabase();
    const sql = 'SELECT id, (SELECT MAX(score) FROM visits WHERE id IN (SELECT 1)) AS top FROM people WHERE id IN (SELECT id FROM visits) AND EXISTS (SELECT 1)';
    assert.deepEqual(database.querySync(`EXPLAIN ${sql}`).toRows().map((row) => row.plan), [
        'Project: 2 columns',
        '  Filter: WHERE',
        '    Scan: "people", column "id"',
        '    Run once: a subquery for IN',
        '      Project: 1 column',
        '        Scan: "visits", column "id"',
        '    Run once: a subquery for EXISTS',
        '      Project: 1 column',
        '        One row: no table',
        '  Run once: a subquery for one value',
        '    Project: 1 column',
        '      Aggregate: 0 keys, MAX',
        '        Filter: WHERE',
        '          Scan: "visits", columns "id", "score"',
        '          Run once: a subquery for IN',
        '            Project: 1 column',
        '              One row: no table'
    ]);
    assert.deepEqual(database.describe(sql).relations, ['people', 'visits']);
    assert.deepEqual(database.describe('SELECT 1 AS v WHERE EXISTS (SELECT 1 UNION SELECT vid FROM visits)').relations, ['visits']);
});

test('the lineage of a column names the tables behind a subquery', () => {
    const edgesOf = (/** @type {string} */ sql, index = 0) => createDatabase().querySync(sql).columns[index].lineage.map((edge) =>
        `${edge.sourceRelation}.${edge.sourceColumn} ${edge.role} ${edge.kind} ${edge.hop}`);
    assert.deepEqual(edgesOf('SELECT id - (SELECT MAX(score) FROM visits WHERE vid > 1) AS gap FROM people'),
        ['people.id value expression 1', 'visits.score value aggregate 2', 'visits.vid filter expression 2']);
    assert.deepEqual(edgesOf('SELECT (SELECT score FROM visits LIMIT 1) AS v'), ['visits.score value copy 2']);
    assert.deepEqual(edgesOf('SELECT name FROM people WHERE id IN (SELECT id FROM visits) AND EXISTS (SELECT 1 FROM visits WHERE vid > 1)'),
        ['people.name value copy 1', 'people.id filter expression 1', 'visits.id filter expression 2', 'visits.vid filter expression 2']);
    assert.deepEqual(edgesOf('SELECT CASE WHEN id IN (SELECT id FROM visits) THEN name END AS v FROM people'),
        ['people.id condition expression 1', 'visits.id condition expression 2', 'people.name value expression 1']);
});

/* ### Limits ### */

test('a subquery counts the memory that it holds, and stops at the time limit and when it is cancelled', async () => {
    const texts = new Database({ limits: { memoryBytes: 6000000, timeMs: 30000 } });
    texts.register('t', Array.from({ length: 3000 }, (_, i) => ({ i, note: `${i}`.padEnd(1000, 'x') })));
    assert.deepEqual(rowsOf('SELECT COUNT(*) AS n FROM t WHERE i IN (SELECT i FROM t WHERE i > 9)', texts), [[2990]]);
    failure("SELECT 'a' IN (SELECT note FROM t) AS v", ERROR_CODES.RESOURCE_LIMIT, /memory/, undefined, texts);
    // The memory of a subquery that failed is free again.
    assert.deepEqual(rowsOf('SELECT COUNT(*) AS n FROM t WHERE i IN (SELECT i FROM t WHERE i > 9)', texts), [[2990]]);

    // The subquery has one row, and the batch that looks for it is longer, so the lookup is what needs the memory.
    const lookup = 'SELECT COUNT(*) AS n FROM (SELECT i IN (SELECT 0) AS hit FROM t) AS q';
    const small = Array.from([25000, 60000], (memoryBytes) => new Database({ limits: { memoryBytes } }));
    small.forEach((limited) => limited.register('t', Array.from({ length: 2048 }, (_, i) => ({ i }))));
    failure(lookup, ERROR_CODES.RESOURCE_LIMIT, /memory/, undefined, small[0]);
    assert.deepEqual(rowsOf(lookup, small[1]), [[2048]]);

    const rows = Array.from({ length: 60000 }, (_, i) => ({ i }));
    const long = 'SELECT i FROM m WHERE i = (SELECT COUNT(*) FROM m a CROSS JOIN m b)';
    const short = new Database({ limits: { memoryBytes: 512 * 1024 * 1024, timeMs: 100 } });
    short.register('m', rows);
    failure(long, ERROR_CODES.RESOURCE_LIMIT, /time limit/, undefined, short);
    failure('SELECT a.i FROM m a JOIN m b ON a.i = b.i AND a.i > (SELECT COUNT(*) FROM m c CROSS JOIN m d)', ERROR_CODES.RESOURCE_LIMIT, /time limit/, undefined, short);
    const database = new Database();
    database.register('m', rows);
    for (const sql of [long, 'SELECT a.i FROM m a JOIN m b ON a.i = b.i AND a.i > (SELECT COUNT(*) FROM m c CROSS JOIN m d)']) {
        // The timer can fire only when the engine lets other work run while the subquery runs.
        const controller = new AbortController();
        setTimeout(() => controller.abort(), 30);
        await assert.rejects(database.query(sql, undefined, { signal: controller.signal }), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.CANCELLED.code, sql);
    }
});

test('a statement with subqueries gives back every byte that it reserved, and every batch has the types of the result', () => {
    const catalog = createCatalog();
    // Grain: one row for each i.
    const source = createObjectRowsSource('m', Array.from({ length: 5000 }, (_, i) => ({ i, k: i % 50, t: `t${i}` })));
    catalog.put({ schema: DEFAULT_SCHEMA, name: 'm', kind: RELATION_KINDS.TABLE, columns: source.describe().schema, revision: 1, hidden: false, source });
    const environment = { catalog, functions: createFunctionRegistry(BUILT_IN_FUNCTIONS), timeZone: createTimeZone('UTC'), weekStart: 0, now: () => 0, profile: NATIVE_PROFILE, profiles: PROFILES };
    for (const sql of [
        'SELECT i + (SELECT MAX(k) FROM m) AS v FROM m WHERE t IN (SELECT t FROM m WHERE k < 9) AND EXISTS (SELECT 1 FROM m)',
        "SELECT a.i FROM m a JOIN m b ON a.i = b.i AND a.t || 'x' <> (SELECT MAX(t) FROM m) LIMIT 3",
        'SELECT i FROM m UNION ALL SELECT (SELECT 2.5e0)',
        'SELECT DISTINCT t FROM m WHERE k = (SELECT COUNT(*) FROM m WHERE i < 7) UNION SELECT t FROM m UNION ALL SELECT (SELECT t FROM m) || t FROM m'
    ]) {
        const { context } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 512 * 1024 * 1024, timeMs: 60000 } });
        const { reserve, release } = context;
        let held = 0;
        context.reserve = (bytes) => {
            reserve(bytes);
            held += bytes;
        };
        context.release = (bytes) => {
            release(bytes);
            held -= bytes;
            assert.ok(held >= 0, `${sql}: more was given back than reserved.`);
        };
        let rows = 0;
        try {
            const { root } = prepareStatement(sql, undefined, environment);
            runPlan(root, context, (batch) => {
                rows += batch.length;
                assert.deepEqual(batch.columns.map((column) => column.type.name), root.schema.map((column) => column.type.name), sql);
            });
        } catch (error) {
            // The last statement ends with an error after it returned rows.
            assert.ok(error instanceof TallykeetError && error.code === ERROR_CODES.CARDINALITY_VIOLATION.code, String(error));
        }
        context.releaseTemporary();
        assert.ok(rows > 0, sql);
        assert.equal(held, 0, sql);
    }
});

test('an expression with a subquery asks for no answer when it gets no rows', () => {
    /** @type {any} */
    const run = { isDone: () => false };
    /** @type {any} */
    const context = { needSubquery: () => assert.fail('The subquery is not needed.'), reserveTemporary() {} };
    const empty = { length: 0, columns: [] };
    const type = { name: SQL_TYPES.INTEGER };
    /** @type {any} */
    const subquery = { id: 0 };
    assert.equal(compileExpression({ kind: 'subqueryValue', subquery, run, type }).evaluate(empty, context).length, 0);
    assert.equal(compileExpression({ kind: 'inSubquery', operand: { kind: 'constant', value: 1, type }, subquery, run, negated: true, type: { name: SQL_TYPES.BOOLEAN } }).evaluate(empty, context).length, 0);
});

test('subqueries that nest or repeat too often are refused before they run', () => {
    const nested = (/** @type {number} */ depth) => `SELECT ${'(SELECT '.repeat(depth)}1${')'.repeat(depth)} AS a`;
    assert.deepEqual(rowsOf(nested(90)), [[1]]);
    failure(nested(5000), ERROR_CODES.PARSE_ERROR, /more than 200 parts/);
    const inside = (/** @type {number} */ depth) => `${'SELECT 1 AS v FROM people WHERE id IN ('.repeat(depth)}SELECT 1${')'.repeat(depth)}`;
    assert.deepEqual(rowsOf(inside(90)), [[1]]);
    // Aliases that build on each other add their depth to the queries inside them.
    const chain = (/** @type {number} */ depth) => (depth === 0 ? '1'
        : `(SELECT COUNT(a59) FROM (SELECT ${chain(depth - 1)} AS a0, ${Array.from({ length: 59 }, (_, i) => `a${i} + 1 AS a${i + 1}`).join(', ')} FROM people WHERE a59 > 0) AS q)`);
    assert.deepEqual(rowsOf(`SELECT ${chain(2)} AS v`), [[3]]);
    failure(`SELECT ${chain(20)} AS v`, ERROR_CODES.RESOURCE_LIMIT, /more than 400 parts/);
    const doubled = (/** @type {number} */ steps) => `WITH t0 AS (SELECT 1 AS a)${Array.from({ length: steps }, (_, i) => `, t${i + 1} AS (SELECT a FROM t${i} WHERE a IN (SELECT a FROM t${i}))`).join('')} SELECT a FROM t${steps}`;
    assert.deepEqual(rowsOf(doubled(6)), [[1]]);
    failure(doubled(40), ERROR_CODES.RESOURCE_LIMIT, /more than 1000 tables/);
});
