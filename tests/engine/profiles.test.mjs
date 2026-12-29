// This file is part of Tallykeet
// tests/engine/profiles.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Tests that the binder reads the rules of a dialect profile, and that a view keeps the profile with which it was created.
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
import { createCatalog } from '../../src/catalog/memory-catalog.js';
import { DEFAULT_SCHEMA, RELATION_KINDS } from '../../src/core/catalog.js';
import { NATIVE_PROFILE, placesNullsFirst, PROFILES } from '../../src/core/profiles.js';
import { createTimeZone } from '../../src/core/time-zones.js';
import { createExecutionContext, runPlan } from '../../src/exec/driver.js';
import { createResultCollector } from '../../src/exec/result.js';
import { createChangeCollector } from '../../src/exec/stored-rows.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { createFunctionRegistry } from '../../src/functions/registry.js';
import { Database, ERROR_CATEGORIES, TallykeetError } from '../../src/index.js';
import { createObjectRowsSource } from '../../src/sources/object-rows.js';
import { prepareStatement } from '../../src/statement.js';

// A profile that exists only here. It puts NULL first in an ascending sort and last in a descending one.
const LOW_NULLS = Object.freeze({ name: 'low nulls', nullsFirst: Object.freeze({ ascending: true, descending: false }) });
const WITH_LOW_NULLS = new Map([...PROFILES, [LOW_NULLS.name, LOW_NULLS]]);

/**
 * Creates a session whose statements can run under the profile of this file, which a Database refuses.
 * @returns {(sql: string, profile?: import('../../src/core/profiles.js').Profile, profiles?: ReadonlyMap<string, import('../../src/core/profiles.js').Profile>) => Array<Array<unknown>>}
 *     Runs a statement and returns the values of its rows.
 */
function createSession() {
    const catalog = createCatalog();
    const source = createObjectRowsSource('t', [{ id: 1, n: 5 }, { id: 2, n: null }, { id: 3, n: 4 }]);
    catalog.put({ schema: DEFAULT_SCHEMA, name: 't', kind: RELATION_KINDS.TABLE, columns: source.describe().schema, revision: 1, hidden: false, source });
    return (sql, profile = NATIVE_PROFILE, profiles = WITH_LOW_NULLS) => {
        const { root, columns, change } = prepareStatement(sql, undefined, { catalog, functions: createFunctionRegistry(BUILT_IN_FUNCTIONS), timeZone: createTimeZone('UTC'), weekStart: 0, now: () => 0, profile, profiles });
        const { context } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 1e8, timeMs: 1000 } });
        const collector = change === null ? createResultCollector(columns, context, undefined) : createChangeCollector(change, context, () => {}, async () => '');
        runPlan(root, context, collector.add);
        return collector.finish([]).toRows().map((row) => Object.values(row));
    };
}

test('a sort that does not place NULL follows the profile, and one that does keeps what it says', () => {
    for (const [descending, low] of /** @type {Array<[boolean, boolean]>} */ ([[false, true], [true, false]])) {
        assert.equal(placesNullsFirst({ descending, nullsFirst: null }, NATIVE_PROFILE), false);
        assert.equal(placesNullsFirst({ descending, nullsFirst: null }, LOW_NULLS), low);
        for (const nullsFirst of [true, false]) {
            assert.equal(placesNullsFirst({ descending, nullsFirst }, NATIVE_PROFILE), nullsFirst);
            assert.equal(placesNullsFirst({ descending, nullsFirst }, LOW_NULLS), nullsFirst);
        }
    }
    const run = createSession();
    // Each statement under the profile of this file gives what the native profile gives when the statement places NULL itself.
    for (const [sql, spelledOut] of [
        ['SELECT id FROM t ORDER BY n', 'SELECT id FROM t ORDER BY n NULLS FIRST'],
        ['SELECT id FROM t ORDER BY n DESC', 'SELECT id FROM t ORDER BY n DESC NULLS LAST'],
        ['SELECT id FROM t ORDER BY n + 1, id', 'SELECT id FROM t ORDER BY n + 1 NULLS FIRST, id'],
        ['SELECT n FROM t UNION SELECT 9 ORDER BY n', 'SELECT n FROM t UNION SELECT 9 ORDER BY n NULLS FIRST'],
        ['SELECT id, ROW_NUMBER() OVER (ORDER BY n) AS place FROM t ORDER BY id', 'SELECT id, ROW_NUMBER() OVER (ORDER BY n NULLS FIRST) AS place FROM t ORDER BY id'],
        ['SELECT id FROM t WHERE id IN (SELECT id FROM (SELECT id FROM t ORDER BY n LIMIT 1) AS q)', 'SELECT id FROM t WHERE id IN (SELECT id FROM (SELECT id FROM t ORDER BY n NULLS FIRST LIMIT 1) AS q)']
    ]) {
        assert.deepEqual(run(sql, LOW_NULLS), run(spelledOut), sql);
    }
    assert.deepEqual(run('SELECT id FROM t ORDER BY n'), [[3], [1], [2]]);
    assert.deepEqual(run('SELECT id FROM t ORDER BY n', LOW_NULLS), [[2], [3], [1]]);
});

test('a view runs under the profile with which it was created, whatever the statement around it uses', () => {
    const run = createSession();
    run('CREATE VIEW low AS SELECT id FROM t ORDER BY n LIMIT 1', LOW_NULLS);
    run('CREATE VIEW native AS SELECT id FROM t ORDER BY n LIMIT 1');
    for (const profile of [NATIVE_PROFILE, LOW_NULLS]) {
        assert.deepEqual(run('SELECT low.id AS a, native.id AS b FROM low CROSS JOIN native', profile), [[2, 3]]);
    }
    // The profiles of a session are fixed, so a view with an unknown one is a defect of the engine.
    assert.throws(() => run('SELECT id FROM low', NATIVE_PROFILE, PROFILES), (error) => error instanceof TallykeetError && error.category === ERROR_CATEGORIES.INTERNAL);
});

test('a Database runs the native profile and refuses every other name', () => {
    assert.deepEqual([...PROFILES.keys()], ['native']);
    const database = new Database({ profile: 'native' });
    assert.deepEqual(database.querySync('SELECT 1 AS a', undefined, { profile: 'native' }).toRows(), [{ a: 1 }]);
    for (const profile of ['low nulls', 'toString', '__proto__', 'Native', '']) {
        assert.throws(() => database.querySync('SELECT 1 AS a', undefined, { profile }), (error) => error instanceof TallykeetError && error.code === 'TK7001', profile);
    }
});
