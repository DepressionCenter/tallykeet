// This file is part of Tallykeet
// tests/engine/optimizer.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests that a rewritten statement ends in the same way as the statement that the binder returned.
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

// The optimizer may change how a statement runs and nothing else. Each statement here runs with the
// rules of the optimizer and without them, and the two have to agree in the rows, in their order, in
// the error, and in every diagnostic with its count. No option of the Database turns the rules off,
// so the tests put the stages of the engine together themselves.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../../src/catalog/memory-catalog.js';
import { DEFAULT_SCHEMA, RELATION_KINDS } from '../../src/core/catalog.js';
import { ERROR_CODES, TallykeetError } from '../../src/core/errors.js';
import { NATIVE_PROFILE, PROFILES } from '../../src/core/profiles.js';
import { createTimeZone } from '../../src/core/time-zones.js';
import { createExecutionContext, runPlan } from '../../src/exec/driver.js';
import { createResultCollector } from '../../src/exec/result.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { createFunctionRegistry } from '../../src/functions/registry.js';
import { REWRITE_RULES } from '../../src/plan/optimizer.js';
import { createObjectRowsSource } from '../../src/sources/object-rows.js';
import { planLines, prepareStatement } from '../../src/statement.js';
import { createEdgeRows, createSideRows, createStatementGenerator } from '../harness/lib/statement-generator.mjs';

/**
 * How a statement ended.
 * @typedef {object} Outcome
 * @property {string|null} error The code of the error, or null for a result.
 * @property {Array<unknown>} rows
 * @property {Array<{code: string, count: number}>} diagnostics
 * @property {Array<string>} plan The lines of the plan. Empty for a statement that failed before it ran.
 */

/**
 * Creates a function that runs statements over some tables.
 * @param {Record<string, Array<Record<string, unknown>>>} tables The rows of each table, by table name.
 * @returns {(sql: string, rules: ReadonlyArray<import('../../src/plan/optimizer.js').RewriteRule>) => Outcome}
 */
function createRunner(tables) {
    const catalog = createCatalog();
    for (const [name, rows] of Object.entries(tables)) {
        const source = createObjectRowsSource(name, rows);
        catalog.put({ schema: DEFAULT_SCHEMA, name, kind: RELATION_KINDS.TABLE, columns: source.describe().schema, revision: 1, hidden: false, source });
    }
    const environment = { catalog, functions: createFunctionRegistry(BUILT_IN_FUNCTIONS), timeZone: createTimeZone('UTC'), weekStart: 0, now: () => 0, profile: NATIVE_PROFILE, profiles: PROFILES };
    return (sql, rules) => {
        /** @type {Array<string>} */
        let plan = [];
        try {
            const prepared = prepareStatement(sql, undefined, environment, rules);
            plan = planLines(prepared.tree);
            const { context, diagnostics } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 512 * 1024 * 1024, timeMs: 60000 } });
            const collector = createResultCollector(prepared.columns, context, undefined);
            runPlan(prepared.root, context, collector.add);
            const rows = collector.finish(diagnostics).toRows().map((row) => Object.values(row));
            return { error: null, rows, diagnostics: diagnostics.map(({ code, count }) => ({ code, count })), plan };
        } catch (error) {
            if (!(error instanceof TallykeetError)) {
                throw error;
            }
            return { error: error.code, rows: [], diagnostics: [], plan };
        }
    };
}

/**
 * Runs a statement with the rules and without them, and checks that nothing but the plan differs.
 * @param {ReturnType<typeof createRunner>} run
 * @param {string} sql
 * @returns {{outcome: Outcome, isRewritten: boolean}} The outcome with the rules, and whether they changed the plan.
 */
function compareRules(run, sql) {
    const { plan: planned, ...outcome } = run(sql, REWRITE_RULES);
    const { plan, ...plain } = run(sql, []);
    assert.deepEqual(outcome, plain, sql);
    return { outcome: { ...outcome, plan: planned }, isRewritten: planned.join('\n') !== plan.join('\n') };
}

// Grain: one row for each id, and one row for each pid. The columns id and pid are never NULL, and k and q hold a NULL.
const TABLES = {
    a: [{ id: 1, k: 1, d: 0 }, { id: 2, k: null, d: 1 }, { id: 3, k: 7, d: 2147483647 }],
    b: [{ pid: 1, q: 1, e: 0 }, { pid: 2, q: 7, e: 1 }, { pid: 3, q: null, e: 2147483647 }, { pid: 4, q: 1, e: 5 }],
    c: [{ cid: 1, r: 1 }, { cid: 2, r: 2 }],
    none: [{ x: 1 }].filter(() => false)
};

test('an equality in WHERE between two tables becomes a key of their join, whether a comma, CROSS JOIN, or JOIN stands between them', () => {
    const run = createRunner(TABLES);
    const joinOf = (/** @type {string} */ sql) => {
        const { outcome } = compareRules(run, sql);
        assert.equal(outcome.error, null, sql);
        return outcome.plan.map((line) => line.trim()).filter((line) => /^(Join|Filter)/.test(line));
    };
    assert.deepEqual(joinOf('SELECT id, pid FROM a, b WHERE k = q'), ['Join: INNER, 1 equal key']);
    assert.deepEqual(joinOf('SELECT id, pid FROM a CROSS JOIN b WHERE q = k AND id = pid AND e > 0'), ['Filter: WHERE', 'Join: INNER, 2 equal keys']);
    assert.deepEqual(joinOf('SELECT id, pid FROM a JOIN b ON id = pid WHERE k = q'), ['Join: INNER, 2 equal keys']);
    assert.deepEqual(joinOf('SELECT id, pid FROM a JOIN b ON id < pid WHERE k = q'), ['Join: INNER, 1 equal key, a condition for each pair']);
    // Each equality goes to the lowest join that has both tables.
    assert.deepEqual(joinOf('SELECT id FROM a, b, c WHERE cid = pid AND id = pid'), ['Join: INNER, 1 equal key', 'Join: INNER, 1 equal key']);
    assert.deepEqual(joinOf('SELECT id FROM a, (b CROSS JOIN c) WHERE cid = pid'), ['Join: CROSS', 'Join: INNER, 1 equal key']);
    // The stage reaches every query of a statement.
    assert.deepEqual(joinOf('SELECT n FROM (SELECT COUNT(*) AS n FROM a, b WHERE k = q) AS s'), ['Join: INNER, 1 equal key']);
    assert.deepEqual(joinOf('SELECT id FROM a, b WHERE k = q UNION ALL SELECT id FROM a, b WHERE id = pid'), ['Join: INNER, 1 equal key', 'Join: INNER, 1 equal key']);
    assert.deepEqual(joinOf('SELECT (SELECT COUNT(*) FROM a, b WHERE k = q) + (SELECT COUNT(*) FROM c) AS n, id IN (SELECT id FROM a, b WHERE k = q) AS m FROM a'),
        ['Join: INNER, 1 equal key', 'Join: INNER, 1 equal key']);
});

test('an equality in WHERE stays there when a key would change which error a statement ends with or what a diagnostic counts', () => {
    const run = createRunner(TABLES);
    const overflow = ERROR_CODES.NUMERIC_OVERFLOW.code;
    /** @type {Array<[string, string|null]>} */
    const cases = [
        // The equality is NULL for a pair with a NULL key, so AND computes the sum after it, and the sum fails.
        ['SELECT id FROM a, b WHERE k = q AND e + 1 > 0', overflow],
        // The condition before the equality is computed for every pair.
        ['SELECT id FROM a, b WHERE e + 1 > 0 AND id = pid', overflow],
        // The key would be computed for the rows of one table although the other one has none.
        ['SELECT id FROM a, (SELECT pid AS p FROM b WHERE pid > 9) AS s WHERE d + 1 = p', null],
        // A division by zero counts each pair for which it is computed.
        ['SELECT id FROM a, b WHERE k = q AND 1 / e > 0', null],
        ['SELECT id FROM a, b WHERE id = 1 / e AND id = pid', null],
        // The condition of the join, and a key of a join above it, are computed for the pairs that the new key would leave out.
        ['SELECT id FROM a JOIN b ON e + 1 > 0 WHERE id = pid', overflow],
        ['SELECT id FROM (a CROSS JOIN b) JOIN c ON d + 1 = cid WHERE id = pid', overflow],
        ['SELECT id FROM (a CROSS JOIN b) JOIN c ON d + e > cid WHERE id = pid', overflow],
        // An outer join returns rows that have no partner, and WHERE removes them.
        ['SELECT id, pid FROM a LEFT JOIN b ON id < pid WHERE k = q', null],
        ['SELECT id, pid FROM a FULL JOIN b ON id < pid WHERE k = q', null],
        ['SELECT id, pid FROM (a CROSS JOIN c) RIGHT JOIN b ON id < pid WHERE id = cid', null],
        // Neither side reads one table alone, or one table has both columns.
        ['SELECT id FROM a, b WHERE id + pid = 2', null],
        ['SELECT id FROM a, b WHERE id = k', null],
        ['SELECT id FROM a, b WHERE k = NULL', null],
        ['SELECT id FROM a, b WHERE k = q OR id = pid', null],
        ['SELECT id FROM a, b WHERE k = (SELECT MAX(q) FROM b)', null]
    ];
    for (const [sql, error] of cases) {
        const { outcome, isRewritten } = compareRules(run, sql);
        assert.equal(outcome.error, error, sql);
        assert.equal(isRewritten, false, sql);
    }
});

test('a condition that can fail may stand after an equality that is never NULL', () => {
    const run = createRunner(TABLES);
    // The sum is computed for the pairs whose keys are equal, with the key and without it.
    for (const [sql, error] of /** @type {Array<[string, string|null]>} */ ([
        ['SELECT id FROM a, b WHERE id = pid AND e + 1 > 0', ERROR_CODES.NUMERIC_OVERFLOW.code],
        ['SELECT id FROM a, b WHERE id = pid AND pid < 3 AND e + 1 > 0', null],
        ['SELECT id FROM a, b WHERE id = pid AND 1 / e > 0', null],
        ['SELECT id FROM a, b WHERE id = pid AND d < (SELECT MAX(e) FROM b)', null]
    ])) {
        const { outcome, isRewritten } = compareRules(run, sql);
        assert.equal(outcome.error, error, sql);
        assert.equal(isRewritten, true, sql);
    }
});

test('the conditions that stay in WHERE keep their grouping, so a wide condition does not become a deep one', () => {
    const run = createRunner(TABLES);
    // 90 groups of 90 conditions nest about 180 deep. A chain of the 8,100 conditions would exhaust the call stack.
    const group = `(${Array.from({ length: 90 }, (_, index) => `d >= ${-index}`).join(' AND ')})`;
    const { outcome, isRewritten } = compareRules(run, `SELECT id, pid FROM a, b WHERE k = q AND ${Array.from({ length: 90 }, () => group).join(' AND ')}`);
    assert.equal(isRewritten, true);
    assert.deepEqual({ error: outcome.error, rows: outcome.rows }, { error: null, rows: [[1, 1], [1, 4], [3, 2]] });
    // An equality inside a group is taken out, and what is left keeps its order.
    for (const where of ['(k = q AND id < 9) AND (pid < 9 AND id = pid)', 'id < 9 AND (k = q AND (id = pid AND pid < 9))', '(k = q AND id = pid)']) {
        const compared = compareRules(run, `SELECT id FROM a, b WHERE ${where}`);
        assert.equal(compared.isRewritten, true, where);
        assert.deepEqual(compared.outcome.rows, [[1]], where);
    }
});

test('a rewritten subquery serves every part of a window as well as the SELECT list, and runs once', () => {
    const run = createRunner(TABLES);
    const subquery = '(SELECT COUNT(*) FROM a, b WHERE id = pid)';
    for (const window of [`LAG(k + ${subquery}) OVER (ORDER BY id)`, `SUM(k) OVER (PARTITION BY k > ${subquery})`, `ROW_NUMBER() OVER (ORDER BY k + ${subquery}, id)`]) {
        const sql = `SELECT ${subquery} AS n, ${window} AS w FROM a ORDER BY id`;
        const { outcome, isRewritten } = compareRules(run, sql);
        assert.equal(outcome.error, null, sql);
        assert.equal(isRewritten, true, sql);
        assert.equal(outcome.plan.filter((line) => line.includes('Run once')).length, 1, outcome.plan.join('\n'));
        assert.equal(outcome.plan.filter((line) => line.includes('CROSS')).length, 0, outcome.plan.join('\n'));
    }
});

test('5,000 generated statements end the same way with the rules of the optimizer and without them', () => {
    let rewritten = 0;
    let failed = 0;
    for (const seed of [71, 72, 73, 74, 75]) {
        const run = createRunner({ m: createEdgeRows(seed, 40), s: createSideRows(seed, 14) });
        const next = createStatementGenerator(seed, { queries: true, windows: seed === 75 });
        for (let count = 0; count < 1000; count += 1) {
            const { outcome, isRewritten } = compareRules(run, next());
            rewritten += isRewritten ? 1 : 0;
            failed += outcome.error === null ? 0 : 1;
        }
    }
    assert.ok(rewritten >= 200, `The rules changed only ${rewritten} of the 5,000 statements.`);
    assert.ok(failed >= 200, `Only ${failed} of the 5,000 statements ended with an error.`);
});
