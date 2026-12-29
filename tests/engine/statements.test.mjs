// This file is part of Tallykeet
// tests/engine/statements.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Tests for running statements: the result object, the rules of the native profile, diagnostics, lineage, errors, limits, and cancellation.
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


// The single-table probes in tests/harness compare the engine with a reference database.
// The tests here cover what a reference database cannot judge: the engine's own
// interface, the rules that the native profile sets on purpose, and every error.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Database, DIAGNOSTIC_CODES, ERROR_CODES, LINEAGE_KINDS, LINEAGE_ROLES, TallykeetError } from '../../src/index.js';
import { closestNames } from '../../src/core/names.js';
import { checkStatement } from '../../src/exec/driver.js';
import { MAX_ALIAS_EXPANSION, MAX_BOUND_DEPTH } from '../../src/plan/binder.js';

/**
 * Creates a Database with a small synthetic table.
 * Grain of emp: one row per employee. The last row has NULL in every column except id.
 * @param {import('../../src/database.js').DatabaseOptions} [options]
 * @returns {Database}
 */
function createDatabase(options) {
    const database = new Database(options);
    database.register('emp', [
        { id: 1, name: 'Ann', dept: 'A', salary: 100, bonus: null, rate: 1.5 },
        { id: 2, name: 'Bob', dept: 'A', salary: 200, bonus: 10, rate: 0 },
        { id: 3, name: 'Cy', dept: 'B', salary: 300, bonus: null, rate: 2.5 },
        { id: 4, name: 'Di', dept: 'B', salary: 300, bonus: 20, rate: null },
        { id: 5, name: null, dept: null, salary: null, bonus: null, rate: null }
    ]);
    return database;
}

/**
 * Checks that a statement fails with a given error code.
 * @param {Database} database
 * @param {string} sql
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} [pattern] What the message must say.
 * @returns {TallykeetError}
 */
function statementError(database, sql, definition, pattern) {
    try {
        database.querySync(sql);
    } catch (error) {
        assert.ok(error instanceof TallykeetError, `${sql}: ${String(error)}`);
        assert.equal(error.code, definition.code, `${sql}: ${error.message}`);
        if (pattern !== undefined) {
            assert.match(error.message, pattern, sql);
        }
        return error;
    }
    throw new assert.AssertionError({ message: `The statement did not fail: ${sql}` });
}

/** @param {Database} database @param {string} sql @returns {unknown} The one value of a statement that returns one row with one column. */
const valueOf = (database, sql) => Object.values(database.querySync(sql).toRows()[0])[0];

/* ### The result object ### */

test('a result describes its columns and gives its rows as objects or as columns', () => {
    const result = createDatabase().querySync('SELECT id, name, salary / 2 AS half, bonus, salary > 150 AS high FROM emp ORDER BY id');
    assert.equal(result.rowCount, 5);
    assert.deepEqual(result.columns.map((column) => [column.position, column.name, column.type.name, column.nullable]), [
        [1, 'id', 'INTEGER', false], [2, 'name', 'TEXT', true], [3, 'half', 'DOUBLE', true], [4, 'bonus', 'INTEGER', true], [5, 'high', 'BOOLEAN', true]
    ]);
    assert.deepEqual(result.toRows()[1], { id: 2, name: 'Bob', half: 100, bonus: 10, high: true });
    assert.deepEqual(result.toRows()[4], { id: 5, name: null, half: null, bonus: null, high: null });
    const columns = result.toColumns();
    assert.ok(columns.id instanceof Int32Array);
    assert.deepEqual([...(/** @type {Int32Array} */ (columns.id))], [1, 2, 3, 4, 5]);
    assert.deepEqual(columns.bonus, [null, 10, null, 20, null]);
    assert.deepEqual(columns.high, [false, true, true, true, null]);
    assert.deepEqual(columns.name, ['Ann', 'Bob', 'Cy', 'Di', null]);
});

test('a result with no rows still has its columns', () => {
    const result = createDatabase().querySync('SELECT id, name FROM emp WHERE id < 0');
    assert.equal(result.rowCount, 0);
    assert.deepEqual(result.columns.map((column) => column.name), ['id', 'name']);
    assert.deepEqual(result.toRows(), []);
    assert.ok(result.toColumns().id instanceof Int32Array);
});

test('a column of DOUBLE or BIGINT values without NULL comes back as a Float64Array', () => {
    const columns = createDatabase().querySync('SELECT salary * 1e0 AS d, id + 5000000000 AS big FROM emp WHERE id <= 2 ORDER BY id').toColumns();
    assert.ok(columns.d instanceof Float64Array && columns.big instanceof Float64Array);
    assert.deepEqual([...(/** @type {Float64Array} */ (columns.big))], [5000000001, 5000000002]);
});

test('a column without an alias is named after the table column, or after the expression as written', () => {
    const database = createDatabase();
    assert.deepEqual(database.querySync('SELECT ID, e.NAME, salary + 1, COUNT ( * ) FROM emp e GROUP BY id, name, salary').columns.map((column) => column.name), ['id', 'name', 'salary + 1', 'COUNT ( * )']);
    assert.deepEqual(database.querySync('SELECT *, id AS again FROM emp').columns.map((column) => column.name), ['id', 'name', 'dept', 'salary', 'bonus', 'rate', 'again']);
    assert.deepEqual(database.querySync('SELECT e.* FROM emp AS e').columns.length, 6);
    statementError(database, 'SELECT id, id FROM emp', ERROR_CODES.NOT_IMPLEMENTED, /two columns that are both named "id"/);
    statementError(database, 'SELECT id AS n, name AS n FROM emp', ERROR_CODES.NOT_IMPLEMENTED, /two columns that are both named "n"/);
    statementError(database, 'SELECT *, id FROM emp', ERROR_CODES.NOT_IMPLEMENTED, /two columns that are both named "id"/);
    statementError(database, 'SELECT emp.* FROM emp e', ERROR_CODES.UNKNOWN_RELATION, /no table that it calls "emp"/);
    statementError(database, 'SELECT *', ERROR_CODES.PARSE_ERROR, /asterisk needs a table/);
    statementError(database, 'SELECT UPPER(*) FROM emp', ERROR_CODES.PARSE_ERROR, /asterisk cannot be the argument of UPPER/);
    statementError(database, 'SELECT 1 + * FROM emp', ERROR_CODES.PARSE_ERROR, /asterisk can stand only for a whole item/);
});

test('a column labelled __proto__ is an ordinary key of each row', () => {
    const rows = createDatabase().querySync('SELECT id AS "__proto__", name AS "constructor" FROM emp WHERE id = 1').toRows();
    assert.equal(Object.getPrototypeOf(rows[0]), Object.prototype);
    assert.deepEqual(Object.entries(Object.getOwnPropertyDescriptors(rows[0])).map(([key, descriptor]) => [key, descriptor.value]), [['__proto__', 1], ['constructor', 'Ann']]);
});

test('query gives the same result as querySync', async () => {
    const database = createDatabase();
    for (const sql of ['SELECT dept, COUNT(*) AS n, AVG(salary) AS mean FROM emp GROUP BY dept ORDER BY dept', 'SELECT id, salary / bonus AS ratio FROM emp ORDER BY id DESC LIMIT 3']) {
        const asynchronous = await database.query(sql);
        const synchronous = database.querySync(sql);
        assert.deepEqual(asynchronous.toRows(), synchronous.toRows(), sql);
        assert.deepEqual(asynchronous.columns, synchronous.columns, sql);
        assert.deepEqual(asynchronous.diagnostics, synchronous.diagnostics, sql);
    }
});

/* ### Lineage ### */

test('each result column records the table columns behind it, with a role and a kind', () => {
    const result = createDatabase().querySync(
        "SELECT dept AS d, SUM(salary + bonus) AS paid, CASE WHEN MAX(rate) > 1 THEN 'x' ELSE dept END AS mark FROM emp WHERE id > 0 GROUP BY dept ORDER BY MIN(name)");
    const edgesOf = (/** @type {number} */ index) => result.columns[index].lineage.map((edge) => `${edge.sourceRelation}.${edge.sourceColumn} ${edge.role} ${edge.kind}`);
    const shared = ['emp.id filter expression', 'emp.dept group expression', 'emp.name order expression'];
    assert.deepEqual(edgesOf(0), ['emp.dept value copy', ...shared]);
    assert.deepEqual(edgesOf(1), ['emp.salary value aggregate', 'emp.bonus value aggregate', ...shared]);
    assert.deepEqual(edgesOf(2), ['emp.rate condition aggregate', 'emp.dept value expression', ...shared]);
    assert.deepEqual(result.columns[1].lineage[0], {
        relation: '', column: 'paid', ordinal: 2, sourceRelation: 'emp', sourceColumn: 'salary', role: LINEAGE_ROLES.VALUE, kind: LINEAGE_KINDS.AGGREGATE, hop: 1, via: []
    });
    assert.deepEqual(createDatabase().querySync('SELECT 1 AS one').columns[0].lineage, []);
});

/* ### Rules of the native profile, from decision record 0003 ### */

test('the operator + joins two text values, and text plus a number is an error', () => {
    const database = createDatabase();
    assert.equal(valueOf(database, "SELECT 'a' + 'b' AS v"), 'ab');
    assert.equal(valueOf(database, "SELECT 'a' + name AS v FROM emp WHERE id = 5"), null);
    assert.equal(valueOf(database, "SELECT NULL || 'a' AS v"), null);
    assert.equal(valueOf(database, 'SELECT NULL || NULL AS v'), null);
    const error = statementError(database, "SELECT 'a' + 1 AS v", ERROR_CODES.TYPE_MISMATCH, /operator \+ needs two numbers, and it was given values of the types TEXT and INTEGER/);
    assert.match(String(error.suggestion), /Text plus a number is an error/);
    statementError(database, "SELECT 'a' || 1 AS v", ERROR_CODES.TYPE_MISMATCH, /operator \|\| joins two text values/);
});

test('a division by zero gives NULL and a diagnostic that counts the rows', () => {
    const result = createDatabase().querySync('SELECT id, salary / rate AS per_rate, 10 / (id - id) AS never FROM emp ORDER BY id');
    assert.deepEqual(result.toRows().map((row) => [row.per_rate, row.never]), [[100 / 1.5, null], [null, null], [120, null], [null, null], [null, null]]);
    assert.deepEqual(result.diagnostics, [{
        code: DIAGNOSTIC_CODES.DIVISION_BY_ZERO, severity: 'warning', count: 6, message: 'A division by zero gave NULL. Under the native profile that is not an error.'
    }]);
});

test('CASE and COALESCE compute a branch only for the rows that take it, so a skipped division reports nothing', () => {
    const database = createDatabase();
    const guarded = database.querySync('SELECT id, CASE WHEN rate <> 0 THEN salary / rate ELSE -1 END AS v FROM emp ORDER BY id');
    assert.deepEqual(guarded.toRows().map((row) => row.v), [100 / 1.5, -1, 120, -1, -1]);
    assert.deepEqual(guarded.diagnostics, []);
    const fallback = database.querySync('SELECT id, COALESCE(bonus, salary / 0) AS v FROM emp ORDER BY id');
    assert.deepEqual(fallback.toRows().map((row) => row.v), [null, 10, null, 20, null]);
    assert.deepEqual(fallback.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.count]), [[DIAGNOSTIC_CODES.DIVISION_BY_ZERO, 2]]);
});

test('AND and OR compute their right side only for the rows that the left side does not decide', () => {
    const database = new Database();
    // FALSE decides AND, and TRUE decides OR. The right side would leave the range of an INTEGER, and it is not computed.
    assert.deepEqual(database.querySync('SELECT (FALSE AND 2147483647 + 1 > 0) AS a, (TRUE OR 2147483647 + 1 > 0) AS b').toRows(), [{ a: false, b: true }]);
    // TRUE and NULL do not decide AND, and FALSE and NULL do not decide OR, so the right side is computed and fails.
    for (const sql of ['SELECT (TRUE AND 2147483647 + 1 > 0) AS v', 'SELECT (NULL AND 2147483647 + 1 > 0) AS v', 'SELECT (FALSE OR 2147483647 + 1 > 0) AS v', 'SELECT (NULL OR 2147483647 + 1 > 0) AS v']) {
        statementError(database, sql, ERROR_CODES.NUMERIC_OVERFLOW);
    }
    // The left side is always computed, so a condition guards only what stands to its right.
    statementError(database, 'SELECT (2147483647 + 1 > 0 AND FALSE) AS v', ERROR_CODES.NUMERIC_OVERFLOW);

    // Grain: one row for each id. The last value of n makes n + 2147483640 leave the range of an INTEGER.
    database.register('t', [{ id: 1, n: 0 }, { id: 2, n: 5 }, { id: 3, n: null }, { id: 4, n: -3 }, { id: 5, n: 2147483647 }]);
    assert.deepEqual(database.querySync('SELECT id FROM t WHERE n < 10 AND n + 2147483640 > 0 ORDER BY id').toRows(), [{ id: 1 }, { id: 2 }, { id: 4 }]);
    statementError(database, 'SELECT id FROM t WHERE n + 2147483640 > 0 AND n < 10 ORDER BY id', ERROR_CODES.NUMERIC_OVERFLOW);
    assert.deepEqual(database.querySync('SELECT id FROM t WHERE n >= 10 OR n + 2147483640 > 0 ORDER BY id').toRows(), [{ id: 1 }, { id: 2 }, { id: 4 }, { id: 5 }]);

    // A guarded division is not computed for the row with zero, so no diagnostic counts that row.
    const guarded = database.querySync('SELECT id FROM t WHERE n <> 0 AND 10 / n > 1 ORDER BY id');
    assert.deepEqual(guarded.toRows(), [{ id: 2 }]);
    assert.deepEqual(guarded.diagnostics, []);
    const unguarded = database.querySync('SELECT id FROM t WHERE 10 / n > 1 AND n <> 0 ORDER BY id');
    assert.deepEqual(unguarded.toRows(), [{ id: 2 }]);
    assert.deepEqual(unguarded.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.count]), [['division_by_zero', 1]]);

    // The three-valued answers stay the same when the right side is computed for some rows only.
    // Grain: one row for each pair of a left value and a divisor. The right side is TRUE for 5, FALSE for 20, and NULL for 0 and for NULL.
    const sides = [true, false, null].flatMap((flag) => [5, 20, 0, null].map((d) => ({ flag, d })));
    database.register('sides', sides.map((row, index) => ({ id: index, ...row })));
    const right = (/** @type {number|null} */ d) => (d === null || d === 0 ? null : 10 / d > 1);
    const and = (/** @type {boolean|null} */ a, /** @type {boolean|null} */ b) => (a === false || b === false ? false : a === null || b === null ? null : true);
    const or = (/** @type {boolean|null} */ a, /** @type {boolean|null} */ b) => (a === true || b === true ? true : a === null || b === null ? null : false);
    const logic = database.querySync('SELECT (flag AND 10 / d > 1) AS both, (flag OR 10 / d > 1) AS either FROM sides ORDER BY id');
    assert.deepEqual(logic.toRows(), sides.map((row) => ({ both: and(row.flag, right(row.d)), either: or(row.flag, right(row.d)) })));
    // AND divides in the rows where flag is TRUE or NULL, and OR in the rows where it is FALSE or NULL. Each of those has one row with zero.
    assert.deepEqual(logic.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.count]), [['division_by_zero', 4]]);
});

test('a result that leaves the range of its type is an error and never wraps around', () => {
    const database = createDatabase();
    database.register('edges', [{ small: -2147483648, large: 2147483647, huge: 9007199254740991, empty: null }]);
    for (const sql of ['SELECT large + 1 AS v FROM edges', 'SELECT small - 1 AS v FROM edges', 'SELECT large * 2 AS v FROM edges', 'SELECT -small AS v FROM edges']) {
        statementError(database, sql, ERROR_CODES.NUMERIC_OVERFLOW, /too large for the type INTEGER/);
    }
    statementError(database, 'SELECT huge + 1 AS v FROM edges', ERROR_CODES.NUMERIC_OVERFLOW, /too large for the type BIGINT/);
    statementError(database, 'SELECT SUM(huge + huge * 0) + SUM(huge) AS v FROM edges', ERROR_CODES.NUMERIC_OVERFLOW, /too large for the type BIGINT/);
    assert.equal(valueOf(database, 'SELECT large + 1e0 AS v FROM edges'), 2147483648);
    assert.equal(valueOf(database, 'SELECT large + empty AS v FROM edges'), null);
    assert.equal(valueOf(database, 'SELECT -2147483648 AS v'), -2147483648);
    assert.equal(valueOf(database, 'SELECT 1e308 * 10 AS v'), Infinity);
});

test('SUM of whole numbers is an error when it leaves the range a BIGINT holds exactly', () => {
    const database = new Database();
    database.register('t', [{ v: 9007199254740991 }, { v: 9007199254740991 }, { v: null }]);
    statementError(database, 'SELECT SUM(v) AS total FROM t', ERROR_CODES.NUMERIC_OVERFLOW, /result of SUM is too large for the type BIGINT/);
    assert.equal(valueOf(database, 'SELECT AVG(v) AS mean FROM t'), 9007199254740991);
});

test('SUM and AVG of whole numbers are exact when the sum passes the range of a BIGINT on the way', () => {
    const largest = 9007199254740991;
    const database = new Database();
    // The sum is 2 in every order of the rows, although it is above the range after the first two rows of the first table.
    database.register('rising', [{ v: largest }, { v: 2 }, { v: -largest }]);
    database.register('falling', [{ v: -largest }, { v: largest }, { v: 2 }]);
    for (const table of ['rising', 'falling']) {
        assert.equal(valueOf(database, `SELECT SUM(v) AS total FROM ${table}`), 2);
        assert.equal(valueOf(database, `SELECT AVG(v) AS mean FROM ${table}`), 2 / 3);
    }

    // 6,000 rows in three groups. Each group repeats four values whose sum is the negative of the group number,
    // and the sum of a group is twice outside the range inside every repeat.
    const repeat = (/** @type {number} */ group) => [largest, largest - group, -largest, -largest];
    database.register('many', Array.from({ length: 6000 }, (_, row) => ({ g: row % 3, v: repeat(row % 3)[Math.floor(row / 3) % 4] })));
    assert.deepEqual(database.querySync('SELECT g, SUM(v) AS total, AVG(v) AS mean, COUNT(v) AS n FROM many GROUP BY g ORDER BY g').toRows(), [
        { g: 0, total: 0, mean: 0, n: 2000 },
        { g: 1, total: -500, mean: -0.25, n: 2000 },
        { g: 2, total: -1000, mean: -0.5, n: 2000 }
    ]);
});

test('numbers in a statement have the type their form gives them', () => {
    const database = createDatabase();
    const typeOf = (/** @type {string} */ expression) => database.querySync(`SELECT ${expression} AS v`).columns[0].type.name;
    assert.deepEqual(['1', '2147483647', '2147483648', '-2147483648', '1e0', '1.5e0', '5 / 2', '2 * 3', 'NULL', "'x'", 'TRUE', '1 = 1', 'COALESCE(NULL, 1, 2e0)'].map(typeOf),
        ['INTEGER', 'INTEGER', 'BIGINT', 'INTEGER', 'DOUBLE', 'DOUBLE', 'DOUBLE', 'INTEGER', 'NULL', 'TEXT', 'BOOLEAN', 'BOOLEAN', 'DOUBLE']);
    assert.deepEqual(database.querySync('SELECT 1.50 AS v').columns[0].type, { name: 'DECIMAL', precision: 3, scale: 2 });
    const decimal = statementError(database, 'SELECT 1234567890.123456 AS v', ERROR_CODES.NOT_IMPLEMENTED, /number with a decimal point and more than 15 digits/);
    assert.match(String(decimal.suggestion), /1\.5e0/);
    statementError(database, 'SELECT 99999999999999999999 AS v', ERROR_CODES.NOT_IMPLEMENTED, /whole number above 9007199254740991/);
    statementError(database, 'SELECT 1e999 AS v', ERROR_CODES.NUMERIC_OVERFLOW, /too large for the type DOUBLE/);
});

// DuckDB 2.0.1 returned the same rows for the six statements of this test on 2026-12-27.
test('a value that is not a number equals itself, sorts after every number, and forms one group', () => {
    const database = new Database();
    database.register('t', [{ id: 1, v: NaN }, { id: 2, v: 1.5 }, { id: 3, v: null }, { id: 4, v: -Infinity }, { id: 5, v: NaN }, { id: 6, v: Infinity }, { id: 7, v: -0 }, { id: 8, v: 0 }]);
    assert.deepEqual(database.querySync('SELECT id FROM t ORDER BY v, id').toRows().map((row) => row.id), [4, 7, 8, 2, 6, 1, 5, 3]);
    assert.deepEqual(database.querySync('SELECT id FROM t ORDER BY v DESC, id').toRows().map((row) => row.id), [1, 5, 6, 2, 7, 8, 4, 3]);
    assert.deepEqual(database.querySync('SELECT id FROM t WHERE v = v ORDER BY id').toRows().map((row) => row.id), [1, 2, 4, 5, 6, 7, 8]);
    assert.deepEqual(database.querySync('SELECT id FROM t WHERE v > 1e300 ORDER BY id').toRows().map((row) => row.id), [1, 5, 6]);
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n FROM t GROUP BY v ORDER BY n DESC, v').toRows().map((row) => row.n), [2, 2, 1, 1, 1, 1]);
    const extremes = database.querySync('SELECT MIN(v) AS lo, MAX(v) AS hi FROM t').toRows()[0];
    assert.equal(extremes.lo, -Infinity);
    assert.ok(Number.isNaN(extremes.hi));
});

/* ### Alias reuse, from section 9.4 of the specification ### */

test('using a SELECT alias elsewhere in the statement adds a diagnostic, and ORDER BY does not', () => {
    const database = createDatabase();
    const reused = database.querySync('SELECT salary * 2 AS doubled, doubled + 1 AS more FROM emp WHERE doubled > 300 ORDER BY more');
    assert.deepEqual(reused.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity, diagnostic.count]), [[DIAGNOSTIC_CODES.ALIAS_REUSE, 'information', 2]]);
    assert.deepEqual(database.querySync('SELECT salary * 2 AS doubled FROM emp ORDER BY doubled').diagnostics, []);
    statementError(database, 'SELECT more + 1 AS first, salary AS more FROM emp', ERROR_CODES.UNKNOWN_COLUMN, /no column named "more"/);
    const inWhere = statementError(database, 'SELECT dept, SUM(salary) AS total FROM emp WHERE total > 1 GROUP BY dept', ERROR_CODES.GROUPING_ERROR, /aggregate SUM cannot be used in WHERE/);
    assert.match(String(inWhere.suggestion), /HAVING/);
});

test('aliases that build on each other are refused once their expressions grow past the limit', () => {
    const database = createDatabase();
    // Each item adds the alias before it to itself, so the expression behind the last alias doubles with every item.
    const doubling = (/** @type {number} */ links) => `SELECT 1 AS a0${Array.from({ length: links }, (_, index) => `, a${index} + a${index} AS a${index + 1}`).join('')}`;
    assert.equal(database.querySync(doubling(8)).toRows()[0].a8, 256);
    for (const links of [16, 40, 150]) {
        const error = statementError(database, doubling(links), ERROR_CODES.RESOURCE_LIMIT, new RegExp(`expressions grow past ${MAX_ALIAS_EXPANSION} parts`));
        assert.match(String(error.suggestion), /Use an alias in fewer places/);
        assert.ok(error.position !== undefined);
    }
    statementError(database, `${doubling(40)} FROM emp WHERE a40 > 0`, ERROR_CODES.RESOURCE_LIMIT);
});

test('a chain of aliases that nests too deep is refused and never overflows the call stack', () => {
    const database = createDatabase();
    // Each item names the alias before it once, so the expression gains a level with every item and never doubles.
    const chain = (/** @type {number} */ links, /** @type {(alias: string) => string} */ step) =>
        `SELECT TRUE AS a0${Array.from({ length: links }, (_, index) => `, ${step(`a${index}`)} AS a${index + 1}`).join('')} WHERE a${links}`;
    assert.equal(database.querySync(chain(100, (alias) => alias)).rowCount, 1);
    for (const links of [MAX_BOUND_DEPTH, 3000, 9000]) {
        const error = statementError(database, chain(links, (alias) => alias), ERROR_CODES.RESOURCE_LIMIT, new RegExp(`nests more than ${MAX_BOUND_DEPTH} parts`));
        assert.match(String(error.suggestion), /shorter chain of aliases/);
        assert.ok(error.position !== undefined);
    }
    statementError(database, chain(3000, (alias) => `NOT ${alias}`), ERROR_CODES.RESOURCE_LIMIT, /nests more than/);

    // Two aliases that are each close to the deepest expression the parser accepts stay under the limit together.
    const deep = `SELECT ${'NOT '.repeat(190)}TRUE AS a0, ${'NOT '.repeat(190)}a0 AS a1`;
    assert.equal(database.querySync(deep).toRows()[0].a1, true);
});

/* ### Errors ### */

test('an unknown name is an error that suggests a close name', () => {
    const database = createDatabase();
    assert.match(String(statementError(database, 'SELECT id FROM emps', ERROR_CODES.UNKNOWN_RELATION, /no table named "emps"/).suggestion), /Did you mean "emp"\?/);
    assert.match(String(statementError(database, 'SELECT id FROM completely_different', ERROR_CODES.UNKNOWN_RELATION).suggestion), /register/);
    assert.match(String(statementError(database, 'SELECT nme FROM emp', ERROR_CODES.UNKNOWN_COLUMN, /table "emp" has no column named "nme"/).suggestion), /Did you mean "name"\?/);
    assert.match(String(statementError(database, 'SELECT UPER(name) FROM emp', ERROR_CODES.UNKNOWN_FUNCTION, /no function named "UPER"/).suggestion), /Did you mean "UPPER"\?/);
    statementError(database, 'SELECT x.id FROM emp', ERROR_CODES.UNKNOWN_RELATION, /no table that it calls "x"/);
    statementError(database, 'SELECT id', ERROR_CODES.UNKNOWN_COLUMN, /statement has no FROM/);
    statementError(database, 'SELECT id FROM other.emp', ERROR_CODES.UNKNOWN_RELATION);
    statementError(database, 'SELECT a.b.c.d FROM emp', ERROR_CODES.NOT_IMPLEMENTED, /schema name or inside a nested value/);
});

test('a statement with 130,000 items runs, and so does one that orders by 20,000 names', () => {
    const database = createDatabase();
    // More items than one call can take as arguments on the platforms the engine runs on.
    const width = 130000;
    const constants = database.querySync(`SELECT ${Array.from({ length: width }, (_, index) => `1 AS a${index}`).join(', ')}`).toRows();
    assert.equal(Object.keys(constants[0]).length, width);
    const counts = database.querySync(`SELECT ${Array.from({ length: width }, (_, index) => `COUNT(id) AS a${index}`).join(', ')} FROM emp`).toRows();
    assert.equal(Object.keys(counts[0]).length, width);
    assert.equal(counts[0].a0, counts[0][`a${width - 1}`]);

    // Every name in ORDER BY is looked up among the 20,000 result columns.
    const names = Array.from({ length: 20000 }, (_, index) => `a${index}`);
    const ordered = database.querySync(`SELECT ${names.map((name, index) => `${index === 0 ? '-id' : 'id'} AS ${name}`).join(', ')} FROM emp ORDER BY ${names.join(', ')}`).toRows();
    const ids = ordered.map((row) => row.a1);
    assert.ok(ids.length > 1);
    assert.deepEqual(ids, [...ids].sort((left, right) => Number(right) - Number(left)));
});

test('the search for a close name does a bounded amount of work, whatever the names are', () => {
    // Two names of 6,000 characters that differ in the last one. Comparing them takes 36 million steps, so the search leaves them out.
    const long = 'n'.repeat(6000);
    assert.deepEqual(closestNames(`${long}b`, [`${long}a`]), []);
    const error = statementError(createDatabase(), `SELECT 1 AS ${long}a, ${long}b AS other FROM emp`, ERROR_CODES.UNKNOWN_COLUMN);
    assert.equal(error.suggestion, undefined);

    // A name that is much longer or shorter than the wanted one is not compared at all.
    assert.deepEqual(closestNames('steps', ['step', 'stepstepstep']), ['step']);

    // 20,000 names of the same length as the wanted one use up the work of one search. A close name before them is found, and one after them is not.
    const others = Array.from({ length: 20000 }, (_, index) => `zzzzzzzzz${String(index).padStart(5, '0')}`);
    assert.deepEqual(closestNames('participant_ix', ['participant_id', ...others]), ['participant_id']);
    assert.deepEqual(closestNames('participant_ix', [...others, 'participant_id']), []);
});

test('two columns whose names differ only in letter case are told apart by an exact name', () => {
    const database = new Database();
    database.register('t', [{ Ab: 1, aB: 2 }]);
    assert.deepEqual(database.querySync('SELECT Ab AS first, "aB" AS second FROM t').toRows(), [{ first: 1, second: 2 }]);
    const error = statementError(database, 'SELECT ab FROM t', ERROR_CODES.AMBIGUOUS_COLUMN, /more than one column that "ab" can mean/);
    assert.match(String(error.suggestion), /same letter case/);
});

test('two SELECT aliases whose names differ only in letter case are told apart by an exact name', () => {
    const database = new Database();
    assert.deepEqual(database.querySync('SELECT 1 AS a, 2 AS A, a + 10 AS x, A + 10 AS y').toRows(), [{ a: 1, A: 2, x: 11, y: 12 }]);
    assert.equal(database.querySync('SELECT TRUE AS a, FALSE AS A WHERE A').rowCount, 0);
    assert.equal(database.querySync('SELECT TRUE AS a, FALSE AS A WHERE a').rowCount, 1);
    assert.deepEqual(database.querySync('SELECT 2 AS n, 3 AS N GROUP BY N, n HAVING N > n').toRows(), [{ n: 2, N: 3 }]);
    // The second item sees only the alias before it, so a name in any letter case means that alias.
    assert.deepEqual(database.querySync('SELECT 1 AS Ab, AB + 1 AS aB, "aB" + 1 AS c').toRows(), [{ Ab: 1, aB: 2, c: 3 }]);
    for (const sql of ['SELECT 1 AS Ab, 2 AS aB, ab + 1 AS c', 'SELECT 1 AS Ab, 2 AS aB WHERE AB > 0']) {
        const error = statementError(database, sql, ERROR_CODES.AMBIGUOUS_COLUMN, /more than one alias that "(ab|AB)" can mean/);
        assert.match(String(error.suggestion), /same letter case/);
        assert.ok(error.position !== undefined);
    }
});

test('values of types that do not fit together are an error that names the types and no value', () => {
    const database = createDatabase();
    const cases = [
        ["SELECT id FROM emp WHERE id = '1'", /operator = cannot compare values of the types INTEGER and TEXT/],
        ["SELECT id FROM emp WHERE name IN ('Ann', 2)", /IN cannot compare a value of the type TEXT with a value of the type INTEGER/],
        ['SELECT id FROM emp WHERE salary', /WHERE needs a condition that is true or false, and it was given a value of the type INTEGER/],
        ['SELECT id FROM emp GROUP BY id HAVING id', /HAVING needs a condition/],
        ['SELECT id FROM emp WHERE NOT salary', /NOT needs a condition/],
        ['SELECT id FROM emp WHERE salary AND TRUE', /AND needs two conditions/],
        ['SELECT -name FROM emp', /sign - needs a number/],
        ['SELECT salary * name FROM emp', /operator \* needs two numbers/],
        ['SELECT TRUE + 1 AS v', /operator \+ needs two numbers/],
        ["SELECT CASE WHEN id = 1 THEN 1 ELSE 'x' END FROM emp", /THEN and ELSE in a CASE expression need one common type/],
        ['SELECT CASE WHEN salary THEN 1 END FROM emp', /WHEN needs a condition/],
        ["SELECT COALESCE(salary, 'none') FROM emp", /values of COALESCE need one common type/],
        ['SELECT COALESCE() FROM emp', /COALESCE needs at least one value/],
        ['SELECT NULLIF(salary) FROM emp', /NULLIF needs two values of one type/],
        ['SELECT UPPER(salary) FROM emp', /function UPPER does not take \(INTEGER\)\. It takes \(TEXT\)/],
        ['SELECT UPPER(name, name) FROM emp', /function UPPER does not take \(TEXT, TEXT\)/],
        ['SELECT SUM(name) FROM emp', /function SUM does not take \(TEXT\)/],
        ['SELECT SUM(*) FROM emp', /function SUM does not take no arguments/]
    ];
    for (const [sql, pattern] of cases) {
        const error = statementError(database, sql, ERROR_CODES.TYPE_MISMATCH, pattern);
        assert.ok(error.position !== undefined, sql);
        assert.equal(error.profile, 'native', sql);
    }
});

test('a column that is neither grouped nor aggregated is an error, and so is an aggregate in the wrong place', () => {
    const database = createDatabase();
    const loose = statementError(database, 'SELECT name, COUNT(*) FROM emp GROUP BY dept', ERROR_CODES.GROUPING_ERROR, /column "name" has to appear in GROUP BY or inside an aggregate/);
    assert.match(String(loose.suggestion), /Add "name" to GROUP BY/);
    statementError(database, 'SELECT id, COUNT(*) FROM emp', ERROR_CODES.GROUPING_ERROR, /column "id"/);
    statementError(database, 'SELECT dept FROM emp GROUP BY dept ORDER BY salary', ERROR_CODES.GROUPING_ERROR, /column "salary"/);
    statementError(database, 'SELECT dept FROM emp GROUP BY dept HAVING salary > 1', ERROR_CODES.GROUPING_ERROR, /column "salary"/);
    statementError(database, 'SELECT id FROM emp WHERE COUNT(*) > 1', ERROR_CODES.GROUPING_ERROR, /aggregate COUNT cannot be used in WHERE/);
    statementError(database, 'SELECT COUNT(*) FROM emp GROUP BY MAX(id)', ERROR_CODES.GROUPING_ERROR, /aggregate MAX cannot be used in GROUP BY/);
    statementError(database, 'SELECT SUM(MAX(id)) FROM emp', ERROR_CODES.GROUPING_ERROR, /aggregate MAX cannot be used inside another aggregate/);
    statementError(database, 'SELECT dept, COUNT(*) FROM emp GROUP BY 1', ERROR_CODES.NOT_IMPLEMENTED, /group by the position of a column/);
    statementError(database, 'SELECT dept FROM emp ORDER BY 1', ERROR_CODES.NOT_IMPLEMENTED, /order by the position of a column/);
    assert.deepEqual(database.querySync('SELECT dept, salary + 1 AS next FROM emp GROUP BY dept, salary + 1 ORDER BY dept, next').toRows(),
        [{ dept: 'A', next: 101 }, { dept: 'A', next: 201 }, { dept: 'B', next: 301 }, { dept: null, next: null }]);
});

test('no error of a statement repeats a value from the statement or from the data', () => {
    const database = createDatabase();
    const secret = 'participant-0001';
    database.register('private', [{ code: secret, amount: 987654321 }]);
    const statements = [
        `SELECT '${secret}', '${secret}'`,
        `SELECT amount + 987654321, amount + 987654321 FROM private`,
        `SELECT code + 987654321 FROM private WHERE code = '${secret}'`,
        `SELECT amount FROM private WHERE code = 987654321`,
        `SELECT missing FROM private WHERE code = '${secret}'`,
        `SELECT amount * 987654321 FROM private`,
        `SELECT amount / 0 FROM private WHERE code = '${secret}' AND UPPER(amount) = '${secret}'`
    ];
    for (const sql of statements) {
        assert.throws(() => database.querySync(sql), (error) => {
            assert.ok(error instanceof TallykeetError, sql);
            assert.ok(!error.message.includes(secret) && !error.message.includes('987654321'), error.message);
            assert.ok(error.suggestion === undefined || (!error.suggestion.includes(secret) && !error.suggestion.includes('987654321')), String(error.suggestion));
            return true;
        }, sql);
    }
});

/* ### Arguments, limits, and cancellation ### */

test('the arguments of a statement are checked', async () => {
    const database = createDatabase();
    assert.deepEqual(database.querySync('SELECT 1 AS one', []).toRows(), [{ one: 1 }]);
    assert.deepEqual(database.querySync('SELECT 1 AS one', {}, {}).toRows(), [{ one: 1 }]);
    const invalid = (/** @type {() => unknown} */ call, /** @type {{code: string}} */ definition, /** @type {RegExp} */ pattern) => assert.throws(call, (error) => {
        assert.ok(error instanceof TallykeetError);
        assert.equal(error.code, definition.code);
        assert.match(error.message, pattern);
        return true;
    });
    invalid(() => database.querySync(/** @type {any} */ (5)), ERROR_CODES.INVALID_ARGUMENT, /statement must be text/);
    invalid(() => database.querySync('SELECT 1 AS one', [1]), ERROR_CODES.INVALID_ARGUMENT, /has 0 parameters, and the array holds 1 value/);
    invalid(() => database.querySync('SELECT 1 AS one', /** @type {any} */ ('a')), ERROR_CODES.INVALID_ARGUMENT, /parameters of a statement must be an array or an object/);
    invalid(() => database.querySync('SELECT 1 AS one', undefined, { profile: 'oracle' }), ERROR_CODES.NOT_IMPLEMENTED, /profile "oracle"/);
    invalid(() => database.querySync('SELECT 1 AS one', undefined, { profile: 'made-up' }), ERROR_CODES.INVALID_ARGUMENT, /does not name a dialect profile/);
    invalid(() => database.querySync('SELECT 1 AS one', undefined, { maxRows: -1 }), ERROR_CODES.INVALID_ARGUMENT, /maxRows/);
    invalid(() => new Database({ clock: /** @type {any} */ ({}) }), ERROR_CODES.INVALID_ARGUMENT, /clock/);
    await assert.rejects(database.query('SELECT 1 AS one', [1]), /has 0 parameters/);
    await assert.rejects(new Database({ profile: 'sqlserver' }).query('SELECT 1 AS one'), /profile "sqlserver"/);
});

test('maxRows stops a result that has more rows, and never cuts one short', () => {
    const database = createDatabase();
    assert.equal(database.querySync('SELECT id FROM emp', undefined, { maxRows: 5 }).rowCount, 5);
    assert.equal(database.querySync('SELECT id FROM emp LIMIT 2', undefined, { maxRows: 2 }).rowCount, 2);
    assert.throws(() => database.querySync('SELECT id FROM emp', undefined, { maxRows: 4 }), (thrown) => {
        assert.ok(thrown instanceof TallykeetError);
        assert.equal(thrown.code, ERROR_CODES.RESOURCE_LIMIT.code);
        assert.match(thrown.message, /more rows than the limit of 4/);
        return true;
    });
});

/**
 * Creates a signal that reports cancellation from a given check onward.
 * @param {number} checksBeforeAbort How many times the engine may read the signal before it says aborted.
 * @returns {import('../../src/core/platform.js').CancelSignal}
 */
function signalThatAbortsAfter(checksBeforeAbort) {
    let checks = 0;
    return {
        get aborted() {
            checks += 1;
            return checks > checksBeforeAbort;
        },
        addEventListener() {},
        removeEventListener() {}
    };
}

test('a statement stops with the code CANCELLED when its signal says so, before it starts or between batches', async () => {
    const database = new Database();
    // Grain: one row per whole number. The table spans several batches.
    database.register('numbers', Array.from({ length: 10000 }, (_, index) => ({ id: index })));
    const cancelled = (/** @type {unknown} */ error) => {
        assert.ok(error instanceof TallykeetError);
        assert.equal(error.code, ERROR_CODES.CANCELLED.code);
        return true;
    };
    for (const checksBeforeAbort of [0, 3]) {
        assert.throws(() => database.querySync('SELECT COUNT(*) AS n FROM numbers', undefined, { signal: signalThatAbortsAfter(checksBeforeAbort) }), cancelled);
        await assert.rejects(database.query('SELECT id FROM numbers ORDER BY id', undefined, { signal: signalThatAbortsAfter(checksBeforeAbort) }), cancelled);
    }
    assert.equal(database.querySync('SELECT COUNT(*) AS n FROM numbers', undefined, { signal: signalThatAbortsAfter(1000) }).toRows()[0].n, 10000);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(database.query('SELECT 1 AS one', undefined, { signal: controller.signal }), cancelled);
});

test('a statement that runs past its time limit stops with the code RESOURCE_LIMIT', () => {
    const context = /** @type {any} */ ({ limits: { timeMs: 5, memoryBytes: 1 }, elapsedMs: () => 6 });
    assert.throws(() => checkStatement(context), (error) => {
        assert.ok(error instanceof TallykeetError);
        assert.equal(error.code, ERROR_CODES.RESOURCE_LIMIT.code);
        assert.match(error.message, /longer than its time limit of 5 milliseconds/);
        assert.match(String(error.suggestion), /limits\.timeMs/);
        return true;
    });
    assert.doesNotThrow(() => checkStatement(/** @type {any} */ ({ limits: { timeMs: 5, memoryBytes: 1 }, elapsedMs: () => 5 })));
});

test('a statement that needs more memory than its limit stops with the code RESOURCE_LIMIT', () => {
    // The typed column of the 10,000 whole numbers takes 41,250 bytes, so the limit leaves room for that column and little else.
    const database = new Database({ limits: { memoryBytes: 60000 } });
    database.register('numbers', Array.from({ length: 10000 }, (_, index) => ({ id: index, label: `row ${index}` })));
    assert.equal(database.querySync('SELECT COUNT(*) AS n FROM numbers WHERE id > 5').toRows()[0].n, 9994);
    for (const sql of ['SELECT id, label FROM numbers', 'SELECT id FROM numbers ORDER BY id LIMIT 1', 'SELECT id, COUNT(*) AS n FROM numbers GROUP BY id']) {
        const error = statementError(database, sql, ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 60000 bytes/);
        assert.match(String(error.suggestion), /limits\.memoryBytes/);
    }
});

test('the state of every aggregate counts toward the memory limit', () => {
    const database = new Database({ limits: { memoryBytes: 2000 } });
    database.register('t', Array.from({ length: 64 }, (_, index) => ({ id: index })));
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n, MAX(id) AS hi FROM t').toRows(), [{ n: 64, hi: 63 }]);
    // One hundred aggregates over 64 groups hold far more than 2,000 bytes of state, whatever the result holds.
    const manyAggregates = Array.from({ length: 100 }, (_, index) => `COUNT(id + ${index}) >= 0`).join(' AND ');
    statementError(database, `SELECT 1 AS k FROM t GROUP BY id HAVING ${manyAggregates}`, ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 2000 bytes/);
    statementError(database, `SELECT 1 AS k FROM t HAVING ${manyAggregates}`, ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 2000 bytes/);
});

test('the typed columns that a statement reads count toward its memory limit, also when an earlier statement built them', () => {
    // Grain: one row for each whole number below 10,000. The DOUBLE column takes 81,250 bytes and the INTEGER column 41,250.
    const rows = Array.from({ length: 10000 }, (_, index) => ({ x: index + 0.5, y: index }));
    const database = new Database({ limits: { memoryBytes: 100000 } });
    database.register('t', rows);
    assert.equal(valueOf(database, 'SELECT COUNT(*) AS n FROM t'), 10000);
    assert.equal(database.querySync('SELECT x FROM t LIMIT 1').rowCount, 1);
    assert.equal(database.querySync('SELECT y FROM t LIMIT 1').rowCount, 1);
    // Both columns exist by now. A statement that reads both still counts both, so it fails every time and not only the first time.
    for (const sql of ['SELECT x, y FROM t LIMIT 1', 'SELECT x FROM t WHERE y > 5 LIMIT 1', 'SELECT x, y FROM t LIMIT 1']) {
        statementError(database, sql, ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 100000 bytes/);
    }
    assert.equal(database.querySync('SELECT x FROM t LIMIT 1').rowCount, 1);

    const small = new Database({ limits: { memoryBytes: 1024 } });
    small.register('t', rows);
    statementError(small, 'SELECT x FROM t LIMIT 1', ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 1024 bytes/);
    assert.equal(valueOf(small, 'SELECT COUNT(*) AS n FROM t'), 10000);
});

test('the copies that a filter and a CASE make of some rows count toward the memory limit while they exist', () => {
    // Grain: 2,048 rows with 100 DOUBLE columns, positive in every second row. The typed columns take 1,664,000 bytes.
    const columnCount = 100;
    const rows = Array.from({ length: 2048 }, (_, row) => Object.fromEntries(Array.from({ length: columnCount }, (_, column) => [`x${column}`, row % 2 === 0 ? 0.5 : -0.5])));
    const everyColumn = Array.from({ length: columnCount }, (_, column) => `x${column}`).join(', ');
    // The filter copies the 1,024 passing rows of all 100 columns, which is 819,200 bytes more.
    const filtered = `SELECT 1 AS k FROM t WHERE COALESCE(${everyColumn}) > 0 LIMIT 1`;
    const tight = new Database({ limits: { memoryBytes: 1700000 } });
    tight.register('t', rows);
    statementError(tight, filtered, ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 1700000 bytes/);

    const roomy = new Database({ limits: { memoryBytes: 3500000 } });
    roomy.register('t', rows);
    assert.equal(roomy.querySync(filtered).rowCount, 1);
    // Each of the 50 divisions sees a copy of the 1,024 rows that no earlier branch took, with the 51 columns that the statement reads.
    // One copy takes about 420,000 bytes. Fifty of them together would not fit the limit, so each one has to be given back before the next.
    const branches = Array.from({ length: 50 }, (_, index) => `WHEN x${index} / x${index + 1} > 5e0 THEN ${index}e0`).join(' ');
    assert.deepEqual(roomy.querySync(`SELECT CASE WHEN x0 > 0 THEN -1e0 ${branches} ELSE -2e0 END AS v FROM t WHERE x0 < 0 LIMIT 1`).toRows(), [{ v: -2 }]);
});

test('the arrays of a result count toward the memory limit on top of the batches they are built from', () => {
    // Grain: 100,000 rows without a column. The batches of the computed INTEGER column take 400,000 bytes,
    // and the array of the result takes 400,000 more while the batches still exist.
    const rows = Array.from({ length: 100000 }, () => ({}));
    const tight = new Database({ limits: { memoryBytes: 600000 } });
    tight.register('t', rows);
    statementError(tight, 'SELECT 1 + 1 AS x FROM t', ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 600000 bytes/);
    assert.equal(valueOf(tight, 'SELECT COUNT(*) AS n FROM t'), 100000);

    const roomy = new Database({ limits: { memoryBytes: 900000 } });
    roomy.register('t', rows);
    const result = roomy.querySync('SELECT 1 + 1 AS x FROM t');
    assert.equal(result.rowCount, 100000);
    const x = /** @type {Int32Array} */ (result.toColumns().x);
    assert.ok(x instanceof Int32Array && x.length === 100000 && x[0] === 2 && x[99999] === 2);
});

test('text that grouping keeps counts toward the memory limit, also when an expression created it', () => {
    // Grain: 10,000 rows, each with a text of 1,000 characters of its own. A batch of their upper-case copies takes about 4 million bytes.
    const database = new Database({ limits: { memoryBytes: 6000000 } });
    database.register('t', Array.from({ length: 10000 }, (_, index) => ({ id: index, x: String(index).padStart(1000, 'a') })));
    assert.equal(valueOf(database, 'SELECT COUNT(*) AS n FROM t WHERE UPPER(x) <> x'), 10000);
    // The group table keeps one upper-case text for each of the 10,000 groups, which is about 20 million bytes.
    statementError(database, 'SELECT COUNT(*) AS n FROM t GROUP BY UPPER(x) HAVING FALSE', ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 6000000 bytes/);
    // MAX keeps one text for each group in the same way.
    statementError(database, 'SELECT MAX(UPPER(x)) AS top FROM t GROUP BY id HAVING FALSE', ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 6000000 bytes/);
    // Without groups MAX keeps one text. The largest one is the text of row 9, because the letter A sorts after every digit.
    assert.equal(valueOf(database, 'SELECT MAX(UPPER(x)) AS top FROM t'), `${'A'.repeat(999)}9`);
});

test('what expressions compute for a batch counts toward the memory limit until the step ends', async () => {
    // One batch of 2,048 texts of 10,000 characters. Their upper-case copies take about 40 million bytes.
    const wide = new Database({ limits: { memoryBytes: 30000 } });
    wide.register('t', Array.from({ length: 2048 }, () => ({ x: 'a'.repeat(10000) })));
    statementError(wide, 'SELECT 1 AS k FROM t WHERE UPPER(x) <> x', ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 30000 bytes/);
    statementError(wide, "SELECT 1 AS k FROM t WHERE x || 'b' <> x", ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 30000 bytes/);
    // A comparison of text that exists creates no text.
    assert.equal(wide.querySync('SELECT 1 AS k FROM t WHERE x <> x').rowCount, 0);

    // Ten batches of 2,048 texts of 100 characters. The upper-case copies of one batch take about 440,000 bytes,
    // so the limit holds one batch of them and not ten. Both drivers have to give the memory back after each step.
    const tall = new Database({ limits: { memoryBytes: 1000000 } });
    tall.register('t', Array.from({ length: 20480 }, () => ({ x: 'a'.repeat(100) })));
    assert.equal(valueOf(tall, 'SELECT COUNT(*) AS n FROM t WHERE UPPER(x) <> x'), 20480);
    assert.equal((await tall.query('SELECT COUNT(*) AS n FROM t WHERE UPPER(x) <> x')).toRows()[0].n, 20480);
});

test('a statement whose only slow step is reading its table for the first time stops at its time limit', () => {
    let slow = false;
    // The value of the one row takes a quarter of a second to read once the switch is on.
    const row = {
        get x() {
            if (slow) {
                const end = performance.now() + 250;
                while (performance.now() < end) { /* wait */ }
            }
            return 1;
        }
    };
    const database = new Database({ limits: { timeMs: 200 } });
    database.register('t', [row]);
    assert.equal(database.querySync('SELECT x FROM t LIMIT 0').rowCount, 0);
    // After touch the next statement builds the column again, and LIMIT 0 ends the rows at once.
    database.touch('t');
    slow = true;
    statementError(database, 'SELECT x FROM t LIMIT 0', ERROR_CODES.RESOURCE_LIMIT, /longer than its time limit of 200 milliseconds/);
});

test('the arrays that grouping keeps for each key of a batch count toward the memory limit', () => {
    const database = new Database({ limits: { memoryBytes: 100000 } });
    database.register('t', Array.from({ length: 2048 }, () => ({ id: 1 })));
    assert.equal(database.querySync('SELECT 1 AS k FROM t GROUP BY id').rowCount, 1);
    // One group, so the table of groups stays small. One hundred keys still need nine bytes for each key of each of the 2,048 rows.
    const manyKeys = Array.from({ length: 100 }, () => 'id').join(', ');
    statementError(database, `SELECT 1 AS k FROM t GROUP BY ${manyKeys}`, ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 100000 bytes/);
});

/* ### Grouping at size ### */

test('grouping finds every distinct key among many, for whole numbers, text, and NULL', () => {
    const database = new Database();
    const keyCount = 20000;
    // Grain: two rows for each of 20,000 keys, and three rows without a key.
    const rows = Array.from({ length: keyCount * 2 }, (_, index) => ({ key: index % keyCount, name: `key ${index % keyCount}`, amount: 1 }));
    rows.push({ key: /** @type {any} */ (null), name: /** @type {any} */ (null), amount: 1 }, { key: /** @type {any} */ (null), name: /** @type {any} */ (null), amount: 1 }, { key: /** @type {any} */ (null), name: /** @type {any} */ (null), amount: 1 });
    database.register('t', rows);
    for (const key of ['key', 'name', 'key, name']) {
        const groups = database.querySync(`SELECT COUNT(*) AS n, SUM(amount) AS total, MIN(key) AS lo FROM t GROUP BY ${key}`).toRows();
        assert.equal(groups.length, keyCount + 1, key);
        assert.equal(groups.filter((group) => group.n === 2 && group.total === 2).length, keyCount, key);
        assert.deepEqual(groups.filter((group) => group.lo === null), [{ n: 3, total: 3, lo: null }], key);
    }
    assert.deepEqual(database.querySync('SELECT key, COUNT(*) AS n FROM t GROUP BY key ORDER BY key DESC LIMIT 2').toRows(), [{ key: keyCount - 1, n: 2 }, { key: keyCount - 2, n: 2 }]);
});

test('rows that tie on every sort key keep the order in which they arrived', () => {
    const database = new Database();
    database.register('t', Array.from({ length: 6000 }, (_, index) => ({ id: index, bucket: index % 3 })));
    const ids = database.querySync('SELECT id FROM t ORDER BY bucket DESC').toRows().map((row) => /** @type {number} */ (row.id));
    assert.equal(ids.length, 6000);
    assert.deepEqual(ids.slice(0, 3), [2, 5, 8]);
    for (let index = 1; index < ids.length; index += 1) {
        const sameBucket = ids[index] % 3 === ids[index - 1] % 3;
        assert.ok(sameBucket ? ids[index] > ids[index - 1] : ids[index] % 3 < ids[index - 1] % 3);
    }
});
