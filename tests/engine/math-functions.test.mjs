// This file is part of Tallykeet
// tests/engine/math-functions.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Tests the mathematical functions and the note that a result gives about an experimental function.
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


// The fixture files under tests/fixtures compare each function with a reference. The
// tests here cover what a reference cannot judge: the diagnostic for an experimental
// function, the files that every such function needs, and properties that hold for
// every input.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Database, DIAGNOSTIC_CODES, ERROR_CODES, LINEAGE_ROLES } from '../../src/index.js';
import { REVIEW_STATUSES } from '../../src/core/functions.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { decodeValue } from '../harness/lib/fixture-values.mjs';

/**
 * @param {import('../../src/database.js').QueryResult} result
 * @returns {Array<import('../../src/core/diagnostics.js').Diagnostic>} The notes about experimental functions.
 */
const experimentalNotes = (result) => result.diagnostics.filter((diagnostic) => diagnostic.code === DIAGNOSTIC_CODES.EXPERIMENTAL_FUNCTION);

test('a result that used an experimental function says so once, and names the function', async () => {
    const database = new Database();
    // Grain: one row for each id. The values are synthetic.
    database.register('t', [{ id: 1, x: 0.5, secret: 'participant-7' }, { id: 2, x: null, secret: 'participant-8' }]);

    const result = database.querySync('SELECT INV_LOGIT(x) AS p, INV_LOGIT(-x) AS q FROM t WHERE p > 0 OR INV_LOGIT(id) > 0 ORDER BY p');
    const notes = experimentalNotes(result);
    assert.equal(notes.length, 1);
    assert.deepEqual({ severity: notes[0].severity, count: notes[0].count, function: notes[0].function }, { severity: 'warning', count: 1, function: 'INV_LOGIT' });
    assert.match(notes[0].message, /uses the function INV_LOGIT, which is experimental\. No statistician has reviewed its method/);
    assert.match(notes[0].message, /Read its method sheet before you rely on the result\./);
    assert.doesNotMatch(notes[0].message, /participant|0\.5/);

    // The note comes with every way to run a statement, and with a statement that returns no row.
    assert.equal(experimentalNotes(await database.query('SELECT inv_logit(x) AS p FROM t')).length, 1);
    assert.equal(experimentalNotes(database.querySync('SELECT INV_LOGIT(x) AS p FROM t LIMIT 0')).length, 1);
    assert.equal(experimentalNotes(database.querySync('SELECT MAX(INV_LOGIT(x)) AS top FROM t GROUP BY id HAVING FALSE')).length, 1);
    // It stands next to a note of another kind, and a statement without the function has none.
    assert.deepEqual(database.querySync('SELECT INV_LOGIT(1 / (id - 1)) AS p FROM t').diagnostics.map((diagnostic) => diagnostic.code).sort(),
        [DIAGNOSTIC_CODES.DIVISION_BY_ZERO, DIAGNOSTIC_CODES.EXPERIMENTAL_FUNCTION]);
    assert.deepEqual(experimentalNotes(database.querySync('SELECT UPPER(secret) AS s, AVG(x) AS a FROM t GROUP BY secret')), []);
});

test('a Database that refuses experimental functions stops such a statement before it reads data', async () => {
    assert.equal(new Database().options.allowExperimental, true);
    const database = new Database({ allowExperimental: false });
    assert.equal(database.options.allowExperimental, false);
    // Grain: one row for each id. The values are synthetic.
    database.register('t', [{ id: 1, x: 0.5, secret: 'participant-7' }]);
    for (const sql of ['SELECT INV_LOGIT(x) AS p FROM t', 'SELECT id FROM t WHERE inv_logit(x) > 0', 'SELECT MAX(INV_LOGIT(x)) AS top FROM t', 'SELECT id FROM t ORDER BY INV_LOGIT(x) LIMIT 0']) {
        for (const run of [() => database.querySync(sql), () => database.query(sql)]) {
            await assert.rejects(async () => run(), (/** @type {any} */ error) => {
                assert.equal(error.code, ERROR_CODES.UNSUPPORTED_FEATURE.code, sql);
                assert.match(error.message, /The function INV_LOGIT is experimental, and this Database is set to refuse experimental functions/);
                assert.match(error.suggestion, /allowExperimental set to true/);
                assert.ok(error.position !== undefined);
                assert.doesNotMatch(error.message, /participant|0\.5/);
                return true;
            });
        }
    }
    // Every other function still works, and the result has no note about an experimental function.
    assert.deepEqual(experimentalNotes(database.querySync('SELECT UPPER(secret) AS s, AVG(x) AS a FROM t GROUP BY secret')), []);
    assert.throws(() => new Database({ allowExperimental: /** @type {any} */ ('no') }), /allowExperimental must be true or false/);
});

test('every experimental function has a method sheet and a fixture file, and only a signed sheet makes a function reviewed', () => {
    const withStatus = BUILT_IN_FUNCTIONS.filter((entry) => entry.status !== undefined);
    assert.ok(withStatus.some((entry) => entry.name === 'INV_LOGIT' && entry.status === REVIEW_STATUSES.EXPERIMENTAL));
    for (const entry of withStatus) {
        const fileName = entry.name.toLowerCase().replaceAll('_', '-');
        const sheetFile = new URL(`../../docs/methods/${fileName}.md`, import.meta.url);
        assert.ok(existsSync(sheetFile), `${entry.name} needs the method sheet docs/methods/${fileName}.md.`);
        assert.ok(existsSync(new URL(`../fixtures/${fileName}.json`, import.meta.url)), `${entry.name} needs the fixture file tests/fixtures/${fileName}.json.`);
        const sheet = readFileSync(sheetFile, 'utf8');
        assert.match(sheet, new RegExp(`^## Method sheet: ${entry.name}$`, 'm'));
        assert.match(sheet, new RegExp(`^Review status: ${entry.status}\\.`, 'm'), `The method sheet of ${entry.name} states another review status than the engine.`);
        if (entry.status === REVIEW_STATUSES.REVIEWED) {
            // A sign-off is a row of the review record with a date and the word "Approved".
            assert.match(sheet, /^\| \d{4}-\d{2}-\d{2} \|.*\| Approved \|$/m, `${entry.name} is marked as reviewed, and its method sheet records no approval.`);
        }
    }
});

test('INV_LOGIT returns a DOUBLE from 0 to 1 that never falls as its argument rises', () => {
    const database = new Database();
    // Grain: one row for each id. The arguments rise with the id, from -800 to 800 in steps of a quarter.
    const rows = Array.from({ length: 6401 }, (_, id) => ({ id, x: (id - 3200) / 4 }));
    database.register('grid', rows);
    const result = database.querySync('SELECT INV_LOGIT(x) AS p, INV_LOGIT(-x) AS q FROM grid ORDER BY id');
    assert.deepEqual(result.columns.map((column) => [column.name, column.type.name, column.nullable]), [['p', 'DOUBLE', true], ['q', 'DOUBLE', true]]);
    assert.deepEqual(result.columns[0].lineage.filter((edge) => edge.role === LINEAGE_ROLES.VALUE).map((edge) => edge.sourceColumn), ['x']);
    const values = /** @type {Array<{p: number, q: number}>} */ (result.toRows());
    values.forEach(({ p, q }, index) => {
        assert.ok(p >= 0 && p <= 1, `row ${index}`);
        assert.ok(index === 0 || p >= values[index - 1].p, `row ${index}`);
        // The function of x and the function of -x add up to 1.
        assert.ok(Math.abs(p + q - 1) <= 2 * Number.EPSILON, `row ${index}`);
    });
    assert.equal(values[3200].p, 0.5);
    assert.equal(values[0].p, 0);
    assert.equal(values[6400].p, 1);
});

test('INV_LOGIT keeps the accuracy of the reference for small results too', () => {
    // The tolerance for fixture files lets a result below 1e-12 pass whatever its digits. This
    // test compares the same expected values by their ratio, so a small result has to be right as well.
    const fixture = JSON.parse(readFileSync(new URL('../fixtures/inv-logit.json', import.meta.url), 'utf8'));
    const inputs = fixture.tables.inputs.rows.map((/** @type {Array<unknown>} */ row) => ({ id: row[0], x: decodeValue(row[1], 'inputs') }));
    const database = new Database();
    database.register('inputs', inputs);
    const results = database.querySync(fixture.cases[0].sql).toRows();
    let compared = 0;
    fixture.cases[0].expected.forEach((/** @type {Array<unknown>} */ row, /** @type {number} */ index) => {
        const expected = decodeValue(row[1], 'expected');
        // Below the smallest normal DOUBLE the reference returns zero, so those rows have no ratio.
        if (typeof expected === 'number' && expected >= 2.2250738585072014e-308) {
            const actual = /** @type {number} */ (results[index].p);
            assert.ok(Math.abs(actual - expected) <= 1e-13 * expected, `row ${index + 1}: ${actual} and ${expected}`);
            compared += 1;
        }
    });
    assert.equal(compared, 28);
});
