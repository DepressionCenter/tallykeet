// This file is part of Tallykeet
// tests/harness/slow-interpreter.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Checks the slow interpreter against rows that a reference database confirmed, and compares the engine with it on the probe statements, on generated statements, and on hand-written tables.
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
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ERROR_CODES, TallykeetError } from '../../src/index.js';
import { databaseOf, differencesBetween, runOnEngine, runOnEngineAsync, runOnInterpreter, valuesAgree } from './lib/compare-outcomes.mjs';
import { entriesOf, registerFunctions } from './lib/host-functions.mjs';
import { compareWithExpectedFailures, runProbes } from './lib/probe-runner.mjs';
import { createEdgeRows, createRandom, createSideRows, createStatementGenerator, withParameters } from './lib/statement-generator.mjs';
import { probeSets } from './probe-sets.mjs';
import { createSlowInterpreterEngine, runSlowly } from './reference/slow-interpreter.mjs';

const expectedFailures = JSON.parse(readFileSync(new URL('./expected-failures.json', import.meta.url), 'utf8'));

/**
 * Runs statements on the engine and on the slow interpreter and collects the ones on which they differ.
 * @param {Record<string, Array<Record<string, unknown>>>} tables
 * @param {Iterable<string>} statements
 * @param {{everyNthAlsoAsync?: number, timeZone?: string, hostFunctions?: boolean}} [options] Also runs every statement at such a position through
 *     the asynchronous driver, runs all of them in a time zone other than UTC, and registers the functions of host-functions.mjs.
 * @returns {Promise<{compared: number, results: number, differing: Array<string>}>} How many statements were compared, how many
 *     of them ended with a result on both sides, and a description of each statement on which the outcomes differ.
 */
async function compareAll(tables, statements, options = {}) {
    const settings = { timeZone: options.timeZone ?? 'UTC', functions: options.hostFunctions === true ? entriesOf() : [] };
    const database = databaseOf(tables, { timeZone: settings.timeZone });
    if (options.hostFunctions === true) {
        registerFunctions(database);
    }
    const differing = [];
    let compared = 0;
    let results = 0;
    for (const sql of statements) {
        const expected = runOnInterpreter(tables, sql, undefined, settings);
        const differences = differencesBetween(runOnEngine(database, sql), expected);
        if (options.everyNthAlsoAsync !== undefined && compared % options.everyNthAlsoAsync === 0) {
            differences.push(...differencesBetween(await runOnEngineAsync(database, sql), expected).map((difference) => `Through the asynchronous driver: ${difference}`));
        }
        if (differences.length > 0) {
            differing.push(`${sql}\n    ${differences.join('\n    ')}`);
        }
        compared += 1;
        results += expected.error === null ? 1 : 0;
    }
    return { compared, results, differing };
}

/**
 * Fails with the statements on which the two outcomes differ. The first five are shown in full.
 * @param {Array<string>} differing
 * @param {string} context What was compared, for the message.
 * @returns {void}
 */
function assertNoDifference(differing, context) {
    assert.equal(differing.length, 0, `The engine and the slow interpreter differ on ${differing.length} statements ${context}.\n${differing.slice(0, 5).join('\n')}`);
}

/**
 * @param {number} count
 * @param {() => string} next
 * @returns {Array<string>}
 */
const take = (count, next) => Array.from({ length: count }, next);

/* ### The interpreter against a reference ### */

test('the slow interpreter returns the rows that a reference database confirmed, for every probe that the engine passes', async () => {
    for (const [name, probeSet] of Object.entries(probeSets)) {
        const outcomes = await runProbes(createSlowInterpreterEngine(), probeSet.tables, probeSet.probes);
        const comparison = compareWithExpectedFailures(outcomes, expectedFailures[name]);
        assert.deepEqual({ newFailures: comparison.newFailures, unexpectedPasses: comparison.unexpectedPasses }, { newFailures: [], unexpectedPasses: [] }, name);
    }
});

test('the slow interpreter follows the rules of the native profile in cases that a person can check by hand', () => {
    const largest = 9007199254740991;
    const tables = {
        sums: [{ v: largest }, { v: 2 }, { v: -largest }],
        edge: [{ v: largest }, { v: largest }],
        x: [{ x: NaN }, { x: 1.5 }, { x: null }, { x: -Infinity }, { x: -0 }, { x: 0 }, { x: NaN }],
        // Two keys that would reach the prototype of an object if a reader treated a name as a path.
        keys: JSON.parse('[{"__proto__": 5, "constructor": "a", "n": 1}, {"n": 2}]')
    };
    const rowsOf = (/** @type {string} */ sql) => runSlowly(sql, tables).rows;
    const codeOf = (/** @type {string} */ sql) => {
        try {
            runSlowly(sql, tables);
        } catch (error) {
            return error instanceof TallykeetError ? error.code : String(error);
        }
        return 'no error';
    };

    assert.deepEqual(runSlowly('SELECT 1 + 2 * 3 AS v', tables), { columns: [{ name: 'v', type: 'INTEGER' }], rows: [[7]], diagnostics: [], ordered: false });
    // A division gives a DOUBLE, and a division by zero gives NULL with a note that counts the row.
    assert.deepEqual(runSlowly('SELECT 7 / 2 AS half, 1 / 0 AS none', tables).rows, [[3.5, null]]);
    assert.deepEqual(runSlowly('SELECT 7 / 2 AS half, 1 / 0 AS none', tables).diagnostics, [{ code: 'division_by_zero', count: 1 }]);
    assert.equal(codeOf('SELECT 2147483647 + 1 AS v'), ERROR_CODES.NUMERIC_OVERFLOW.code);
    assert.deepEqual(rowsOf('SELECT 2147483647 + 1e0 AS v'), [[2147483648]]);
    assert.deepEqual(rowsOf('SELECT (NULL AND FALSE) AS a, (NULL OR TRUE) AS b, (NULL AND TRUE) AS c, (NOT NULL) AS d'), [[false, true, null, null]]);
    assert.deepEqual(rowsOf("SELECT 1 IN (2, NULL) AS a, 1 IN (1, NULL) AS b, 1 NOT IN (2, NULL) AS c, '' IS NULL AS d"), [[null, true, null, false]]);

    // The sum of whole numbers is exact in every order of the rows, and it fails only when the finished sum is outside the range.
    assert.deepEqual(rowsOf('SELECT SUM(v) AS total, AVG(v) AS mean, COUNT(*) AS n FROM sums'), [[2, 2 / 3, 3]]);
    assert.equal(codeOf('SELECT SUM(v) AS total FROM edge'), ERROR_CODES.NUMERIC_OVERFLOW.code);
    assert.deepEqual(rowsOf('SELECT AVG(v) AS mean, MIN(v) AS low FROM edge'), [[largest, largest]]);
    assert.deepEqual(rowsOf('SELECT SUM(v) AS total, COUNT(v) AS n, MAX(v) AS top FROM sums WHERE v IS NULL'), [[null, 0, null]]);

    // NaN comes after every number and before NULL, and it is equal to itself. Negative zero is equal to zero.
    assert.deepEqual(rowsOf('SELECT x AS x FROM x ORDER BY x NULLS LAST'), [[-Infinity], [-0], [0], [1.5], [NaN], [NaN], [null]]);
    assert.deepEqual(rowsOf('SELECT x AS x, COUNT(*) AS n FROM x GROUP BY x ORDER BY x NULLS FIRST'), [[null, 1], [-Infinity, 1], [-0, 2], [1.5, 1], [NaN, 2]]);
    assert.deepEqual(rowsOf('SELECT MAX(x) AS top, MIN(x) AS low FROM x'), [[NaN, -Infinity]]);

    // The rules of decision record 0008 for the parts of an expression that are computed.
    assert.deepEqual(rowsOf('SELECT (FALSE AND 2147483647 + 1 > 0) AS a, (TRUE OR 2147483647 + 1 > 0) AS b'), [[false, true]]);
    assert.equal(codeOf('SELECT (NULL AND 2147483647 + 1 > 0) AS v'), ERROR_CODES.NUMERIC_OVERFLOW.code);
    assert.equal(codeOf('SELECT (2147483647 + 1 > 0 AND FALSE) AS v'), ERROR_CODES.NUMERIC_OVERFLOW.code);
    assert.equal(codeOf('SELECT 1 IN (1, 2147483647 + 1) AS v'), ERROR_CODES.NUMERIC_OVERFLOW.code);
    assert.deepEqual(rowsOf('SELECT (2147483647 + 1) + NULL AS v'), [[null]]);
    // The rules of decision record 0009 for empty and blank values.
    assert.deepEqual(rowsOf("SELECT ISEMPTY('') AS a, ISEMPTY(' ') AS b, ISBLANK(' ') AS c, ISBLANK(0) AS d"), [[true, false, true, false]]);
    assert.deepEqual(rowsOf("SELECT IFEMPTY('', '') AS a, COALESCE_EMPTY('', '') AS b, COALESCE_BLANK(' ', 'x') AS c"), [['', null, 'x']]);
    assert.deepEqual(rowsOf('SELECT IFBLANK(1, 2147483647 + 1) AS v'), [[1]]);
    assert.deepEqual(rowsOf('SELECT CASE WHEN TRUE THEN 1 ELSE 2147483647 + 1 END AS a, COALESCE(1, 2147483647 + 1) AS b'), [[1, 1]]);
    assert.deepEqual(rowsOf('SELECT 2147483647 + 1 AS v LIMIT 0'), []);

    // A missing key is NULL, and a key is never read from the prototype of an object.
    assert.deepEqual(rowsOf('SELECT "__proto__" AS p, "constructor" AS c, n AS n FROM keys ORDER BY n'), [[5, 'a', 1], [null, null, 2]]);

    // A JavaScript BigInt in a table is a whole number like any other.
    const whole = { m: [{ v: 1n }, { v: 5000000000n }, { v: null }] };
    assert.deepEqual(runSlowly('SELECT v AS v, v / 2 AS half, v + 1 AS next FROM m ORDER BY v', whole).rows, [[1, 0.5, 2], [5000000000, 2500000000, 5000000001], [null, null, null]]);
    assert.deepEqual(runSlowly('SELECT SUM(v) AS total, MAX(v) AS top FROM m', whole), { columns: [{ name: 'total', type: 'BIGINT' }, { name: 'top', type: 'BIGINT' }], rows: [[5000000001, 5000000000]], diagnostics: [], ordered: false });
});

/* ### The engine against the interpreter ### */

test('the engine and the slow interpreter agree on every probe statement, through both drivers', async () => {
    let results = 0;
    for (const [name, probeSet] of Object.entries(probeSets)) {
        const tables = Object.fromEntries(Object.entries(probeSet.tables).map(([table, content]) => [table, content.rows]));
        const comparison = await compareAll(tables, probeSet.probes.map((probe) => probe.sql), { everyNthAlsoAsync: 1 });
        assertNoDifference(comparison.differing, `of the probe set "${name}"`);
        results += comparison.results;
    }
    // A statement that the engine cannot run yet ends with the same error on both sides. That says little, so enough statements have to give a result.
    assert.ok(results >= 85, `Only ${results} probe statements gave a result.`);
});

test('the engine and the slow interpreter agree on 2,000 generated statements over a table of edge values', async () => {
    let results = 0;
    for (const seed of [1, 2, 3, 4]) {
        const comparison = await compareAll({ m: createEdgeRows(seed, 40) }, take(500, createStatementGenerator(seed)), { everyNthAlsoAsync: 10 });
        assertNoDifference(comparison.differing, `that seed ${seed} generated`);
        results += comparison.results;
    }
    assert.ok(results >= 1500, `Only ${results} of the 2,000 statements gave a result.`);
});

test('the engine and the slow interpreter agree on 1,000 generated statements that join tables or read a subquery', async () => {
    let results = 0;
    for (const seed of [51, 52]) {
        const tables = { m: createEdgeRows(seed, 40), s: createSideRows(seed, 14) };
        const comparison = await compareAll(tables, take(500, createStatementGenerator(seed, { joins: true })), { everyNthAlsoAsync: 10 });
        assertNoDifference(comparison.differing, `that seed ${seed} generated`);
        results += comparison.results;
    }
    assert.ok(results >= 600, `Only ${results} of the 1,000 statements gave a result.`);
});

test('the engine and the slow interpreter agree on 2,000 generated statements with subqueries in expressions, DISTINCT, and UNION', async () => {
    let results = 0;
    for (const seed of [61, 62, 63, 64]) {
        const tables = { m: createEdgeRows(seed, 40), s: createSideRows(seed, 14) };
        const comparison = await compareAll(tables, take(500, createStatementGenerator(seed, { queries: true })), { everyNthAlsoAsync: 5 });
        assertNoDifference(comparison.differing, `that seed ${seed} generated`);
        results += comparison.results;
    }
    assert.ok(results >= 1200, `Only ${results} of the 2,000 statements gave a result.`);
});

test('the engine and the slow interpreter agree on 1,600 generated statements with window functions', async () => {
    let results = 0;
    for (const [seed, joins, queries] of /** @type {Array<[number, boolean, boolean]>} */ ([[61, false, false], [62, false, false], [63, true, false], [64, true, true]])) {
        const tables = { m: createEdgeRows(seed, 40), s: createSideRows(seed, 14) };
        const statements = take(400, createStatementGenerator(seed, { windows: true, joins, queries }));
        for (const part of ['ROW_NUMBER', 'LAG', 'SUM']) {
            assert.ok(statements.some((sql) => new RegExp(`${part}[^,]* OVER `).test(sql)), `No generated statement uses ${part} with OVER.`);
        }
        const comparison = await compareAll(tables, statements, { everyNthAlsoAsync: 10 });
        assertNoDifference(comparison.differing, `that seed ${seed} generated`);
        results += comparison.results;
    }
    assert.ok(results >= 1350, `Only ${results} of the 1,600 statements gave a result.`);
});

test('the engine and the slow interpreter agree on windows over several batches that a filter has shortened', async () => {
    const comparison = await compareAll({ m: createEdgeRows(71, 5000) }, [
        'SELECT id AS id, LAG(n) OVER (PARTITION BY grp ORDER BY id) AS before FROM m WHERE n IS NOT NULL OR flag ORDER BY id',
        'SELECT id AS id, SUM(n) OVER (PARTITION BY label, flag ORDER BY at DESC) AS total, ROW_NUMBER() OVER (PARTITION BY label, flag ORDER BY at DESC) AS place FROM m WHERE id <> 7',
        'SELECT id AS id, SUM(5e-1) OVER (PARTITION BY x, grp) AS total, LAG(label, 3, grp) OVER (ORDER BY x DESC NULLS FIRST, id) AS before FROM m WHERE id > 1000',
        'SELECT grp AS grp, id - LAG(id, 2) OVER (PARTITION BY flag ORDER BY id) AS gap FROM m WHERE x < 1 OR id < 9'
    ], { everyNthAlsoAsync: 1 });
    assertNoDifference(comparison.differing, 'over 5,000 rows');
    assert.equal(comparison.results, 4);
});

test('a view and a stored table give the rows of their query, for 600 generated queries', async () => {
    let results = 0;
    for (const seed of [61, 62, 63]) {
        const tables = { m: createEdgeRows(seed, 40), s: createSideRows(seed, 14) };
        const database = databaseOf(tables, { timeZone: 'America/Detroit' });
        const settings = { timeZone: 'America/Detroit' };
        for (const [index, query] of take(200, createStatementGenerator(seed, { joins: seed === 62, queries: seed === 63, windows: seed === 63 })).entries()) {
            const run = (/** @type {string} */ sql) => (index % 5 === 0 ? runOnEngineAsync(database, sql) : Promise.resolve(runOnEngine(database, sql)));
            // By its definition, a view stands for its query in parentheses.
            const expectedView = runOnInterpreter(tables, `SELECT * FROM (${query}) AS o`, undefined, settings);
            const created = await run(`CREATE OR REPLACE VIEW v AS ${query}`);
            const read = created.error === null ? await run('SELECT * FROM v') : created;
            assert.deepEqual(differencesBetween(read, expectedView), [], `CREATE VIEW v AS ${query}`);
            // The statement that stores the rows reports what the query reports, and a later statement reads the rows as they are.
            const expected = runOnInterpreter(tables, query, undefined, settings);
            const stored = await run(`CREATE OR REPLACE TABLE o AS ${query}`);
            assert.deepEqual([stored.error, stored.diagnostics], [expected.error, expected.diagnostics], `CREATE TABLE o AS ${query}`);
            if (expected.error === null) {
                results += 1;
                assert.deepEqual(differencesBetween(await run('SELECT * FROM o'), { ...expected, diagnostics: {} }), [], `CREATE TABLE o AS ${query}`);
            }
        }
    }
    assert.ok(results >= 400, `Only ${results} of the 600 queries gave a result.`);
});

test('the engine and the slow interpreter agree on 600 generated statements over a view and over a stored table', async () => {
    const tables = { m: createEdgeRows(63, 40) };
    const before = ['CREATE VIEW some AS SELECT * FROM m WHERE id > 3', 'CREATE TABLE stored AS SELECT * FROM some WHERE n IS NOT NULL', 'CREATE VIEW both AS SELECT * FROM some WHERE id < 30'];
    const database = databaseOf(tables);
    before.forEach((sql) => database.querySync(sql));
    for (const [source, query] of [['both AS m', '(SELECT * FROM m WHERE id > 3 AND id < 30) AS m'], ['stored AS m', '(SELECT * FROM m WHERE id > 3 AND n IS NOT NULL) AS m']]) {
        const differing = [];
        for (const sql of take(300, createStatementGenerator(64, { source }))) {
            const actual = runOnEngine(database, sql);
            differing.push(...[
                ...differencesBetween(actual, runOnInterpreter(tables, sql, undefined, { before })),
                ...differencesBetween(actual, runOnInterpreter(tables, sql.replace(source, query)))
            ].map((difference) => `${sql}\n    ${difference}`));
        }
        assertNoDifference(differing, `over ${source}`);
    }
});

test('the engine and the slow interpreter agree on 1,500 generated statements with table functions and functions of a host', async () => {
    let results = 0;
    for (const [seed, timeZone, mixed] of /** @type {Array<[number, string, boolean]>} */ ([[61, 'UTC', false], [62, 'America/Detroit', false], [63, 'UTC', true]])) {
        const comparison = await compareAll({ m: createEdgeRows(seed, 40), s: createSideRows(seed, 14) }, take(500, createStatementGenerator(seed, { functions: true, queries: mixed, windows: mixed })), { everyNthAlsoAsync: 10, timeZone, hostFunctions: true });
        assertNoDifference(comparison.differing, `that seed ${seed} generated`);
        results += comparison.results;
    }
    assert.ok(results >= 1050, `Only ${results} of the 1,500 statements gave a result.`);
});

test('the engine and the slow interpreter agree on table functions at the edges of their arguments and on functions of a host', async () => {
    const fixture = JSON.parse(readFileSync(new URL('../fixtures/table-functions.json', import.meta.url), 'utf8'));
    const { columns, rows } = fixture.tables.visits;
    const visits = rows.map((/** @type {Array<unknown>} */ row) => Object.fromEntries(row.map((value, index) => [columns[index], value])));
    const comparison = await compareAll({ visits, nothing: [] }, [
        ...fixture.cases.map((/** @type {{sql: string}} */ entry) => entry.sql),
        // An argument is computed once, so its division by zero counts once.
        'SELECT value AS v FROM GENERATE_SERIES(1, CASE WHEN 1 / 0 IS NULL THEN 3 END)',
        'SELECT gid AS v FROM GENERATE_SERIES(1, 3) AS g (gid) WHERE gid / 0 IS NULL',
        // A side of a join that cannot matter is computed as well, so its error ends the statement on both paths.
        'SELECT COUNT(*) AS n FROM nothing CROSS JOIN GENERATE_SERIES(1, 2, 0)',
        'SELECT COUNT(*) AS n FROM GENERATE_SERIES(1, 2, 0) CROSS JOIN nothing',
        'SELECT COUNT(*) AS n FROM GENERATE_SERIES(1, 5000) AS a (n) JOIN GENERATE_SERIES(1, 5000, 3) AS b (n) ON a.n = b.n + 1',
        "SELECT * FROM HOST_DAYS(DATE '2026-12-28', 7) AS d ORDER BY day",
        "SELECT weekend AS w, COUNT(*) AS n, MAX(day) AS last FROM HOST_DAYS('2026-12-28'::DATE, 5000) AS d GROUP BY weekend",
        'SELECT * FROM HOST_DAYS(CAST(NULL AS DATE), 7) AS d',
        'SELECT visit_id AS id, HOST_HALF(score) AS half, HOST_LABEL(NULL, CAST(NULL AS TEXT)) AS label FROM visits ORDER BY id',
        'SELECT HOST_SPREAD(score) AS s, HOST_SPREAD(day_no) AS d FROM visits WHERE score IS NULL',
        'SELECT HOST_SPREAD(score) AS s FROM nothing AS q CROSS JOIN visits',
        'SELECT day_no AS k, HOST_SPREAD(score) AS s FROM visits GROUP BY day_no HAVING HOST_SPREAD(score) IS NOT NULL ORDER BY k'
    ], { everyNthAlsoAsync: 1, hostFunctions: true });
    assertNoDifference(comparison.differing, 'with table functions');
    assert.equal(comparison.compared - comparison.results, 3);
});

test('the engine and the slow interpreter agree in a time zone whose clocks change', async () => {
    for (const [seed, timeZone] of /** @type {Array<[number, string]>} */ ([[31, 'America/Detroit'], [32, 'Australia/Lord_Howe'], [33, 'Asia/Kolkata']])) {
        const comparison = await compareAll({ m: createEdgeRows(seed, 40) }, take(200, createStatementGenerator(seed)), { timeZone });
        assertNoDifference(comparison.differing, `in the time zone ${timeZone}`);
    }
});

test('the engine and the slow interpreter agree on a text that cannot be converted, and on the rows that never meet it', async () => {
    const comparison = await compareAll({ m: createEdgeRows(41, 40) }, [
        'SELECT CAST(written AS DATE) AS day FROM m',
        'SELECT id AS id FROM m WHERE CAST(written AS TIMESTAMP) IS NULL',
        'SELECT CASE WHEN TRY_CAST(written AS TIMESTAMP) IS NOT NULL THEN CAST(written AS TIMESTAMP) END AS moment FROM m',
        'SELECT id AS id FROM m WHERE TRY_CAST(written AS DATE) IS NOT NULL AND CAST(written AS DATE) > at ORDER BY id',
        'SELECT COALESCE(TRY_CAST(written AS DATE), CAST(label AS DATE)) AS day FROM m',
        "SELECT CAST('north' AS DATE) AS day FROM m WHERE FALSE",
        "SELECT (FALSE AND CAST('north' AS DATE) IS NULL) AS answer",
        "SELECT CAST('north' AS DATE) AS day FROM m",
        "SELECT CAST('north' AS DATE) AS day FROM m LIMIT 0"
    ]);
    assertNoDifference(comparison.differing, 'with a CAST that can fail');
    assert.equal(comparison.results, 5);
});

test('a statement gives the same outcome with its values as parameters and with its values written in the statement', () => {
    const rows = createEdgeRows(21, 40);
    const database = databaseOf({ m: rows });
    let replaced = 0;
    for (const sql of take(550, createStatementGenerator(21))) {
        const { sql: parameterized, params } = withParameters(sql);
        replaced += params.length > 0 ? 1 : 0;
        const expected = runOnInterpreter({ m: rows }, sql);
        assert.deepEqual(differencesBetween(runOnEngine(database, parameterized, params), expected), [], parameterized);
        assert.deepEqual(differencesBetween(runOnInterpreter({ m: rows }, parameterized, params), expected), [], parameterized);
    }
    assert.ok(replaced >= 400, `Only ${replaced} of the 550 statements had a value to replace.`);
});

test('the engine and the slow interpreter agree on tables that end at a batch, just past a batch, and after several batches', async () => {
    for (const rowCount of [2048, 2049, 5000]) {
        const comparison = await compareAll({ m: createEdgeRows(rowCount, rowCount) }, take(30, createStatementGenerator(rowCount)), { everyNthAlsoAsync: 10 });
        assertNoDifference(comparison.differing, `over ${rowCount} rows`);
    }
});

test('the engine and the slow interpreter agree on an empty table, on hostile key names, and on values that are not finite', async () => {
    const tables = {
        nothing: [],
        keys: JSON.parse('[{"__proto__": 5, "constructor": "a", "to string": 1.5, "n": 1}, {"n": 2}, {"__proto__": null, "constructor": "", "n": 3}]'),
        x: [{ x: NaN }, { x: 1.5 }, { x: null }, { x: -Infinity }, { x: -0 }, { x: 0 }, { x: NaN }, { x: Infinity }],
        // JavaScript BigInt values, alone in a column and beside a fraction.
        whole: [{ v: 1n, mixed: 1n }, { v: 2n, mixed: 2.5 }, { v: 5000000000n, mixed: null }, { v: null, mixed: 3n }]
    };
    const comparison = await compareAll(tables, [
        'SELECT v AS v, mixed AS mixed FROM whole',
        'SELECT v / 2 AS half, v + 1 AS next, v * mixed AS product FROM whole ORDER BY v',
        'SELECT SUM(v) AS total, AVG(v) AS mean, MAX(mixed) AS top, COUNT(mixed) AS n FROM whole',
        'SELECT COUNT(*) AS n FROM nothing',
        'SELECT 1 AS one FROM nothing',
        'SELECT COUNT(*) AS n, 1 + 1 AS k FROM nothing GROUP BY 1 + 1',
        'SELECT "__proto__" AS p, "constructor" AS c, "to string" AS t, n AS n FROM keys ORDER BY n',
        'SELECT "constructor" AS c, COUNT("__proto__") AS n, SUM("to string") AS total FROM keys GROUP BY "constructor"',
        'SELECT "__proto__" + n AS v FROM keys WHERE "constructor" IS NOT NULL ORDER BY v NULLS FIRST',
        'SELECT x AS x FROM x ORDER BY x',
        'SELECT x AS x FROM x ORDER BY x DESC NULLS FIRST',
        'SELECT x AS x, COUNT(*) AS n FROM x GROUP BY x',
        'SELECT SUM(x) AS total, AVG(x) AS mean, MIN(x) AS low, MAX(x) AS top FROM x',
        'SELECT SUM(x) AS total, MIN(x) AS low FROM x WHERE x < 2',
        'SELECT x * 0 AS zero, x / x AS one, x - x AS none, -x AS turned FROM x ORDER BY x',
        'SELECT x = x AS same, x > 1e308 AS huge, x IN (0, 1.5e0) AS listed FROM x ORDER BY x',
        'SELECT (FALSE AND 2147483647 + 1 > 0) AS v',
        'SELECT (TRUE AND 2147483647 + 1 > 0) AS v',
        'SELECT x AS x FROM x WHERE x <> 0 AND 1 / x > 0',
        'SELECT x AS x FROM x WHERE 1 / x > 0 OR x = 0',
        'SELECT (2147483647 + 1) + NULL AS v',
        'SELECT 2147483647 + 1 AS v LIMIT 0',
        'SELECT 1 / 0 AS v LIMIT 0',
        'SELECT ROW_NUMBER() OVER (ORDER BY 1 + 1) AS v, SUM(1) OVER () AS w FROM nothing',
        'SELECT n AS n, LAG("constructor", 1, \'none\') OVER (PARTITION BY "__proto__" ORDER BY "to string") AS v FROM keys',
        'SELECT x AS x, ROW_NUMBER() OVER (PARTITION BY x ORDER BY x) AS n, SUM(x) OVER (ORDER BY x DESC NULLS FIRST) AS s, LAG(x) OVER () AS before FROM x',
        'SELECT v AS v, SUM(v) OVER (ORDER BY v) AS s, LAG(mixed, 1, v) OVER (ORDER BY v) AS before FROM whole',
        'SELECT LAG(1 / (x * 0), 1, 1 / 0) OVER (ORDER BY 1 / x) AS v FROM x',
        'SELECT SUM(1 / 0) OVER () AS v LIMIT 0'
    ], { everyNthAlsoAsync: 1 });
    assertNoDifference(comparison.differing, 'over the hand-written tables');
    // Every statement but one gives a result. The one with TRUE AND fails on both sides, because TRUE does not decide AND.
    assert.deepEqual({ compared: comparison.compared, results: comparison.results }, { compared: 29, results: 28 });
});

/* ### The tools of the comparison ### */

test('the comparison reports a different error, a different row, a different order, and a different count of a diagnostic', () => {
    /** @type {import('./lib/compare-outcomes.mjs').Outcome} */
    const base = { error: null, columns: [{ name: 'v', type: 'DOUBLE' }], rows: [[1], [null], [2.5]], diagnostics: { division_by_zero: 1 }, ordered: false };
    const differencesFrom = (/** @type {Partial<import('./lib/compare-outcomes.mjs').Outcome>} */ change, expected = base) => differencesBetween({ ...base, ...change }, expected);

    assert.deepEqual(differencesFrom({}), []);
    // Without ORDER BY the order of the rows does not count. With ORDER BY it does.
    assert.deepEqual(differencesFrom({ rows: [[2.5], [1], [null]] }), []);
    assert.equal(differencesFrom({ rows: [[2.5], [1], [null]] }, { ...base, ordered: true }).length, 1);
    assert.match(differencesFrom({ rows: [[1], [null]] })[0], /returned 2 rows, and the slow interpreter returned 3/);
    assert.match(differencesFrom({ rows: [[1], [0], [2.5]] })[0], /returned the row \[null\], and no pairing of the rows leaves a row of the engine/);
    assert.match(differencesFrom({ rows: [[1], [0], [2.5]] }, { ...base, ordered: true })[0], /Row 2 differs: \[0\] from the engine, \[null\] from the slow interpreter/);

    // Rows without an order are matched one to one. Two numbers that differ in the ninth digit are two different rows.
    const close = { ...base, rows: [[1], [1.000000004]], diagnostics: {} };
    assert.deepEqual(differencesBetween({ ...close, rows: [[1.000000004], [1]] }, close), []);
    assert.equal(differencesBetween({ ...close, rows: [[1], [1]] }, close).length, 1);
    // A row that one side returns twice has to be there twice on the other side.
    const twice = { ...base, rows: [[1], [1], [2]], diagnostics: {} };
    assert.equal(differencesBetween({ ...twice, rows: [[1], [2], [2]] }, twice).length, 1);
    assert.deepEqual(differencesBetween({ ...twice, rows: [[2], [1], [1]] }, twice), []);
    // Two values that agree within the tolerance can sort differently on the two sides, and they still find each other.
    const near = { ...base, columns: [{ name: 'v', type: 'DOUBLE' }, { name: 't', type: 'TEXT' }], rows: [[0.3, 'b'], [0.30000000000000004, 'a']], diagnostics: {} };
    assert.deepEqual(differencesBetween({ ...near, rows: [[0.30000000000000004, 'b'], [0.3, 'a']] }, near), []);
    assert.equal(differencesBetween({ ...near, rows: [[0.30000000000000004, 'b'], [0.3, 'b']] }, near).length, 1);
    // One row of the engine can agree with two rows of the interpreter. The pairing then has to give it to the row that has no other partner.
    const pair = [{ name: 'a', type: 'DOUBLE' }, { name: 'b', type: 'DOUBLE' }];
    const shared = { ...base, columns: pair, rows: [[0, 0], [0, 1.8e-12]], diagnostics: {} };
    assert.deepEqual(differencesBetween({ ...shared, rows: [[-1e-13, 9e-13], [1e-13, -9e-13]] }, shared), []);
    assert.deepEqual(differencesBetween({ ...shared, rows: [[1e-13, -9e-13], [-1e-13, 9e-13]] }, shared), []);
    assert.equal(differencesBetween({ ...shared, rows: [[1e-13, -9e-13], [1e-13, -9e-13]] }, shared).length, 1);
    // Values of different kinds have a fixed order among each other, so NULL, NaN, and text can share a column of a comparison.
    const mixed = { ...base, rows: [[null], [NaN], [-Infinity], [0], [true], ['a']], diagnostics: {} };
    assert.deepEqual(differencesBetween({ ...mixed, rows: [['a'], [true], [-0], [-Infinity], [NaN], [null]] }, mixed), []);
    assert.match(differencesFrom({ columns: [{ name: 'v', type: 'INTEGER' }] })[0], /columns differ/);
    assert.match(differencesFrom({ diagnostics: { division_by_zero: 2 } })[0], /counts 2 rows in the engine and 1 in the slow interpreter/);
    assert.match(differencesFrom({ diagnostics: {} })[0], /counts 0 rows in the engine and 1/);
    assert.match(differencesFrom({ error: 'TK4003' })[0], /ended with TK4003, and the slow interpreter ended with a result/);
    assert.deepEqual(differencesBetween({ ...base, error: 'TK4003' }, { ...base, error: 'TK4003' }), []);
    assert.equal(differencesBetween({ ...base, error: 'TK4003' }, { ...base, error: 'TK5001' }).length, 1);

    // NULL agrees only with NULL, and NaN only with NaN. Only a DOUBLE may differ, and only in its last digits.
    assert.equal(valuesAgree(null, 0, 'DOUBLE'), false);
    assert.equal(valuesAgree(NaN, NaN, 'DOUBLE'), true);
    assert.equal(valuesAgree(NaN, null, 'DOUBLE'), false);
    assert.equal(valuesAgree(-0, 0, 'DOUBLE'), true);
    assert.equal(valuesAgree(0.1 + 0.2, 0.3, 'DOUBLE'), true);
    assert.equal(valuesAgree(1, 1.001, 'DOUBLE'), false);
    assert.equal(valuesAgree(9007199254740990, 9007199254740991, 'BIGINT'), false);
    assert.equal(valuesAgree(Infinity, 1e308, 'DOUBLE'), false);
    assert.equal(valuesAgree('1', 1, 'TEXT'), false);
});

test('a seed always gives the same table and the same statements, and no generated statement stops in the parser or the binder', () => {
    assert.deepEqual(take(5, createRandom(7)), take(5, createRandom(7)));
    assert.notDeepEqual(take(5, createRandom(7)), take(5, createRandom(8)));
    assert.deepEqual(createEdgeRows(3, 40), createEdgeRows(3, 40));
    const statements = take(300, createStatementGenerator(11));
    assert.deepEqual(statements, take(300, createStatementGenerator(11)));
    assert.equal(new Set(statements).size > 290, true);

    // The only error that a generated statement may end with is a whole number outside its range.
    const tables = { m: createEdgeRows(11, 40) };
    const errors = new Set(statements.map((sql) => runOnInterpreter(tables, sql).error).filter((code) => code !== null));
    assert.deepEqual([...errors], [ERROR_CODES.NUMERIC_OVERFLOW.code]);
    // The statements cover grouping, a fixed order, and a limit.
    for (const part of [/ GROUP BY /, / HAVING /, / ORDER BY /, / LIMIT /, / OFFSET /, / WHERE /]) {
        assert.ok(statements.some((sql) => part.test(sql)), `No generated statement has${part.source}.`);
    }
});
