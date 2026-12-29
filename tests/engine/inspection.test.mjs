// This file is part of Tallykeet
// tests/engine/inspection.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Tests of SHOW, DESCRIBE, and EXPLAIN, and of the methods describe and explain.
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
import { Database, ERROR_CODES, LINEAGE_ROLES, REVIEW_STATUSES, TallykeetError } from '../../src/index.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { BINDER_FUNCTIONS, CLOCK_FUNCTIONS, MISSING_VALUE_FUNCTIONS, UNIT_FUNCTION_SIGNATURES } from '../../src/plan/binder.js';

/** @returns {Database} A database with one table of two columns. Every value is made up. */
function createDatabase() {
    const database = new Database();
    database.register('Visits', [{ site: 'north', steps: 4000 }, { site: 'south', steps: null }]);
    return database;
}

test('SHOW TABLES lists the tables in the order of their names', async () => {
    const database = createDatabase();
    assert.deepEqual(new Database().querySync('SHOW TABLES').toRows(), []);
    assert.deepEqual(new Database().querySync('SHOW TABLES').columns.map((column) => `${column.name} ${column.type.name}`),
        ['name TEXT', 'kind TEXT', 'column_count INTEGER', 'estimated_rows BIGINT', 'revision INTEGER']);
    database.register('days', []);
    database.register('Zones', [{ a: 1 }]);
    database.touch('days');
    await database.import('ages', '{"age": 30}\n{"age": 40}\n{"age": 50}', { format: 'jsonl' });
    const expected = [
        { name: 'ages', kind: 'table', column_count: 1, estimated_rows: 3, revision: 1 },
        { name: 'days', kind: 'table', column_count: 0, estimated_rows: 0, revision: 2 },
        { name: 'Visits', kind: 'table', column_count: 2, estimated_rows: 2, revision: 1 },
        { name: 'Zones', kind: 'table', column_count: 1, estimated_rows: 1, revision: 1 }
    ];
    assert.deepEqual(database.querySync('SHOW TABLES').toRows(), expected);
    assert.deepEqual((await database.query('show tables;')).toRows(), expected);
});

test('SHOW TABLES returns every table when there are more of them than one batch holds', () => {
    const database = new Database();
    for (let index = 0; index < 2100; index += 1) {
        database.register(`t${String(index).padStart(4, '0')}`, []);
    }
    const names = database.querySync('SHOW TABLES').toRows().map((row) => row.name);
    assert.equal(names.length, 2100);
    assert.equal(names[2099], 't2099');
});

test('SHOW FUNCTIONS lists every form of every function that a statement can call', () => {
    const rows = createDatabase().querySync('SHOW FUNCTIONS').toRows();
    assert.equal(rows.length, BUILT_IN_FUNCTIONS.length + BINDER_FUNCTIONS.length);
    assert.deepEqual(BINDER_FUNCTIONS.map((entry) => entry.name).sort(), ['COALESCE', 'NULLIF', ...MISSING_VALUE_FUNCTIONS.keys(), ...CLOCK_FUNCTIONS.keys(), ...UNIT_FUNCTION_SIGNATURES.keys()].sort());
    // Names are ordered without regard to letter case, so an underscore comes before a letter.
    const names = rows.map((row) => String(row.name).toLowerCase());
    assert.deepEqual(names, [...names].sort());
    assert.deepEqual(rows.find((row) => row.name === 'INV_LOGIT'),
        { name: 'INV_LOGIT', kind: 'scalar', arguments: 'DOUBLE', returns: 'DOUBLE', aliases: null, review_status: REVIEW_STATUSES.EXPERIMENTAL });
    assert.equal(rows.find((row) => row.name === 'STARTSWITH')?.aliases, 'STARTS_WITH');
    assert.equal(rows.find((row) => row.name === 'DATE_TRUNC')?.aliases, 'DATETRUNC');
    assert.equal(rows.find((row) => row.name === 'ISBLANK')?.returns, 'BOOLEAN');
    assert.deepEqual(rows.find((row) => row.name === 'TODAY'), { name: 'TODAY', kind: 'scalar', arguments: '', returns: 'DATE', aliases: null, review_status: null });
});

test('DESCRIBE lists the columns of a table or of the result of a SELECT', () => {
    const database = createDatabase();
    const expected = [
        { position: 1, name: 'site', type: 'TEXT', nullable: false },
        { position: 2, name: 'steps', type: 'INTEGER', nullable: true }
    ];
    assert.deepEqual(database.querySync('DESCRIBE visits').toRows(), expected);
    assert.deepEqual(database.querySync('DESC main."Visits"').toRows(), expected);
    assert.deepEqual(database.querySync('DESCRIBE SELECT AVG(steps) AS mean, ? AS note FROM visits', ['x']).toRows(), [
        { position: 1, name: 'mean', type: 'DOUBLE', nullable: true },
        { position: 2, name: 'note', type: 'TEXT', nullable: false }
    ]);
    assert.throws(() => database.querySync('DESCRIBE visit'), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.UNKNOWN_RELATION.code && /Did you mean "Visits"/.test(String(error.suggestion)));
});

test('EXPLAIN gives the steps of the plan without any value of the statement', () => {
    const database = createDatabase();
    const sql = "SELECT site, SUM(steps + $1) AS total FROM visits WHERE site <> 'participant-7' AND site <> $2 GROUP BY site HAVING COUNT(*) > 12345 ORDER BY total LIMIT 6789 OFFSET 1";
    const params = [54321, 'participant-8'];
    const lines = [
        'Limit: LIMIT and OFFSET',
        '  Sort: 1 key',
        '    Project: 2 columns',
        '      Filter: HAVING',
        '        Aggregate: 1 key, SUM, COUNT',
        '          Filter: WHERE',
        '            Scan: "Visits", columns "site", "steps"'
    ];
    assert.deepEqual(database.querySync(`EXPLAIN ${sql}`, params).toRows().map((row) => row.plan), lines);
    const plan = database.explain(sql, { params });
    assert.equal(plan.text, lines.join('\n'));
    assert.equal(plan.tree.step, 'Limit');
    assert.equal(plan.tree.inputs[0].inputs[0].inputs[0].step, 'Filter');
    assert.equal(database.explain('SELECT 1 AS one').text, 'Project: 1 column\n  One row: no table');
    assert.equal(database.explain('SELECT COUNT(*) AS n FROM visits').text, 'Project: 1 column\n  Aggregate: 0 keys, COUNT\n    Scan: "Visits", no columns');
    // A sort key that is not a result column needs a step that drops it again.
    assert.equal(database.explain('SELECT site FROM visits ORDER BY steps * 2').text.split('\n')[0], 'Project: 1 column');
});

test('describe and explain read no data, and they fail as the statement itself would', () => {
    let reads = 0;
    const database = new Database();
    database.register('t', [{ get a() { reads += 1; return 1; } }]);
    reads = 0;
    const description = database.describe('SELECT a * :factor AS b FROM t WHERE a > 0', { params: { factor: 1.5 } });
    assert.deepEqual(description.columns.map((column) => [column.position, column.name, column.type.name, column.nullable]), [[1, 'b', 'DOUBLE', false]]);
    assert.deepEqual(description.columns[0].lineage.map((edge) => [edge.sourceRelation, edge.sourceColumn, edge.role]), [['t', 'a', LINEAGE_ROLES.VALUE], ['t', 'a', LINEAGE_ROLES.FILTER]]);
    assert.deepEqual([description.relations, description.baseSources], [['t'], ['t']]);
    database.explain('SELECT a FROM t');
    database.querySync('SHOW TABLES');
    database.querySync('DESCRIBE t');
    database.querySync('EXPLAIN SELECT a FROM t');
    assert.equal(reads, 0);
    assert.deepEqual(database.describe('SELECT 1 AS one').relations, []);
    assert.deepEqual(database.describe('SHOW TABLES').columns.map((column) => column.name), ['name', 'kind', 'column_count', 'estimated_rows', 'revision']);

    for (const method of /** @type {const} */ (['describe', 'explain'])) {
        const fails = (/** @type {any} */ sql, /** @type {any} */ options, /** @type {{code: string}} */ definition) => assert.throws(() => database[method](sql, options), (error) => {
            assert.ok(error instanceof TallykeetError, String(error));
            assert.equal(error.code, definition.code, error.message);
            return true;
        });
        fails('SELECT b FROM t', undefined, ERROR_CODES.UNKNOWN_COLUMN);
        fails('SELECT ? AS a', undefined, ERROR_CODES.INVALID_ARGUMENT);
        fails(5, undefined, ERROR_CODES.INVALID_ARGUMENT);
        fails('SELECT 1 AS a', { profile: 'oracle' }, ERROR_CODES.NOT_IMPLEMENTED);
    }
    database.close();
    assert.throws(() => database.describe('SELECT 1 AS a'), /Database is closed/);
});
