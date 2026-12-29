// This file is part of Tallykeet
// tests/engine/host-functions.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests the scalar functions and the aggregates that a host or an add-in registers, and the checks of what they return.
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
import { ADDIN_INTERFACE_VERSION, Database, ERROR_CATEGORIES, ERROR_CODES, TallykeetError } from '../../src/index.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { createHostCode, createHostFunction } from '../../src/functions/host-functions.js';
import { BINDER_FUNCTIONS } from '../../src/plan/binder.js';
import { CALL_WORDS } from '../../src/sql/parser.js';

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

/** @returns {Database} A database with synthetic rows of every type that a table can have. */
function createDatabase() {
    const database = new Database({ timeZone: 'America/Detroit' });
    database.register('t', [
        { id: 1, grp: 'a', n: 4, big: 5000000000, x: 0.5, flag: true, label: 'north', at: new Date('2026-12-28T03:00:00Z') },
        { id: 2, grp: 'b', n: null, big: null, x: null, flag: null, label: null, at: null },
        { id: 3, grp: 'a', n: -7, big: 12, x: NaN, flag: false, label: '', at: new Date('2026-03-08T07:00:00Z') }
    ]);
    return database;
}

/* ### Functions next to subqueries and windows ### */

test('a function that changes its answer can decide whether a row needs a subquery', () => {
    const database = createDatabase();
    let calls = 0;
    // The answers follow a pattern that no two passes over three rows share.
    database.registerFunction('FLIP', { args: ['INTEGER'], returns: 'BOOLEAN' }, () => {
        calls += 1;
        return calls % 7 > 2;
    });
    for (const sql of [
        'SELECT CASE WHEN FLIP(id) THEN (SELECT MAX(id) FROM t) ELSE (SELECT MIN(id) FROM t) END AS v FROM t',
        'SELECT id FROM t WHERE FLIP(id) AND id IN (SELECT id FROM t)',
        'SELECT a.id FROM t AS a JOIN t AS b ON a.id = b.id AND FLIP(a.id) AND EXISTS (SELECT 1 FROM t)',
        'SELECT COUNT(CASE WHEN FLIP(id) THEN (SELECT 1) END) AS n FROM t GROUP BY grp',
        'SELECT LAG(CASE WHEN FLIP(id) THEN (SELECT 1) END) OVER (ORDER BY id) AS v FROM t'
    ]) {
        for (let run = 0; run < 14; run += 1) {
            calls = run;
            assert.ok(database.querySync(sql).rowCount <= 3, sql);
        }
    }
    // A function that is declared deterministic still keeps a subquery from running.
    database.registerFunction('IS_BIG', { args: ['INTEGER'], returns: 'BOOLEAN', deterministic: true }, (/** @type {number} */ value) => value > 100);
    assert.deepEqual(database.querySync('SELECT CASE WHEN IS_BIG(id) THEN (SELECT id FROM t) ELSE 0 END AS v FROM t').toRows().map((row) => row.v), [0, 0, 0]);
    failure(() => database.querySync('SELECT CASE WHEN FLIP(id) THEN (SELECT id FROM t) ELSE 0 END AS v FROM t'), ERROR_CODES.CARDINALITY_VIOLATION);
});

test('a function that can change is called once for each row, also when another item needs a subquery', () => {
    const database = createDatabase();
    /** @type {Array<number>} */
    let calls = [];
    database.registerFunction('DRAW', { args: ['INTEGER'], returns: 'INTEGER' }, (/** @type {number} */ id) => {
        calls.push(id);
        return calls.length;
    });
    const ids = [1, 2, 3];
    for (const sql of [
        'SELECT DRAW(id) AS a, (SELECT 42) AS b FROM t', 'SELECT (SELECT 42) AS b, DRAW(id) AS a FROM t', 'SELECT DRAW(id) AS a, (SELECT 42) AS b, id IN (SELECT 1) AS c FROM t',
        'SELECT DRAW(id) + (SELECT 0) AS a, CASE WHEN id = 3 THEN (SELECT 42) END AS b FROM t', 'SELECT SUM(DRAW(id)) AS a, SUM(id + (SELECT 1)) AS b FROM t',
        'SELECT LAG(DRAW(id)) OVER (ORDER BY id) AS a, LAG(id + (SELECT 1)) OVER (ORDER BY id) AS b FROM t'
    ]) {
        calls = [];
        database.querySync(sql);
        assert.deepEqual(calls, ids, sql);
    }
});

test('a sort key that is written like a SELECT item sorts by the value that the result shows', () => {
    const database = createDatabase();
    let calls = 0;
    // The values fall with each call, so a second call for a group would give another order.
    database.registerAggregate('CHANGES', { args: ['INTEGER'], returns: 'INTEGER' }, () => {
        calls += 1;
        return 100 - calls;
    });
    database.registerFunction('TICK', { args: ['INTEGER'], returns: 'INTEGER' }, () => {
        calls += 1;
        return 100 - calls;
    });
    for (const [sql, most] of /** @type {Array<[string, number]>} */ ([
        ['SELECT CHANGES(id) AS v FROM t GROUP BY grp ORDER BY CHANGES(id)', 2],
        ['SELECT CHANGES(id) AS v FROM t GROUP BY grp ORDER BY CHANGES(t.id) DESC', 2],
        ['SELECT DISTINCT CHANGES(id) AS v FROM t GROUP BY grp ORDER BY CHANGES(id)', 2],
        ['SELECT CHANGES(id) + CHANGES(id) AS v, CHANGES(id) AS w FROM t GROUP BY grp ORDER BY CHANGES(id) + CHANGES(id)', 6],
        ['SELECT LAG(TICK(id)) OVER (ORDER BY id) AS v FROM t ORDER BY LAG(TICK(id)) OVER (ORDER BY id)', 3],
        ['SELECT DISTINCT LAG(TICK(id)) OVER (ORDER BY TICK(id)) AS v FROM t ORDER BY LAG(TICK(id)) OVER (ORDER BY TICK(id)) DESC', 6],
        ['SELECT ROW_NUMBER() OVER (ORDER BY CHANGES(id)) AS v FROM t GROUP BY grp ORDER BY ROW_NUMBER() OVER (ORDER BY CHANGES(id))', 2]
    ])) {
        calls = 0;
        const values = database.querySync(sql).toRows().map((row) => /** @type {number|null} */ (row.v));
        const direction = sql.endsWith('DESC') ? -1 : 1;
        const present = values.filter((value) => value !== null);
        assert.deepEqual(present, [...present].sort((left, right) => direction * (left - right)), sql);
        assert.equal(calls, most, sql);
    }
    // Another key has a call of its own, and the calls that were taken back do not disturb it.
    calls = 0;
    database.querySync('SELECT CHANGES(id) AS v FROM t GROUP BY grp ORDER BY CHANGES(id), CHANGES(id) + 1, CHANGES(n)');
    // Two calls for the result, two for the second key, and one for the third, because one group has no value in n.
    assert.equal(calls, 5);
});

test('two equal window functions share one result only when every function in them is deterministic', () => {
    const database = createDatabase();
    const counts = { STEADY: 0, OTHER: 0 };
    for (const name of /** @type {Array<'STEADY'|'OTHER'>} */ (['STEADY', 'OTHER'])) {
        database.registerFunction(name, { args: ['INTEGER'], returns: 'INTEGER', deterministic: name === 'STEADY' }, (/** @type {number} */ value) => {
            counts[name] += 1;
            return value;
        });
        database.querySync(`SELECT LAG(${name}(id)) OVER (ORDER BY id) AS a, LAG(${name}(id)) OVER (ORDER BY id) AS b FROM t`);
        database.querySync(`SELECT ROW_NUMBER() OVER (ORDER BY ${name}(id)) AS a, LAG(id) OVER (ORDER BY ${name}(id)) AS b FROM t`);
    }
    assert.deepEqual(counts, { STEADY: 6, OTHER: 12 });
});

/* ### Scalar functions ### */

test('a scalar function runs once for each row without a NULL, through both drivers', async () => {
    const database = createDatabase();
    /** @type {Array<unknown>} */
    const calls = [];
    database.registerFunction('Parse_Bool', { args: ['TEXT'], returns: 'BOOLEAN', deterministic: true, onNull: 'returnNull' }, function given(/** @type {string} */ text) {
        calls.push([this, text]);
        return /^(y|yes|north)$/i.test(text);
    });
    const sql = 'SELECT id, parse_bool(label) AS answer FROM t WHERE PARSE_BOOL(label) IS NULL OR id < 2 ORDER BY id';
    const expected = [{ id: 1, answer: true }, { id: 2, answer: null }];
    assert.deepEqual(database.querySync(sql).toRows(), expected);
    // WHERE calls it for the two rows with a label, and the SELECT list for the one that is left. The function gets no object of the engine.
    assert.deepEqual(calls, [[undefined, 'north'], [undefined, ''], [undefined, 'north']]);
    assert.deepEqual((await database.query(sql)).toRows(), expected);
    const description = database.describe('SELECT PARSE_BOOL(label) AS answer FROM t');
    assert.deepEqual([description.columns[0].type.name, description.columns[0].nullable, description.columns[0].lineage[0].sourceColumn], ['BOOLEAN', true, 'label']);
    // It works with a constant, in GROUP BY and ORDER BY, and over no rows.
    assert.deepEqual(database.querySync("SELECT PARSE_BOOL('Yes') AS a, PARSE_BOOL(NULL) AS b").toRows(), [{ a: true, b: null }]);
    assert.deepEqual(database.querySync('SELECT PARSE_BOOL(label) AS k, COUNT(*) AS n FROM t GROUP BY PARSE_BOOL(label) HAVING COUNT(*) = 1 ORDER BY PARSE_BOOL(label)').toRows(),
        [{ k: false, n: 1 }, { k: true, n: 1 }, { k: null, n: 1 }]);
    calls.length = 0;
    database.register('nothing', []);
    assert.equal(database.querySync("SELECT PARSE_BOOL('y') AS a FROM nothing").rowCount, 0);
    assert.equal(calls.length, 0);
});

test('a function without arguments, and one that asks for NULL', () => {
    const database = createDatabase();
    let count = 0;
    database.registerFunction('NEXT_NUMBER', { args: [], returns: 'INTEGER' }, () => { count += 1; return count; });
    assert.deepEqual(database.querySync('SELECT NEXT_NUMBER() AS n FROM t').toRows(), [{ n: 1 }, { n: 2 }, { n: 3 }]);
    /** @type {Array<Array<unknown>>} */
    const calls = [];
    database.registerFunction('SEEN', { args: ['INTEGER', 'TEXT', 'BOOLEAN'], returns: 'TEXT', onNull: 'call' }, (...values) => {
        calls.push(values);
        return values[0] === null ? undefined : 'x';
    });
    assert.deepEqual(database.querySync('SELECT SEEN(n, label, flag) AS s FROM t').toRows(), [{ s: 'x' }, { s: null }, { s: 'x' }]);
    assert.deepEqual(calls, [[4, 'north', true], [null, null, null], [-7, '', false]]);
});

test('a function gets and returns each type in the form that a result has', () => {
    const database = createDatabase();
    /** @type {Record<string, unknown>} */
    const seen = {};
    const types = ['BOOLEAN', 'INTEGER', 'BIGINT', 'DOUBLE', 'TEXT', 'DATE', 'TIME', 'TIMESTAMP', 'TIMESTAMP WITH TIME ZONE'];
    for (const type of types) {
        database.registerFunction(`SAME_${type.replaceAll(' ', '_')}`, { args: [type], returns: type }, (value) => { seen[type] = value; return value; });
    }
    const row = database.querySync(`SELECT SAME_BOOLEAN(flag) AS a, SAME_INTEGER(n) AS b, SAME_BIGINT(big) AS c, SAME_DOUBLE(x) AS d, SAME_TEXT(label) AS e, SAME_DATE(CAST(at AS DATE)) AS f,
        SAME_TIME(TIME '14:30:00.25') AS g, SAME_TIMESTAMP(CAST(at AS TIMESTAMP)) AS h, SAME_TIMESTAMP_WITH_TIME_ZONE(at) AS i FROM t WHERE id = 1`).toRows()[0];
    const expected = [true, 4, 5000000000, 0.5, 'north', '2026-12-27', '14:30:00.25', '2026-12-27 22:00:00', new Date('2026-12-28T03:00:00Z')];
    assert.deepEqual(Object.values(row), expected);
    assert.deepEqual(types.map((type) => seen[type]), expected);
    // A narrower value becomes a wider one before the call. A date becomes midnight in the time zone of the session.
    assert.deepEqual(database.querySync("SELECT SAME_DOUBLE(n) AS a, SAME_TIMESTAMP(DATE '2026-01-02') AS b, SAME_TIMESTAMP_WITH_TIME_ZONE(DATE '2026-01-02') AS c FROM t WHERE id = 1").toRows(),
        [{ a: 4, b: '2026-01-02 00:00:00', c: new Date('2026-01-02T05:00:00Z') }]);
    failure(() => database.querySync('SELECT SAME_INTEGER(x) AS a FROM t'), ERROR_CODES.TYPE_MISMATCH, /SAME_INTEGER does not take \(DOUBLE\)\. It takes \(INTEGER\)/);
    failure(() => database.querySync('SELECT SAME_TEXT(label, 1) AS a FROM t'), ERROR_CODES.TYPE_MISMATCH);
    assert.match(String(failure(() => database.querySync('SELECT SAME_TXT(label) AS a FROM t'), ERROR_CODES.UNKNOWN_FUNCTION).suggestion), /SAME_TEXT/);
});

test('a returned value that does not fit its declared type ends the statement, and a value that fits is kept', () => {
    const hostile = new Proxy({}, { get() { throw new Error(SECRET); }, getPrototypeOf() { throw new Error(SECRET); } });
    // For each type: values that do not fit, and values that do with what a result then holds.
    /** @type {Array<[string, Array<unknown>, Array<[unknown, unknown]>]>} */
    const cases = [
        ['BOOLEAN', [1, 'true', {}], [[false, false]]],
        ['INTEGER', [1.5, NaN, Infinity, 2147483648, -2147483649, '5', true, 5000000000n], [[-0, 0], [2147483647, 2147483647], [12n, 12]]],
        ['BIGINT', [0.5, NaN, 2 ** 53, -(2 ** 53), 2n ** 60n, '5'], [[9007199254740991, 9007199254740991], [-9007199254740991n, -9007199254740991], [-0, 0]]],
        ['DOUBLE', ['1', true, 2n ** 60n, new Number(1)], [[NaN, NaN], [-Infinity, -Infinity], [5n, 5]]],
        ['TEXT', [1, false, new String(SECRET), [SECRET], Symbol(SECRET), () => SECRET, hostile], [['', ''], [SECRET, SECRET]]],
        ['DATE', [SECRET, '2026-02-29', new Date(0), 5], [['2024-02-29', '2024-02-29']]],
        ['TIME', ['25:00:00', 5], [['23:59:59.999999', '23:59:59.999999']]],
        ['TIMESTAMP', ['2026-12-31T10:00:00Z', new Date(0)], [['2026-12-31T10:00:00', '2026-12-31 10:00:00']]],
        ['TIMESTAMP WITH TIME ZONE', ['2026-12-31T10:00:00Z', new Date(NaN), 5, {}, hostile], [[new Date(5), new Date(5)]]]
    ];
    for (const [type, wrong, right] of cases) {
        /** @type {unknown} */
        let answer;
        const database = new Database();
        database.registerFunction('F', { args: [], returns: type }, () => answer);
        database.registerAggregate('G', { args: ['INTEGER'], returns: type }, () => answer);
        for (const value of wrong) {
            answer = value;
            const error = failure(() => database.querySync('SELECT F() AS a'), ERROR_CODES.FUNCTION_FAILED, new RegExp(`The function F returned a value that does not fit its declared type ${type}\\.`));
            assert.equal(error.category, ERROR_CATEGORIES.FUNCTION);
            failure(() => database.querySync('SELECT G(1) AS a'), ERROR_CODES.FUNCTION_FAILED, /The function G returned a value that does not fit/);
        }
        for (const [value, expected] of [...right, [null, null], [undefined, null]]) {
            answer = value;
            assert.deepEqual(database.querySync('SELECT F() AS a, G(1) AS b').toRows(), [{ a: expected, b: expected }], type);
        }
    }
});

test('a promise is refused, and its failure never surfaces later', async () => {
    const database = new Database();
    database.registerFunction('LATER', { args: [], returns: 'INTEGER' }, async () => { throw new Error(SECRET); });
    database.registerAggregate('LATER_TOTAL', { args: ['INTEGER'], returns: 'INTEGER' }, async () => 1);
    failure(() => database.querySync('SELECT LATER() AS a'), ERROR_CODES.FUNCTION_FAILED, /The function LATER returned a promise in place of a value/);
    failure(() => database.querySync('SELECT LATER_TOTAL(1) AS a'), ERROR_CODES.FUNCTION_FAILED, /returned a promise/);
    // An unhandled rejection would fail this test while it waits.
    await new Promise((resolve) => { setTimeout(resolve, 5); });
});

test('an error of a function is only the cause, and the database works on afterward', async () => {
    const database = createDatabase();
    /** @type {unknown} */
    let next;
    database.registerFunction('BREAKS', { args: ['TEXT'], returns: 'TEXT' }, () => { throw next; });
    database.registerAggregate('BREAKS_TOO', { args: ['TEXT'], returns: 'TEXT' }, () => { throw next; });
    for (next of [new Error(SECRET), new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, SECRET), SECRET, null]) {
        for (const name of ['BREAKS', 'BREAKS_TOO']) {
            const error = failure(() => database.querySync(`SELECT ${name}(label) AS a FROM t`), ERROR_CODES.FUNCTION_FAILED, new RegExp(`The function ${name} threw an error\\.`));
            assert.equal(error.cause, next);
            assert.equal(error.profile, 'native');
            await assert.rejects(database.query(`SELECT ${name}(label) AS a FROM t`), (rejected) => rejected instanceof TallykeetError && rejected.code === ERROR_CODES.FUNCTION_FAILED.code);
        }
    }
    // A function is called only for a row that reaches it, as decision 0008 rules.
    assert.deepEqual(database.querySync("SELECT CASE WHEN id > 0 THEN 'x' ELSE BREAKS(label) END AS a FROM t LIMIT 1").toRows(), [{ a: 'x' }]);
    assert.equal(database.querySync('SELECT BREAKS(label) AS a FROM t LIMIT 0').rowCount, 0);
});

test('a function cannot use the database while a statement runs it', () => {
    const database = createDatabase();
    /** @type {() => unknown} */
    let action = () => undefined;
    database.registerFunction('CALLS_BACK', { args: [], returns: 'INTEGER' }, () => { action(); return 1; });
    const actions = [
        () => database.querySync('SELECT 1 AS a'), () => database.register('u', []), () => database.unregister('t'), () => database.describe('SELECT 1 AS a'),
        () => database.registerFunction('G', { args: [], returns: 'INTEGER' }, () => 1), () => database.close()
    ];
    for (action of actions) {
        const error = failure(() => database.querySync('SELECT CALLS_BACK() AS a'), ERROR_CODES.FUNCTION_FAILED);
        assert.match(String(error.cause), /The function CALLS_BACK called the Database while a statement was running the function/);
    }
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n FROM t').toRows(), [{ n: 3 }]);

    // Looking at what a function returned can run its code too.
    const attack = () => {
        database.close();
        return undefined;
    };
    const objects = {
        THENABLE: () => ({ then: attack }),
        THEN_GETTER: () => Object.defineProperty({}, 'then', { get: attack }),
        PROXY: () => new Proxy({}, { getPrototypeOf: () => { database.close(); return null; }, get: attack })
    };
    for (const [name, code] of Object.entries(objects)) {
        for (const type of ['INTEGER', 'TEXT', 'TIMESTAMP WITH TIME ZONE']) {
            const own = `${name}_${type.slice(0, 4)}`;
            database.registerFunction(`F_${own}`, { args: [], returns: type }, code);
            database.registerAggregate(`A_${own}`, { args: ['INTEGER'], returns: type }, code);
            database.registerTableFunction(`T_${own}`, { args: [], columns: [{ name: 'v', type }] }, () => [{ v: code() }]);
            for (const sql of [`SELECT F_${own}() AS v`, `SELECT A_${own}(id) AS v FROM t`, `SELECT v FROM T_${own}() AS q`]) {
                failure(() => database.querySync(sql), ERROR_CODES.FUNCTION_FAILED);
                assert.equal(database.querySync('SELECT COUNT(*) AS n FROM t').rowCount, 1, sql);
            }
        }
        database.registerTableFunction(`R_${name}`, { args: [], columns: [{ name: 'v', type: 'TEXT' }] }, /** @type {any} */ (code));
        assert.throws(() => database.querySync(`SELECT v FROM R_${name}() AS q`), TallykeetError);
        assert.equal(database.querySync('SELECT COUNT(*) AS n FROM t').rowCount, 1, name);
    }
});

test('calls of a function that is not deterministic are not merged, and calls of one that is are', () => {
    let count = 0;
    const draw = () => { count += 1; return count; };
    const database = createDatabase();
    database.registerFunction('DRAW', { args: [], returns: 'INTEGER' }, draw);
    database.registerFunction('SURE', { args: [], returns: 'INTEGER', deterministic: true }, draw);
    database.registerAggregate('PICK', { args: ['INTEGER'], returns: 'INTEGER' }, draw);
    database.registerAggregate('PICK_SURE', { args: ['INTEGER'], returns: 'INTEGER', deterministic: true }, draw);
    const callsOf = (/** @type {string} */ sql) => { count = 0; database.querySync(sql); return count; };
    assert.equal(callsOf('SELECT DRAW() AS a, DRAW() AS b FROM t'), 6);
    assert.equal(callsOf('SELECT SUM(DRAW()) AS a, SUM(1 + DRAW()) AS b, SUM(1 + DRAW()) AS c FROM t'), 9);
    assert.equal(callsOf('SELECT SUM(SURE()) AS a, SUM(SURE()) AS b FROM t'), 3);
    assert.equal(callsOf('SELECT PICK(id) AS a, PICK(id) AS b FROM t'), 2);
    assert.equal(callsOf('SELECT PICK_SURE(id) AS a, PICK_SURE(id) AS b FROM t'), 1);
    // The same expression in GROUP BY or ORDER BY stands for the value of the SELECT item.
    assert.equal(callsOf('SELECT DRAW() AS a FROM t ORDER BY DRAW()'), 3);
    assert.equal(callsOf('SELECT DRAW() AS a FROM t GROUP BY DRAW()'), 3);
});

/* ### Aggregates ### */

test('an aggregate gets the values of each group without the NULLs, and a group without a value gives NULL', async () => {
    const database = createDatabase();
    /** @type {Array<unknown>} */
    const given = [];
    for (const [name, type] of [['NUMBERS', 'DOUBLE'], ['FLAGS', 'BOOLEAN'], ['TEXTS', 'TEXT'], ['DAYS', 'DATE'], ['INSTANTS', 'TIMESTAMP WITH TIME ZONE']]) {
        database.registerAggregate(name, { args: [type], returns: 'INTEGER' }, (values) => { given.push(values); return values.length; });
    }
    const sql = 'SELECT grp AS g, NUMBERS(n) AS a, FLAGS(flag) AS b, TEXTS(label) AS c, DAYS(CAST(at AS DATE)) AS d, INSTANTS(at) AS e FROM t GROUP BY grp ORDER BY grp';
    const expected = [{ g: 'a', a: 2, b: 2, c: 2, d: 2, e: 2 }, { g: 'b', a: null, b: null, c: null, d: null, e: null }];
    assert.deepEqual(database.querySync(sql).toRows(), expected);
    assert.deepEqual(given, [Float64Array.from([4, -7]), [true, false], ['north', ''], ['2026-12-27', '2026-03-08'], [new Date('2026-12-28T03:00:00Z'), new Date('2026-03-08T07:00:00Z')]]);
    assert.deepEqual((await database.query(sql)).toRows(), expected);
    // A date is converted to the type that the aggregate takes.
    given.length = 0;
    database.querySync("SELECT INSTANTS(DATE '2026-01-02') AS a");
    assert.deepEqual(given, [[new Date('2026-01-02T05:00:00Z')]]);
    // Over no rows a statement without GROUP BY has one group, and the function is not called for it.
    given.length = 0;
    database.register('nothing', []);
    assert.deepEqual(database.querySync('SELECT NUMBERS(1) AS a FROM nothing').toRows(), [{ a: null }]);
    assert.equal(database.querySync('SELECT NUMBERS(1) AS a FROM nothing GROUP BY 1 + 1').rowCount, 0);
    assert.equal(given.length, 0);
    failure(() => database.querySync('SELECT NUMBERS(label) AS a FROM t'), ERROR_CODES.TYPE_MISMATCH);
    failure(() => database.querySync('SELECT NUMBERS(*) AS a FROM t'), ERROR_CODES.TYPE_MISMATCH);
    failure(() => database.querySync('SELECT id FROM t WHERE NUMBERS(n) > 1'), ERROR_CODES.GROUPING_ERROR);
});

test('an aggregate written by a host gives the answers of the built-in ones, over several batches and many groups', () => {
    const database = new Database();
    database.register('m', Array.from({ length: 7000 }, (_, index) => ({ g: index % 700, n: index % 7 === 0 ? null : (index * 7919) % 1000, s: `k${(index * 31) % 97}` })));
    database.registerAggregate('MY_SUM', { args: ['BIGINT'], returns: 'BIGINT' }, (/** @type {any} */ values) => values.reduce((/** @type {number} */ total, /** @type {number} */ value) => total + value, 0));
    database.registerAggregate('MY_MAX', { args: ['TEXT'], returns: 'TEXT' }, (values) => { values.sort(); return values[values.length - 1]; });
    const result = database.querySync('SELECT MY_SUM(n) AS a, SUM(n) AS b, MY_MAX(s) AS c, MAX(s) AS d FROM m GROUP BY g');
    assert.equal(result.rowCount, 700);
    for (const { a, b, c, d } of result.toRows()) {
        assert.deepEqual([a, c], [b, d]);
    }
    // Each group has an array of its own, so a function that changes it reaches no other group and no table.
    database.registerAggregate('SPOILS', { args: ['DOUBLE'], returns: 'DOUBLE' }, (/** @type {any} */ values) => { const first = values[0]; new Float64Array(values.buffer).fill(-1); return first; });
    assert.equal(database.querySync('SELECT SPOILS(g) AS a, SPOILS(g) AS b FROM m GROUP BY g HAVING SPOILS(g) <> MIN(g)').rowCount, 0);
});

test('the state of an aggregate of a host can be merged', () => {
    const entry = createHostFunction('aggregate', 'JOINED', { args: ['TEXT'], returns: 'TEXT' }, (/** @type {Array<string>} */ values) => values.join('+'), createHostCode());
    const aggregate = /** @type {import('../../src/functions/host-reducer.js').ReducerGroupedAggregate} */ (entry.implementation);
    const vector = (/** @type {Array<string>} */ values) => /** @type {any} */ ({ type: { name: 'TEXT' }, storage: 'strings', length: values.length, values, validity: null });
    const target = aggregate.init();
    aggregate.step(target, 2, Int32Array.from([0, 1]), 2, [vector(['a', 'b'])]);
    const other = aggregate.init();
    aggregate.step(other, 2, Int32Array.from([1, 0, 1]), 3, [vector(['c', 'd', 'e'])]);
    aggregate.merge(target, 3, other, Int32Array.from([2, 1]), 2);
    // Group 0 of the other state is group 2 of the target, and its group 1 is group 1.
    assert.deepEqual(aggregate.final(target, 3).values, ['a', 'b+c+e', 'd']);
    assert.ok(aggregate.bytes(target) > aggregate.bytes(other));
});

/* ### Limits ### */

test('the memory limit counts the collected values and the texts of functions', () => {
    const database = new Database({ limits: { memoryBytes: 1000000 } });
    database.register('m', Array.from({ length: 30000 }, (_, index) => ({ n: index })));
    database.registerAggregate('SIZE', { args: ['INTEGER'], returns: 'INTEGER' }, (values) => values.length);
    database.registerAggregate('WIDE', { args: ['INTEGER'], returns: 'TEXT' }, () => 'x'.repeat(100000));
    database.registerFunction('LONG', { args: ['INTEGER'], returns: 'TEXT' }, () => 'x'.repeat(1000));
    assert.deepEqual(database.querySync('SELECT COUNT(n) AS a FROM m').toRows(), [{ a: 30000 }]);
    failure(() => database.querySync('SELECT SIZE(n) AS a FROM m'), ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit/);
    failure(() => database.querySync('SELECT LONG(n) AS a FROM m'), ERROR_CODES.RESOURCE_LIMIT);
    // The text counts as it arrives, so a few large texts already pass the limit.
    let calls = 0;
    database.registerFunction('HUGE', { args: ['INTEGER'], returns: 'TEXT' }, () => { calls += 1; return 'x'.repeat(100000); });
    failure(() => database.querySync('SELECT COUNT(HUGE(n)) AS a FROM m'), ERROR_CODES.RESOURCE_LIMIT);
    assert.ok(calls < 10, `The statement made ${calls} calls.`);
    // The statement returns one number, so only the grouping step can count the texts.
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS a FROM (SELECT WIDE(n) AS w FROM m WHERE n < 2 GROUP BY n) AS q').toRows(), [{ a: 2 }]);
    failure(() => database.querySync('SELECT COUNT(*) AS a FROM (SELECT WIDE(n) AS w FROM m WHERE n < 6 GROUP BY n) AS q'), ERROR_CODES.RESOURCE_LIMIT);
    // The memory of a statement that failed is free again.
    assert.deepEqual(database.querySync('SELECT SIZE(n) AS a FROM m WHERE n < 2000').toRows(), [{ a: 2000 }]);
});

test('the time limit and a request to cancel are seen between two calls of a function', async () => {
    const wait = () => { const end = Date.now() + 4; while (Date.now() < end) { /* Work that takes time. */ } return 1; };
    let calls = 0;
    const rows = Array.from({ length: 2000 }, (_, index) => ({ n: index }));
    const database = new Database({ limits: { timeMs: 40 } });
    database.register('m', rows);
    database.registerFunction('SLOW', { args: ['INTEGER'], returns: 'INTEGER' }, () => { calls += 1; return wait(); });
    database.registerAggregate('SLOW_TOTAL', { args: ['INTEGER'], returns: 'INTEGER' }, () => { calls += 1; return wait(); });
    for (const sql of ['SELECT SLOW(n) AS a FROM m', 'SELECT SLOW_TOTAL(n) AS a FROM m GROUP BY n']) {
        calls = 0;
        failure(() => database.querySync(sql), ERROR_CODES.RESOURCE_LIMIT, /ran longer than its time limit/);
        assert.ok(calls < 50, `${sql} made ${calls} calls.`);
        await assert.rejects(database.query(sql), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.RESOURCE_LIMIT.code);
    }
    const controller = new AbortController();
    const patient = new Database();
    patient.register('m', rows);
    calls = 0;
    patient.registerFunction('STOPS', { args: ['INTEGER'], returns: 'INTEGER' }, () => { calls += 1; if (calls === 5) { controller.abort(); } return 1; });
    failure(() => patient.querySync('SELECT STOPS(n) AS a FROM m', undefined, { signal: controller.signal }), ERROR_CODES.CANCELLED);
    assert.equal(calls, 5);
});

/* ### Registration ### */

test('a name that is wrong or taken is refused', () => {
    const database = createDatabase();
    const register = (/** @type {any} */ name) => database.registerFunction(name, { args: [], returns: 'INTEGER' }, () => 1);
    for (const name of [undefined, null, 5, '', ' ', '1F', 'two words', 'a-b', SECRET, 'caf\u00e9', 'x'.repeat(101)]) {
        failure(() => register(name), ERROR_CODES.INVALID_ARGUMENT, /The name of a function must have 1 to 100 letters/);
    }
    const taken = [...BUILT_IN_FUNCTIONS, ...BINDER_FUNCTIONS].flatMap((entry) => [entry.name, ...entry.aliases]);
    for (const name of [...taken, ...CALL_WORDS, 'max', 'Generate_Series', 'cast', 'select']) {
        failure(() => register(name), ERROR_CODES.INVALID_ARGUMENT, /already has a meaning in SQL statements/);
    }
    register('mine');
    failure(() => register('MINE'), ERROR_CODES.INVALID_ARGUMENT, /A function named "MINE" is registered already/);
    failure(() => database.registerAggregate('Mine', { args: ['TEXT'], returns: 'TEXT' }, () => ''), ERROR_CODES.INVALID_ARGUMENT, /registered already/);
    // A name that an object inherits is a name like any other.
    register('constructor');
    register('__proto__');
    assert.deepEqual(database.querySync('SELECT mine() AS a, constructor() AS b, __proto__() AS c').toRows(), [{ a: 1, b: 1, c: 1 }]);
    // Another Database does not have the functions of this one, and a closed one takes no function.
    failure(() => new Database().querySync('SELECT mine() AS a'), ERROR_CODES.UNKNOWN_FUNCTION);
    database.close();
    failure(() => register('late'), ERROR_CODES.INVALID_ARGUMENT, /closed/);
});

test('a signature that is wrong or not built is refused, and the engine keeps its own copy', () => {
    const database = createDatabase();
    const scalar = (/** @type {any} */ signature, /** @type {any} */ implementation) => database.registerFunction('F', signature, implementation);
    const aggregate = (/** @type {any} */ signature, /** @type {any} */ implementation) => database.registerAggregate('F', signature, implementation);
    const one = () => 1;
    const good = { args: ['INTEGER'], returns: 'INTEGER' };
    /** @type {Array<[() => unknown, {code: string}, RegExp]>} */
    const cases = [
        [() => scalar(undefined, one), ERROR_CODES.INVALID_ARGUMENT, /needs a signature/],
        [() => scalar('INTEGER', one), ERROR_CODES.INVALID_ARGUMENT, /needs a signature/],
        [() => scalar({ returns: 'INTEGER' }, one), ERROR_CODES.INVALID_ARGUMENT, /needs the list args/],
        [() => scalar({ args: [SECRET], returns: 'INTEGER' }, one), ERROR_CODES.INVALID_ARGUMENT, /Argument 1 in the signature of a function needs the name of an SQL type/],
        [() => scalar({ args: ['INTEGER', 'NULL'], returns: 'INTEGER' }, one), ERROR_CODES.INVALID_ARGUMENT, /Argument 2/],
        [() => scalar({ args: [] }, one), ERROR_CODES.INVALID_ARGUMENT, /The key returns/],
        [() => scalar({ ...good, onNull: SECRET }, one), ERROR_CODES.INVALID_ARGUMENT, /The key onNull/],
        [() => scalar({ ...good, deterministic: 'yes' }, one), ERROR_CODES.INVALID_ARGUMENT, /The key deterministic/],
        [() => scalar({ ...good, onnull: 'call' }, one), ERROR_CODES.INVALID_ARGUMENT, /has a key that a function of the kind "scalar" does not have/],
        [() => scalar({ ...good, columns: [{ name: 'a', type: 'TEXT' }] }, one), ERROR_CODES.INVALID_ARGUMENT, /has a key/],
        [() => scalar(good, undefined), ERROR_CODES.INVALID_ARGUMENT, /must be a JavaScript function/],
        [() => scalar(good, {}), ERROR_CODES.INVALID_ARGUMENT, /must be a JavaScript function/],
        [() => aggregate(good, 'sum'), ERROR_CODES.INVALID_ARGUMENT, /must be a JavaScript function/],
        [() => scalar({ get args() { throw new Error(SECRET); }, returns: 'INTEGER' }, one), ERROR_CODES.INVALID_ARGUMENT, /The signature of a function threw an error/],
        [() => scalar({ args: Object.defineProperty(['TEXT'], 0, { get() { throw new Error(SECRET); } }), returns: 'INTEGER' }, one), ERROR_CODES.INVALID_ARGUMENT, /The signature of a function threw an error/],
        [() => scalar({ args: ['ANY'], returns: 'INTEGER' }, one), ERROR_CODES.NOT_IMPLEMENTED, /a value of any type/],
        [() => scalar({ args: ['DECIMAL'], returns: 'INTEGER' }, one), ERROR_CODES.NOT_IMPLEMENTED, /the type DECIMAL/],
        [() => scalar({ args: ['INTEGER'], returns: 'INTERVAL' }, one), ERROR_CODES.NOT_IMPLEMENTED, /the type INTERVAL/],
        [() => scalar({ ...good, vectorized: true }, one), ERROR_CODES.NOT_IMPLEMENTED, /"vectorized"/],
        [() => scalar({ ...good, neverNull: true }, one), ERROR_CODES.NOT_IMPLEMENTED, /"neverNull"/],
        [() => aggregate({ ...good, params: ['DOUBLE'] }, one), ERROR_CODES.NOT_IMPLEMENTED, /"params"/],
        [() => aggregate({ ...good, onNull: 'call' }, one), ERROR_CODES.NOT_IMPLEMENTED, /NULL values to an aggregate/],
        [() => aggregate({ args: ['DOUBLE', 'DOUBLE'], returns: 'DOUBLE' }, one), ERROR_CODES.NOT_IMPLEMENTED, /exactly one value/],
        [() => aggregate(good, { init: one, step: one, merge: one, final: one }), ERROR_CODES.NOT_IMPLEMENTED, /init, step, merge, and final/]
    ];
    for (const [work, definition, pattern] of cases) {
        failure(work, definition, pattern);
    }
    // Nothing of a refused function is kept, and a later change of the signature has no effect.
    const mutable = { args: ['INTEGER'], returns: 'INTEGER', params: [], vectorized: false };
    database.registerFunction('F', mutable, (value) => value);
    mutable.args.push('TEXT');
    mutable.returns = 'TEXT';
    assert.deepEqual(database.querySync('SELECT F(5) AS a').toRows(), [{ a: 5 }]);
});

test('SHOW FUNCTIONS lists the functions of the host with their types', () => {
    const database = createDatabase();
    database.registerFunction('Mine', { args: ['TEXT', 'INTEGER'], returns: 'DATE' }, () => null);
    database.registerAggregate('My_Total', { args: ['DOUBLE'], returns: 'DOUBLE' }, () => null);
    database.registerTableFunction('My_Rows', { args: [], columns: [{ name: 'a', type: 'TEXT' }] }, () => []);
    const rows = database.querySync('SHOW FUNCTIONS').toRows().filter((row) => /^MY|^MINE/.test(String(row.name)));
    assert.deepEqual(rows, [
        { name: 'MINE', kind: 'scalar', arguments: 'TEXT, INTEGER', returns: 'DATE', aliases: null, review_status: null },
        { name: 'MY_ROWS', kind: 'table', arguments: '', returns: null, aliases: null, review_status: null },
        { name: 'MY_TOTAL', kind: 'aggregate', arguments: 'DOUBLE', returns: 'DOUBLE', aliases: null, review_status: null }
    ]);
});

/* ### Add-ins ### */

/**
 * @param {string} name
 * @param {(registry: import('../../src/core/addins.js').AddinRegistry) => void} install
 * @param {Array<string>} [needs]
 * @returns {import('../../src/core/addins.js').Addin}
 */
const packWith = (name, install, needs = []) => ({ name, version: '1', apiVersion: ADDIN_INTERFACE_VERSION, needs, install });

test('an add-in supplies a scalar function under the rules of registerFunction and of its capabilities', () => {
    /** @type {any} */
    const half = { name: 'half', kind: 'scalar', signature: { args: ['DOUBLE'], returns: 'DOUBLE' }, implementation: (/** @type {number} */ x) => x / 2 };
    const pack = packWith('pack', (registry) => registry.function(half));
    assert.deepEqual(new Database({ addins: [pack] }).querySync('SELECT HALF(3) AS a, HALF(NULL) AS b').toRows(), [{ a: 1.5, b: null }]);
    const database = createDatabase();
    failure(() => database.use(packWith('pack', (registry) => registry.function(half), ['network'])), ERROR_CODES.CAPABILITY_NOT_GRANTED);
    /** @type {Array<[any, {code: string}, RegExp]>} */
    const refused = [
        [null, ERROR_CODES.ADDIN_REJECTED, /does not say its kind/],
        [{ ...half, kind: SECRET }, ERROR_CODES.ADDIN_REJECTED, /does not say its kind/],
        [{ ...half, name: 'MAX' }, ERROR_CODES.ADDIN_REJECTED, /The add-in "pack" supplied a function that the engine cannot use\. The name "MAX" already has a meaning/],
        [{ ...half, name: SECRET }, ERROR_CODES.ADDIN_REJECTED, /The name of a function must have/],
        [{ ...half, signature: { args: [SECRET], returns: 'TEXT' } }, ERROR_CODES.ADDIN_REJECTED, /needs the name of an SQL type/],
        [{ ...half, implementation: undefined }, ERROR_CODES.ADDIN_REJECTED, /must be a JavaScript function/],
        [Object.defineProperty({ ...half }, 'signature', { get() { throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, SECRET); } }), ERROR_CODES.ADDIN_REJECTED, /failed while it was installed/],
        [{ ...half, kind: 'aggregate' }, ERROR_CODES.NOT_IMPLEMENTED, /install an aggregate from an add-in/],
        [{ ...half, kind: 'table' }, ERROR_CODES.NOT_IMPLEMENTED, /install a table function from an add-in/],
        [{ ...half, signature: { args: ['DECIMAL'], returns: 'TEXT' } }, ERROR_CODES.NOT_IMPLEMENTED, /the type DECIMAL/],
        [{ ...half, aliases: ['H'] }, ERROR_CODES.NOT_IMPLEMENTED, /use "aliases"/],
        [{ ...half, status: 'reviewed' }, ERROR_CODES.NOT_IMPLEMENTED, /use "status"/]
    ];
    for (const [entry, definition, pattern] of refused) {
        // The first function is fine, and it is not kept either.
        failure(() => database.use(packWith('pack', (registry) => { registry.function(half); registry.function(entry); })), definition, pattern);
        failure(() => database.querySync('SELECT HALF(3) AS a'), ERROR_CODES.UNKNOWN_FUNCTION);
    }
    failure(() => database.use(packWith('pack', (registry) => { registry.function(half); registry.function({ ...half, name: 'HALF' }); })), ERROR_CODES.ADDIN_REJECTED, /two functions named "HALF"/);
    // A host that registers the same name while the add-in is installed leaves the add-in out as a whole.
    failure(() => database.use(packWith('pack', (registry) => {
        registry.function(half);
        registry.function({ ...half, name: 'THIRD' });
        database.registerFunction('HALF', { args: ['DOUBLE'], returns: 'DOUBLE' }, () => 7);
    })), ERROR_CODES.ADDIN_REJECTED);
    assert.deepEqual(database.querySync('SELECT HALF(3) AS a').toRows(), [{ a: 7 }]);
    failure(() => database.querySync('SELECT THIRD(3) AS a'), ERROR_CODES.UNKNOWN_FUNCTION);
    failure(() => database.use(pack), ERROR_CODES.ADDIN_REJECTED, /A function named "HALF" is registered already/);
    // The parts of an entry that are empty are no reason to refuse it.
    database.use(packWith('pack', (registry) => registry.function({ ...half, name: 'QUARTER_OF', aliases: [], profiles: [], language: 'javascript', implementation: (/** @type {number} */ x) => x / 4 })));
    assert.deepEqual(database.querySync('SELECT QUARTER_OF(3) AS a').toRows(), [{ a: 0.75 }]);
    failure(() => database.use(packWith('other', (registry) => registry.function({ ...half, name: 'quarter_of' }))), ERROR_CODES.ADDIN_REJECTED, /registered already/);
});
