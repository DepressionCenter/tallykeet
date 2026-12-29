// This file is part of Tallykeet
// tests/engine/windows.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests window functions: their places, their errors, their order, their limits, and the definition of a new one.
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

// The file tests/fixtures/window-functions.json holds the answers of PostgreSQL, and the slow interpreter
// checks generated statements. The tests here cover what neither of them can show.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../src/catalog/memory-catalog.js';
import { DEFAULT_SCHEMA, RELATION_KINDS } from '../../src/core/catalog.js';
import { FUNCTION_KINDS, REVIEW_STATUSES } from '../../src/core/functions.js';
import { NATIVE_PROFILE, PROFILES } from '../../src/core/profiles.js';
import { createTimeZone } from '../../src/core/time-zones.js';
import { createExecutionContext, runPlan } from '../../src/exec/driver.js';
import { PIECE_ROWS, sortRows } from '../../src/exec/sort-rows.js';
import { valueAt } from '../../src/exec/vectors.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { createFunctionRegistry } from '../../src/functions/registry.js';
import { offsetFunction, windowFunction } from '../../src/functions/windows.js';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { createObjectRowsSource } from '../../src/sources/object-rows.js';
import { parseStatement } from '../../src/sql/parser.js';
import { prepareStatement } from '../../src/statement.js';
import { valuesAgree } from '../harness/lib/compare-outcomes.mjs';
import { createRandom } from '../harness/lib/statement-generator.mjs';

/**
 * Creates a database with one small table. Grain: one row for each id. Two rows of the group "a" tie in day.
 * @param {import('../../src/database.js').DatabaseOptions} [options]
 * @returns {Database}
 */
function createDatabase(options) {
    const database = new Database(options);
    database.register('t', [{ id: 4, g: 'a', day: 2, n: 5 }, { id: 2, g: 'b', day: 1, n: null }, { id: 3, g: 'a', day: 2, n: 7 }, { id: 1, g: null, day: 3, n: 1 }, { id: 5, g: 'a', day: 1, n: 2 }]);
    return database;
}

/**
 * @param {string} sql
 * @param {Database} [database]
 * @returns {Array<Array<unknown>>} The values of each row.
 */
const rowsOf = (sql, database = createDatabase()) => database.querySync(sql).toRows().map((row) => Object.values(row));

/** @param {string} sql @param {Database} [database] @returns {Array<[string, number]>} The code and the count of each diagnostic. */
const notesOf = (sql, database = createDatabase()) => database.querySync(sql).diagnostics.map((note) => [note.code, note.count]);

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

/* ### Syntax ### */

test('the words after OVER are read into a partition, an order, and a frame', () => {
    const windowOf = (/** @type {string} */ text) => {
        const { expression } = /** @type {any} */ (parseStatement(`SELECT SUM(a) OVER (${text}) FROM t`).statement).items[0];
        assert.equal(expression.kind, 'window');
        assert.equal(expression.call.name.name, 'SUM');
        return expression;
    };
    assert.deepEqual([windowOf('').partitionBy, windowOf('').orderBy, windowOf('').frame], [[], [], null]);
    const full = windowOf('PARTITION BY a, b ORDER BY c DESC NULLS FIRST, d ROWS 2 PRECEDING');
    assert.deepEqual([full.partitionBy.length, full.orderBy.map((/** @type {any} */ item) => [item.descending, item.nullsFirst])], [2, [[true, true], [false, null]]]);

    const frameOf = (/** @type {string} */ text) => {
        const { unit, start, end, exclude } = windowOf(`ORDER BY a ${text}`).frame;
        return [unit, start.kind, start.offset === null ? null : start.offset.kind, end.kind, end.offset === null ? null : end.offset.kind, exclude];
    };
    assert.deepEqual(frameOf('ROWS 2 PRECEDING'), ['ROWS', 'preceding', 'number', 'currentRow', null, 'NO OTHERS']);
    assert.deepEqual(frameOf('RANGE UNBOUNDED PRECEDING EXCLUDE NO OTHERS'), ['RANGE', 'unboundedPreceding', null, 'currentRow', null, 'NO OTHERS']);
    assert.deepEqual(frameOf('GROUPS BETWEEN 1 + 1 PRECEDING AND b FOLLOWING EXCLUDE TIES'), ['GROUPS', 'preceding', 'binary', 'following', 'column', 'TIES']);
    assert.deepEqual(frameOf("RANGE BETWEEN INTERVAL '2' HOUR PRECEDING AND INTERVAL '30 minutes' PRECEDING EXCLUDE GROUP"), ['RANGE', 'preceding', 'interval', 'preceding', 'interval', 'GROUP']);
    assert.deepEqual(frameOf('ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING EXCLUDE CURRENT ROW'), ['ROWS', 'currentRow', null, 'unboundedFollowing', null, 'CURRENT ROW']);
    // The words of a window are not reserved, so a column can have such a name.
    assert.equal(windowOf('ORDER BY rows').orderBy[0].expression.path[0].name, 'rows');
    assert.deepEqual(rowsOf('SELECT SUM(over) OVER (PARTITION BY partition ORDER BY range) AS rows FROM (SELECT 1 AS over, 2 AS partition, 3 AS range) AS q'), [[1]]);
});

test('a window that is not complete or a frame that ends before it starts is an error', () => {
    const { PARSE_ERROR } = ERROR_CODES;
    for (const frame of ['ROWS UNBOUNDED FOLLOWING', 'ROWS 1 FOLLOWING', 'ROWS BETWEEN CURRENT ROW AND 1 PRECEDING', 'ROWS BETWEEN 1 FOLLOWING AND CURRENT ROW', 'RANGE BETWEEN 1 PRECEDING AND UNBOUNDED PRECEDING', 'ROWS BETWEEN UNBOUNDED FOLLOWING AND UNBOUNDED FOLLOWING']) {
        failure(`SELECT SUM(n) OVER (ORDER BY id ${frame}) AS s FROM t`, PARSE_ERROR, /ends before it starts/, /both bounds|earlier bound first/);
    }
    failure('SELECT SUM(n) OVER (ORDER BY id ROWS 1) AS s FROM t', PARSE_ERROR, /PRECEDING or the word FOLLOWING/);
    failure('SELECT SUM(n) OVER (ORDER BY id ROWS BETWEEN 1 PRECEDING) AS s FROM t', PARSE_ERROR, /the word AND/);
    failure('SELECT SUM(n) OVER (ORDER BY id RANGE UNBOUNDED PRECEDING EXCLUDE id) AS s FROM t', PARSE_ERROR, /CURRENT ROW, GROUP, TIES, or NO OTHERS/);
    failure('SELECT SUM(n) OVER (ORDER BY id LIMIT 1) AS s FROM t', PARSE_ERROR, /a frame, or a closing parenthesis/);
    failure('SELECT SUM(n) OVER, id FROM t', PARSE_ERROR, /an opening parenthesis and the window/);
    failure(`SELECT ${'SUM('.repeat(300)}n${') OVER ()'.repeat(300)} AS s FROM t`, PARSE_ERROR, /nests or chains more than 200 parts/);
});

/* ### Places and names ### */

test('a window function in a clause that comes before windows is an error that says what to write', () => {
    const { GROUPING_ERROR } = ERROR_CODES;
    failure('SELECT id FROM t WHERE ROW_NUMBER() OVER (ORDER BY id) = 1', GROUPING_ERROR, /ROW_NUMBER cannot be used in WHERE, because WHERE is applied before/, /subquery in FROM/);
    failure('SELECT 1 AS one FROM t GROUP BY LAG(n) OVER (ORDER BY id)', GROUPING_ERROR, /LAG cannot be used in GROUP BY/, /subquery in FROM/);
    failure('SELECT g FROM t GROUP BY g HAVING SUM(COUNT(*)) OVER () > 1', GROUPING_ERROR, /SUM cannot be used in HAVING/, /subquery in FROM/);
    failure('SELECT 1 AS one FROM t JOIN t u ON t.id = SUM(u.id) OVER ()', GROUPING_ERROR, /SUM cannot be used in ON/, /subquery in FROM/);
    failure('SELECT SUM(LAG(n) OVER (ORDER BY id)) AS s FROM t', GROUPING_ERROR, /LAG cannot be used inside an aggregate/, /subquery in FROM/);
    for (const nested of ['SUM(LAG(n) OVER ()) OVER ()', 'SUM(n) OVER (PARTITION BY LAG(n) OVER ())', 'SUM(n) OVER (ORDER BY LAG(n) OVER ())']) {
        failure(`SELECT ${nested} AS s FROM t`, GROUPING_ERROR, /LAG cannot be used inside another window function/, /subquery in FROM/);
    }
    // An alias of a window function means the function, so the same rule holds for it.
    failure('SELECT ROW_NUMBER() OVER (ORDER BY id) AS place FROM t WHERE place = 1', GROUPING_ERROR, /in WHERE/, /subquery in FROM/);
    // The advice works.
    assert.deepEqual(rowsOf('SELECT id FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY id) AS place FROM t) AS q WHERE place = 1'), [[1]]);
    // A window in a statement that groups reads the grouped rows only.
    failure('SELECT g, SUM(n) OVER () AS s FROM t GROUP BY g', GROUPING_ERROR, /The column "n" has to appear in GROUP BY/);
    failure('SELECT g, SUM(COUNT(*)) OVER (ORDER BY day) AS s FROM t GROUP BY g', GROUPING_ERROR, /The column "day" has to appear in GROUP BY/);
});

test('a function that cannot run over a window, and a frame that is not built, are errors that name it', () => {
    const { NOT_IMPLEMENTED, PARSE_ERROR, TYPE_MISMATCH, UNKNOWN_FUNCTION } = ERROR_CODES;
    failure('SELECT ROW_NUMBER() AS place FROM t', PARSE_ERROR, /ROW_NUMBER is a window function, so it needs OVER/, /OVER \(ORDER BY/);
    for (const name of ['RANK()', 'DENSE_RANK()', 'PERCENT_RANK()', 'CUME_DIST()', 'NTILE(2)', 'LEAD(n)', 'FIRST_VALUE(n)', 'LAST_VALUE(n)', 'NTH_VALUE(n, 2)']) {
        failure(`SELECT ${name} OVER (ORDER BY id) AS v FROM t`, NOT_IMPLEMENTED, new RegExp(`window function ${name.split('(')[0]} yet`));
    }
    for (const name of ['COUNT(*)', 'COUNT(n)', 'AVG(n)', 'MIN(n)', 'MAX(g)']) {
        failure(`SELECT ${name} OVER (ORDER BY id) AS v FROM t`, NOT_IMPLEMENTED, new RegExp(`aggregate ${name.split('(')[0]} with OVER yet`));
    }
    for (const name of ['UPPER(g)', 'COALESCE(g, g)', 'NOW()', "DATE_DIFF('day', id, id)"]) {
        failure(`SELECT ${name} OVER () AS v FROM t`, PARSE_ERROR, /neither a window function nor an aggregate/, /Remove OVER/);
    }
    failure('SELECT ROW_NUMBR() OVER () AS v FROM t', UNKNOWN_FUNCTION, /ROW_NUMBR/, /ROW_NUMBER/);
    failure('SELECT LAG(*) OVER () AS v FROM t', PARSE_ERROR, /An asterisk cannot be the argument of LAG/);
    failure('SELECT LAG(n, g) OVER () AS v FROM t', TYPE_MISMATCH, /LAG does not take \(INTEGER, TEXT\)/);
    failure('SELECT LAG(n, 5e-1) OVER () AS v FROM t', TYPE_MISMATCH, /LAG does not take \(INTEGER, DOUBLE\)/);
    failure('SELECT LAG(n, 1, g) OVER () AS v FROM t', TYPE_MISMATCH, /The values of LAG need one common type/);
    const frames = /** @type {Array<[string, RegExp]>} */ ([['ROWS 12345 PRECEDING', /ROWS BETWEEN n PRECEDING AND CURRENT ROW yet/], ['ROWS UNBOUNDED PRECEDING', /ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW yet/],
        ['GROUPS UNBOUNDED PRECEDING', /GROUPS BETWEEN/], ['RANGE BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING', /AND UNBOUNDED FOLLOWING yet/],
        ['RANGE CURRENT ROW', /RANGE BETWEEN CURRENT ROW AND CURRENT ROW yet/], ['RANGE UNBOUNDED PRECEDING EXCLUDE TIES', /EXCLUDE TIES yet/]]);
    for (const [frame, pattern] of frames) {
        failure(`SELECT SUM(n) OVER (ORDER BY id ${frame}) AS v FROM t`, NOT_IMPLEMENTED, pattern);
        failure(`SELECT ROW_NUMBER() OVER (ORDER BY id ${frame}) AS v FROM t`, NOT_IMPLEMENTED, pattern);
    }
    // A number of the statement can be a data value, so no message repeats it.
    assert.throws(() => rowsOf('SELECT SUM(n) OVER (ORDER BY id ROWS 12345 PRECEDING) AS v FROM t'), (error) => error instanceof TallykeetError && !/12345/.test(`${error.message} ${error.suggestion}`));
    // A bare number or parameter would order nothing.
    failure('SELECT SUM(n) OVER (ORDER BY 1) AS v FROM t', PARSE_ERROR, /A number in the ORDER BY of a window/, /leave ORDER BY out/);
    failure('SELECT SUM(n) OVER (PARTITION BY 1) AS v FROM t', PARSE_ERROR, /A number in the PARTITION BY of a window/);
    assert.throws(() => createDatabase().querySync('SELECT SUM(n) OVER (ORDER BY ?) AS v FROM t', ['id']), /A parameter cannot choose the column for ORDER BY/);
});

test('an aggregate over a type that it cannot compute yet is refused with OVER as it is without', () => {
    const database = createDatabase();
    for (const argument of ['n + 0.5', "TIMESTAMP '2026-01-02' - TIMESTAMP '2026-01-01'"]) {
        const [plain, windowed] = ['', ' OVER (ORDER BY id)'].map((over) => {
            try {
                database.querySync(`SELECT SUM(${argument})${over} AS v FROM t`);
            } catch (error) {
                assert.ok(error instanceof TallykeetError);
                return { code: error.code, message: error.message, suggestion: error.suggestion };
            }
            return null;
        });
        assert.equal(plain?.code, ERROR_CODES.NOT_IMPLEMENTED.code);
        assert.deepEqual(windowed, plain);
    }
});

test('the plan shows a subquery below the window that reads it', () => {
    const plan = createDatabase().querySync('EXPLAIN SELECT ROW_NUMBER() OVER (ORDER BY id) AS a, SUM(n - (SELECT MIN(n) FROM t)) OVER (PARTITION BY g) AS b FROM t').toRows().map((row) => Object.values(row).join(' '));
    const [second, first, runOnce] = ['Window: SUM', 'Window: ROW_NUMBER', 'Run once'].map((step) => plan.findIndex((line) => line.includes(step)));
    assert.ok(second >= 0 && second < first && first < runOnce, plan.join('\n'));
    assert.equal(plan[runOnce].search(/\S/), plan[first].search(/\S/));
});

test('aliases, parameters, DESCRIBE, and EXPLAIN work with window functions', () => {
    const database = createDatabase();
    // A column of the table comes before an alias, and an alias stands for its expression.
    assert.deepEqual(rowsOf('SELECT 0 - id AS turned, ROW_NUMBER() OVER (ORDER BY turned) AS place, place * 10 AS tens FROM t ORDER BY tens'), [[-5, 1, 10], [-4, 2, 20], [-3, 3, 30], [-2, 4, 40], [-1, 5, 50]]);
    assert.deepEqual(database.querySync('SELECT LAG(id, ?, ?) OVER (ORDER BY id) AS v FROM t', [4, 9]).toRows().map((row) => row.v).sort(), [1, 9, 9, 9, 9]);
    assert.deepEqual(rowsOf('DESCRIBE SELECT ROW_NUMBER() OVER () AS a, LAG(id) OVER () AS b, LAG(id, 1, 5e-1) OVER () AS c, SUM(id) OVER () AS d, LAG(g) OVER () AS e, LAG(NULL) OVER () AS f FROM t').map((row) => row.slice(1)),
        [['a', 'BIGINT', false], ['b', 'INTEGER', true], ['c', 'DOUBLE', true], ['d', 'BIGINT', true], ['e', 'TEXT', true], ['f', 'NULL', true]]);
    // Calls with the same partition and order share one step, and equal calls are computed once.
    assert.deepEqual(rowsOf(`EXPLAIN SELECT ROW_NUMBER() OVER (PARTITION BY g ORDER BY id) AS a, LAG(n) OVER (PARTITION BY g ORDER BY id) AS b, ROW_NUMBER() OVER (PARTITION BY g ORDER BY id) + 1 AS c,
        SUM(n) OVER (PARTITION BY g ORDER BY id DESC) AS d, SUM(n) OVER () AS e FROM t WHERE id > 1 ORDER BY id LIMIT 2`).map(([line]) => line), [
        'Project: 5 columns',
        '  Limit: LIMIT',
        '    Sort: 1 key',
        '      Project: 6 columns',
        '        Window: SUM',
        '          Window: SUM, 1 partition key, 1 sort key',
        '            Window: ROW_NUMBER, LAG, 1 partition key, 1 sort key',
        '              Filter: WHERE',
        '                Scan: "t", columns "id", "g", "n"'
    ]);
});

test('the lineage of a window function names its arguments, its partition, and its order', () => {
    const { columns } = createDatabase().querySync(`SELECT ROW_NUMBER() OVER (PARTITION BY g ORDER BY day) AS a, LAG(n, id) OVER (ORDER BY day) + 1 AS b, id AS c FROM t WHERE day > 0`);
    const edgesOf = (/** @type {number} */ index) => columns[index].lineage.map((edge) => `${edge.sourceColumn} ${edge.role} ${edge.kind}`);
    assert.deepEqual(edgesOf(0), ['g group window', 'day order window', 'day filter expression']);
    assert.deepEqual(edgesOf(1), ['n value window', 'id condition window', 'day order window', 'day filter expression']);
    assert.deepEqual(edgesOf(2), ['id value copy', 'day filter expression']);
    // The kind stays when a statement around the window reads its column, and when the window reads an aggregate.
    const outer = createDatabase().querySync('SELECT MAX(q.s) AS top FROM (SELECT SUM(SUM(n)) OVER (ORDER BY g) AS s FROM t GROUP BY g) AS q');
    assert.deepEqual(outer.columns[0].lineage.slice(0, 2).map((edge) => [edge.sourceColumn, edge.role, edge.kind, edge.hop]), [['n', 'value', 'window', 2], ['g', 'order', 'window', 2]]);
});

/* ### Order of the rows and what is computed ### */

test('a window changes neither the rows nor their order, and rows that tie count in the order in which they arrived', () => {
    assert.deepEqual(rowsOf('SELECT id, ROW_NUMBER() OVER (PARTITION BY g ORDER BY day) AS place, SUM(n) OVER (ORDER BY day DESC) AS s FROM t'), [[4, 2, 13], [2, 1, 15], [3, 3, 13], [1, 1, 1], [5, 1, 15]]);
    assert.deepEqual(rowsOf('SELECT id, LAG(id) OVER (ORDER BY g) AS before, ROW_NUMBER() OVER () AS place FROM t'), [[4, null, 1], [2, 5, 2], [3, 4, 3], [1, 2, 4], [5, 3, 5]]);
});

test('NULL sort keys come last in both directions, and two windows that differ only in that place are two windows', () => {
    // The row 2 has the sort key NULL. Decision record 0003 puts NULL last unless the statement says otherwise.
    assert.deepEqual(rowsOf('SELECT id, ROW_NUMBER() OVER (ORDER BY n) AS a, ROW_NUMBER() OVER (ORDER BY n DESC) AS b, ROW_NUMBER() OVER (ORDER BY n DESC NULLS FIRST) AS c, ROW_NUMBER() OVER (ORDER BY n NULLS FIRST) AS d FROM t ORDER BY id'),
        [[1, 1, 4, 5, 2], [2, 5, 5, 1, 1], [3, 4, 1, 2, 5], [4, 3, 2, 3, 4], [5, 2, 3, 4, 3]]);
});

test('the value and the default of LAG get one common type', () => {
    assert.deepEqual(rowsOf("SELECT LAG(DATE '2026-03-01', 1, '2026-02-28') OVER (ORDER BY id) AS a, LAG(DATE '2026-03-01', 1, TIMESTAMP '2026-02-28 12:00:00') OVER (ORDER BY id) AS b FROM t WHERE id < 3 ORDER BY a"),
        [['2026-02-28', '2026-02-28 12:00:00'], ['2026-03-01', '2026-03-01 00:00:00']]);
});

test('a function that counts rows reports how many rows tie, and a sum over peers reports nothing', () => {
    const code = 'unstable_frame_order';
    assert.deepEqual(notesOf('SELECT ROW_NUMBER() OVER (PARTITION BY g ORDER BY day) AS place FROM t'), [[code, 2]]);
    assert.deepEqual(notesOf('SELECT LAG(id) OVER (ORDER BY g) AS before FROM t'), [[code, 3]]);
    // Without ORDER BY every row ties. Two functions over one window count its rows once, and two windows add up.
    assert.deepEqual(notesOf('SELECT ROW_NUMBER() OVER () AS place, LAG(id) OVER () AS before FROM t'), [[code, 5]]);
    assert.deepEqual(notesOf('SELECT ROW_NUMBER() OVER () AS place, LAG(id) OVER (ORDER BY day) AS before FROM t'), [[code, 9]]);
    assert.deepEqual(notesOf('SELECT ROW_NUMBER() OVER (ORDER BY day, id) AS place, LAG(id) OVER (PARTITION BY id) AS before FROM t'), []);
    assert.deepEqual(notesOf('SELECT SUM(n) OVER (ORDER BY day) AS s, SUM(n) OVER () AS every FROM t'), []);
    const [note] = createDatabase().querySync('SELECT ROW_NUMBER() OVER () AS place FROM t').diagnostics;
    assert.deepEqual([note.severity, note.operator], ['warning', 'window']);
    assert.match(note.message, /add a column to the ORDER BY of the window/);
});

test('every argument of a window function is computed once for each row, also a default that no row needs', () => {
    assert.deepEqual(notesOf('SELECT SUM(1 / 0) OVER (ORDER BY id) AS s FROM t'), [['division_by_zero', 5]]);
    assert.deepEqual(notesOf('SELECT LAG(id, 0, id / 0) OVER (ORDER BY id) AS s FROM t'), [['division_by_zero', 5]]);
    // The partition and the sort key belong to the window, so two functions over it compute them once.
    assert.deepEqual(notesOf('SELECT SUM(id) OVER (PARTITION BY 1 / 0 ORDER BY id) AS s, LAG(id) OVER (PARTITION BY 1 / 0 ORDER BY id) AS b FROM t'), [['division_by_zero', 5]]);
    failure('SELECT CASE WHEN id < 0 THEN SUM(2147483647 + id) OVER () END AS s FROM t', ERROR_CODES.NUMERIC_OVERFLOW, /./);
    assert.deepEqual(rowsOf('SELECT SUM(2147483647 + id) OVER () AS s FROM t LIMIT 0'), []);
});

test('a running sum of whole numbers is exact, and it fails when the sum of one frame leaves the range', () => {
    const largest = Number.MAX_SAFE_INTEGER;
    const database = new Database();
    database.register('w', [{ i: 1, v: largest }, { i: 2, v: -largest }, { i: 3, v: 3 }]);
    database.register('over', [{ i: 1, v: largest }, { i: 2, v: 2 }, { i: 3, v: -6 }]);
    assert.deepEqual(rowsOf('SELECT SUM(v) OVER (ORDER BY i) AS s FROM w', database), [[largest], [0], [3]]);
    // The sum of all three rows fits. The sum of the first two is 2 to the power of 53 plus 1, which a DOUBLE cannot hold.
    assert.deepEqual(rowsOf('SELECT SUM(v) OVER () AS s FROM over', database), [[largest - 4], [largest - 4], [largest - 4]]);
    failure('SELECT SUM(v) OVER (ORDER BY i) AS s FROM over', ERROR_CODES.NUMERIC_OVERFLOW, /SUM/, undefined, database);
});

test('columns with the names of parts of an object can be the partition, the order, and the argument', () => {
    const database = new Database();
    database.register('k', JSON.parse('[{"__proto__": 1, "constructor": "y", "toString": 3}, {"__proto__": 1, "constructor": "x", "toString": 4}, {"toString": 5}]'));
    assert.deepEqual(rowsOf('SELECT LAG("toString") OVER (PARTITION BY "__proto__" ORDER BY "constructor") AS v FROM k', database), [[4], [null], [null]]);
});

/* ### Size and limits ### */

test('windows over many batches give the results that a plain loop gives, through both drivers', async () => {
    // Grain: one row for each i. The partition 0 holds more than one piece of work, and a group of peers does too.
    const count = 3 * PIECE_ROWS + 77;
    const random = createRandom(5);
    const rows = Array.from({ length: count }, (_, i) => ({ i, g: i % 10 === 0 ? 1 + (i % 7) : 0, day: Math.floor(random() * 2), v: Math.floor(random() * 1000), u: Math.floor(random() * 1e9) }));
    const database = new Database();
    database.register('m', rows);
    const sql = 'SELECT i, SUM(v) OVER (PARTITION BY g ORDER BY day) AS s, ROW_NUMBER() OVER (PARTITION BY g ORDER BY u DESC, i) AS place FROM m';

    /** @type {Map<string, number>} */
    const sums = new Map();
    rows.forEach(({ g, day, v }) => {
        for (let later = day; later < 2; later += 1) {
            sums.set(`${g} ${later}`, (sums.get(`${g} ${later}`) ?? 0) + v);
        }
    });
    const places = new Array(count);
    /** @type {Map<number, number>} */
    const seen = new Map();
    [...rows].sort((left, right) => right.u - left.u || left.i - right.i).forEach(({ i, g }) => {
        seen.set(g, (seen.get(g) ?? 0) + 1);
        places[i] = seen.get(g);
    });
    for (const result of [database.querySync(sql), await database.query(sql)]) {
        const columns = result.toColumns();
        assert.equal(result.rowCount, count);
        rows.forEach(({ i, g, day }) => {
            if (columns.i[i] !== i || columns.s[i] !== sums.get(`${g} ${day}`) || columns.place[i] !== places[i]) {
                assert.fail(`Row ${i} is wrong.`);
            }
        });
    }
});

test('a window counts the memory that it holds and gives it back', () => {
    const rows = Array.from({ length: 50000 }, (_, i) => ({ i, k: i % 100 }));
    const statement = 'SELECT MAX(s) AS top FROM (SELECT SUM(i) OVER (PARTITION BY k ORDER BY i) AS s FROM m) AS q';
    // The scan, the rows, and a copy of the sort key and of the argument take 8 bytes each for a row. Three lists of row numbers take 12, and the result takes 8.
    for (const [memoryBytes, fits] of /** @type {Array<[number, boolean]>} */ ([[2200000, false], [2400000, true]])) {
        const database = new Database({ limits: { memoryBytes, timeMs: 30000 } });
        database.register('m', rows);
        if (fits) {
            // The memory of the first statement is free again when the second one starts.
            assert.equal(rowsOf(statement, database).length, 1);
            assert.equal(rowsOf(statement, database).length, 1);
        } else {
            failure(statement, ERROR_CODES.RESOURCE_LIMIT, /memory/, undefined, database);
            assert.deepEqual(rowsOf('SELECT COUNT(*) AS n FROM m', database), [[50000]]);
        }
    }
    // The text of the rows stays in memory, so it counts in full.
    const texts = new Database({ limits: { memoryBytes: 3000000, timeMs: 30000 } });
    texts.register('n', Array.from({ length: 2000 }, (_, i) => ({ i, note: `${i}`.padEnd(1000, 'x') })));
    assert.equal(rowsOf('SELECT ROW_NUMBER() OVER (ORDER BY i) AS place FROM n', texts).length, 2000);
    failure('SELECT MAX(i) AS top FROM (SELECT i, LAG(note) OVER (ORDER BY i) AS before FROM n) AS q', ERROR_CODES.RESOURCE_LIMIT, /memory/, undefined, texts);
});

test('the steps of a plan with windows give back all the memory that they reserve', () => {
    const catalog = createCatalog();
    const source = createObjectRowsSource('m', Array.from({ length: 5000 }, (_, i) => ({ i, k: `${i % 7}` })));
    catalog.put({ schema: DEFAULT_SCHEMA, name: 'm', kind: RELATION_KINDS.TABLE, columns: source.describe().schema, revision: 1, hidden: false, source });
    const { root } = prepareStatement('SELECT SUM(i) OVER (PARTITION BY k ORDER BY i) AS s, LAG(k) OVER (ORDER BY i DESC) AS b FROM m', undefined,
        { catalog, functions: createFunctionRegistry(BUILT_IN_FUNCTIONS), timeZone: createTimeZone('UTC'), weekStart: 0, now: () => 0, profile: NATIVE_PROFILE, profiles: PROFILES });
    const real = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 1e8, timeMs: 60000 } }).context;
    let held = 0;
    let most = 0;
    const context = {
        ...real,
        reserve(/** @type {number} */ bytes) { held += bytes; most = Math.max(most, held); real.reserve(bytes); },
        release(/** @type {number} */ bytes) { held -= bytes; real.release(bytes); }
    };
    // The driver closes the plan too.
    runPlan(root, context, () => {});
    assert.ok(most > 5000 * 8);
    assert.equal(held, 0);
});

test('a statement can be cancelled, and it meets its time limit, in the middle of one large partition', async () => {
    const batches = 120;
    const random = createRandom(9);
    const database = new Database();
    database.register('m', Array.from({ length: batches * 2048 }, () => ({ r: Math.floor(random() * 1e9) })));
    const sql = 'SELECT SUM(r) OVER (ORDER BY r) AS s FROM m';
    /** @param {number} stopAt @returns {{aborted: boolean, checks: number}} A signal that counts how often it is read, and that asks to stop after this many times. */
    const signalAt = (stopAt) => ({
        checks: 0,
        get aborted() {
            this.checks += 1;
            return this.checks > stopAt;
        }
    });
    const patient = signalAt(Infinity);
    database.querySync(sql, undefined, { signal: patient });
    // One check for each batch that is read and one for each that is returned. The others are inside the one partition.
    const inside = patient.checks - 2 * batches;
    assert.ok(inside > 30, `The driver could stop the statement only ${inside} times inside the partition.`);
    // Without a sort, only the work of the function itself is divided.
    const unsorted = signalAt(Infinity);
    database.querySync('SELECT SUM(r) OVER () AS s FROM m', undefined, { signal: unsorted });
    assert.ok(unsorted.checks - 2 * batches >= 2 * Math.floor(batches * 2048 / PIECE_ROWS), `The driver could stop the statement only ${unsorted.checks - 2 * batches} times.`);
    for (const stopAt of [batches + 10, batches + Math.floor(inside * 0.9)]) {
        const signal = signalAt(stopAt);
        assert.throws(() => database.querySync(sql, undefined, { signal }), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.CANCELLED.code);
        assert.equal(signal.checks, stopAt + 1);
    }
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 5);
    await assert.rejects(database.query(sql, undefined, { signal: controller.signal }), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.CANCELLED.code);
    const short = new Database({ limits: { memoryBytes: 512 * 1024 * 1024, timeMs: 1 } });
    short.register('m', Array.from({ length: 100000 }, (_, i) => ({ r: -i })));
    failure(sql, ERROR_CODES.RESOURCE_LIMIT, /time limit/, undefined, short);
});

test('the sort in pieces puts a part of a list in order, keeps ties as they are, and pauses in a large list', () => {
    const random = createRandom(3);
    for (const [length, distinct] of [[0, 1], [1, 1], [2, 2], [15, 4], [16, 100], [17, 100], [33, 3], [1000, 1000], [1000, 7], [100000, 5000], [100000, 1]]) {
        const keys = Array.from({ length }, () => Math.floor(random() * distinct));
        for (const arranged of [keys, [...keys].sort((a, b) => a - b), [...keys].sort((a, b) => b - a)]) {
            const start = Math.min(3, length);
            const end = length - Math.min(2, length - start);
            const rows = Int32Array.from({ length }, (_, row) => row);
            const expected = [...rows.slice(0, start), ...[...rows.slice(start, end)].sort((a, b) => arranged[a] - arranged[b] || a - b), ...rows.slice(end)];
            let pauses = 0;
            for (const _ of sortRows(rows, start, end, (left, right) => arranged[left] - arranged[right], new Int32Array(length))) {
                pauses += 1;
            }
            assert.deepEqual([...rows], expected, `${length} rows with ${distinct} different keys`);
            assert.ok(length < PIECE_ROWS || pauses >= Math.floor(length / PIECE_ROWS), `${pauses} pauses in ${length} rows`);
        }
    }
});

/* ### Definitions ### */

test('a definition alone adds a window function, and the part overFrame alone lets an aggregate run over a window', () => {
    const file = '../harness/fixtures/window-functions-by-definition.json';
    const fixture = JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
    const ranking = (/** @type {string} */ name, /** @type {string} */ returns, /** @type {import('../../src/core/functions.js').RankingFunction['value']} */ value) =>
        windowFunction(name, { args: [], returns, neverNull: true }, { form: 'ranking', countsRows: false, value });
    const added = [
        ranking('RANK', 'BIGINT', (place) => place.peerStart - place.partitionStart + 1),
        ranking('DENSE_RANK', 'BIGINT', (place) => place.peerNumber),
        ranking('PERCENT_RANK', 'DOUBLE', (place) => (place.partitionEnd - place.partitionStart === 1 ? 0 : (place.peerStart - place.partitionStart) / (place.partitionEnd - place.partitionStart - 1))),
        ranking('CUME_DIST', 'DOUBLE', (place) => (place.peerEnd - place.partitionStart) / (place.partitionEnd - place.partitionStart)),
        ...offsetFunction('LEAD', (place, offset) => place.row + offset),
        ...offsetFunction('FIRST_VALUE', (place) => place.partitionStart),
        ...offsetFunction('LAST_VALUE', (place) => place.peerEnd - 1)
    ];
    const counting = { init: () => ({ count: 0 }), step: (/** @type {{count: number}} */ state) => { state.count += 1; }, final: (/** @type {{count: number}} */ state) => state.count };
    const functions = createFunctionRegistry([
        ...BUILT_IN_FUNCTIONS.map((entry) => (entry.name === 'COUNT' ? { ...entry, implementation: { .../** @type {any} */ (entry.implementation), overFrame: counting } } : entry)),
        ...added
    ]);
    const catalog = createCatalog();
    for (const [name, table] of Object.entries(/** @type {Record<string, any>} */ (fixture.tables))) {
        const source = createObjectRowsSource(name, table.rows.map((/** @type {Array<any>} */ row) => Object.fromEntries(table.columns.map((/** @type {string} */ column, /** @type {number} */ index) =>
            [column, row[index] !== null && typeof row[index] === 'object' ? Number(row[index].number) : row[index]]))));
        catalog.put({ schema: DEFAULT_SCHEMA, name, kind: RELATION_KINDS.TABLE, columns: source.describe().schema, revision: 1, hidden: false, source });
    }
    for (const entry of fixture.cases) {
        const { root, columns } = prepareStatement(entry.sql, undefined, { catalog, functions, timeZone: createTimeZone('UTC'), weekStart: 0, now: () => 0, profile: NATIVE_PROFILE, profiles: PROFILES });
        /** @type {Array<Array<unknown>>} */
        const rows = [];
        const { context, diagnostics } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 1e8, timeMs: 60000 } });
        runPlan(root, context, (batch) => {
            for (let row = 0; row < batch.length; row += 1) {
                rows.push(batch.columns.map((column) => valueAt(column, row)));
            }
        });
        assert.equal(rows.length, entry.expected.length, entry.id);
        rows.forEach((row, index) => row.forEach((value, column) => {
            assert.ok(valuesAgree(value, entry.expected[index][column], columns[column].type.name), `Case "${entry.id}", row ${index + 1}: ${String(value)} and not ${String(entry.expected[index][column])}.`);
        }));
        // Peers share the result of a rank and of a count, so the order among them does not matter.
        assert.equal(diagnostics.length > 0, entry.id === 'first-last', entry.id);
    }
    assert.equal(functions.kindOf('rank'), FUNCTION_KINDS.WINDOW);

    // A definition can wait for a review, like that of any other function.
    const waiting = createFunctionRegistry(added.map((entry) => ({ ...entry, status: REVIEW_STATUSES.EXPERIMENTAL })));
    const environment = { catalog, functions: waiting, timeZone: createTimeZone('UTC'), weekStart: 0, now: () => 0, profile: NATIVE_PROFILE, profiles: PROFILES };
    const sql = 'SELECT RANK() OVER (ORDER BY id) AS r FROM walks';
    assert.deepEqual(prepareStatement(sql, undefined, environment).diagnostics.map((note) => [note.code, note.function]), [['experimental_function', 'RANK']]);
    assert.throws(() => prepareStatement(sql, undefined, { ...environment, allowExperimental: false }), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.UNSUPPORTED_FEATURE.code);
});
