// This file is part of Tallykeet
// tests/engine/function-verification.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Checks that the page on the verification of functions lists every function of the engine.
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
import { FUNCTION_KINDS } from '../../src/core/functions.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { CLOCK_FUNCTIONS, MISSING_VALUE_FUNCTIONS, UNIT_FUNCTION_SIGNATURES } from '../../src/plan/binder.js';

// The functions that the binder writes with parts of its own, and that the registry therefore does not list.
const BINDER_FUNCTIONS = ['COALESCE', 'NULLIF', ...MISSING_VALUE_FUNCTIONS.keys(), ...CLOCK_FUNCTIONS.keys(), ...UNIT_FUNCTION_SIGNATURES.keys()];

test('the page on the verification of functions has one row for each function, and each cell for a person has a known form', () => {
    const page = readFileSync(new URL('../../docs/function-verification.md', import.meta.url), 'utf8');
    const rows = page.split('\n').filter((line) => /^\| `[A-Z_]+` \|/.test(line)).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
    const listed = rows.map((cells) => cells[0].replaceAll('`', ''));
    const expected = [...new Set([...BUILT_IN_FUNCTIONS.map((entry) => entry.name), ...BINDER_FUNCTIONS])];
    assert.deepEqual([...listed].sort(), expected.sort(), 'Add a row to docs/function-verification.md for a new function, and remove the row of a function that is gone.');
    // The registry holds the table functions as well, so one without a row fails the check above. The page has to call it a table function.
    const tableFunctions = new Set(BUILT_IN_FUNCTIONS.filter((entry) => entry.kind === FUNCTION_KINDS.TABLE).map((entry) => entry.name));
    assert.ok(tableFunctions.has('GENERATE_SERIES'));
    assert.deepEqual(new Set(rows.filter((cells) => cells[1] === 'Table function').map((cells) => cells[0].replaceAll('`', ''))), tableFunctions);
    for (const cells of rows) {
        assert.equal(cells.length, 6, cells[0]);
        // A cell for a person says that help is wanted, that no check is needed, or who did the check and when.
        for (const cell of cells.slice(4)) {
            assert.match(cell, /^(Help wanted|Not needed|\[x\] \S.*, \d{4}-\d{2}-\d{2})/, `${cells[0]}: "${cell}"`);
        }
    }
});

test('the row of an aggregate says how it was checked with OVER exactly when a statement can use it that way', () => {
    const page = readFileSync(new URL('../../docs/function-verification.md', import.meta.url), 'utf8');
    const aggregates = BUILT_IN_FUNCTIONS.filter((entry) => entry.kind === FUNCTION_KINDS.AGGREGATE);
    const overWindow = new Set(aggregates.filter((entry) => 'overFrame' in entry.implementation).map((entry) => entry.name));
    assert.ok(overWindow.has('SUM'));
    for (const name of new Set(aggregates.map((entry) => entry.name))) {
        const cells = page.split('\n').find((line) => line.startsWith(`| \`${name}\` |`))?.split('|') ?? [];
        // The third cell names the reference, and the fourth one names the review.
        for (const cell of [cells[3], cells[4]]) {
            assert.equal(cell?.includes('With `OVER`: '), overWindow.has(name), `${name}: "${cell}"`);
        }
    }
});
