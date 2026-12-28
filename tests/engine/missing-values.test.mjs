// This file is part of Tallykeet
// tests/engine/missing-values.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Tests the functions for empty values, blank values, and the start and end of text.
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


// The probes in tests/harness/probes/missing-value-probes.mjs compare the answers with a
// reference database. The tests here cover the rules of decision record 0009 that it cannot
// judge: the parts that are computed, the errors, the description of the result, and the limits.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Database, ERROR_CODES, LINEAGE_ROLES, TallykeetError } from '../../src/index.js';
import { isBlankCharacter, isBlankText } from '../../src/core/missing-values.js';
import { MAX_BOUND_DEPTH } from '../../src/plan/binder.js';

/**
 * Runs a statement and returns its one value.
 * @param {string} sql A statement that returns one row with one column.
 * @param {Database} [database]
 * @returns {unknown}
 */
function valueOf(sql, database = new Database()) {
    const rows = database.querySync(sql).toRows();
    assert.equal(rows.length, 1, sql);
    return Object.values(rows[0])[0];
}

/**
 * Runs a statement that fails.
 * @param {string} sql
 * @param {Database} [database]
 * @returns {TallykeetError}
 */
function errorOf(sql, database = new Database()) {
    try {
        database.querySync(sql);
    } catch (error) {
        assert.ok(error instanceof TallykeetError, `${sql}: ${String(error)}`);
        return error;
    }
    throw new assert.AssertionError({ message: `The statement did not fail: ${sql}` });
}

test('the blank characters are the ones in the table of the specification, and no others', () => {
    // The table of section 9.9, row by row.
    const blankRanges = [
        [0x0000, 0x0020], [0x007F, 0x009F], [0x00A0, 0x00A0], [0x00AD, 0x00AD], [0x1680, 0x1680], [0x2000, 0x200A], [0x202F, 0x202F], [0x205F, 0x205F], [0x3000, 0x3000],
        [0x200B, 0x200D], [0x2060, 0x2060], [0x200E, 0x200F], [0x2028, 0x2029], [0xFEFF, 0xFEFF]
    ];
    const expected = new Set(blankRanges.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, index) => first + index)));
    for (let code = 0; code <= 0xFFFF; code += 1) {
        assert.equal(isBlankCharacter(code), expected.has(code), `U+${code.toString(16)}`);
    }
    assert.equal(isBlankText(''), true);
    assert.equal(isBlankText(' '), true);
    assert.equal(isBlankText('\t'), true);
    assert.equal(isBlankText(' \t.'), false);
    // An emoji needs two code units, and neither one is a blank character.
    assert.equal(isBlankText('\u{1F600}'), false);
});

test('an untyped NULL is empty and blank, and it has no start and no end', () => {
    assert.equal(valueOf('SELECT ISEMPTY(NULL) AS v'), true);
    assert.equal(valueOf('SELECT ISBLANK(NULL) AS v'), true);
    assert.equal(valueOf('SELECT IFEMPTY(NULL, 7) AS v'), 7);
    assert.equal(valueOf('SELECT IFBLANK(NULL, NULL) AS v'), null);
    assert.equal(valueOf("SELECT COALESCE_EMPTY(NULL, '', 'x') AS v"), 'x');
    assert.equal(valueOf('SELECT STARTSWITH_BLANK(NULL) AS v'), null);
    assert.equal(valueOf("SELECT ENDSWITH('a', NULL) AS v"), null);
});

test('IFEMPTY returns an empty replacement, and COALESCE_EMPTY returns NULL when every value is empty', () => {
    assert.equal(valueOf("SELECT IFEMPTY(NULL, '') AS v"), '');
    assert.equal(valueOf("SELECT IFBLANK('', ' ') AS v"), ' ');
    assert.equal(valueOf("SELECT COALESCE_EMPTY(NULL, '') AS v"), null);
    assert.equal(valueOf("SELECT COALESCE_BLANK('', ' ', '  ') AS v"), null);
    assert.equal(valueOf("SELECT COALESCE_EMPTY('', ' ') AS v"), ' ');
    // COALESCE keeps its standard meaning: only NULL is missing.
    assert.equal(valueOf("SELECT COALESCE(NULL, '', 'x') AS v"), '');
});

test('a replacement is computed only for the rows that need it, and the tested value only once', () => {
    // The replacement would leave the range of an INTEGER.
    assert.equal(valueOf('SELECT IFEMPTY(1, 2147483647 + 1) AS v'), 1);
    assert.equal(valueOf('SELECT COALESCE_BLANK(1, 2147483647 + 1) AS v'), 1);
    assert.equal(errorOf('SELECT IFEMPTY(NULL, 2147483647 + 1) AS v').code, ERROR_CODES.NUMERIC_OVERFLOW.code);

    const database = new Database();
    // Grain: one row for each id. The replacement divides by zero in the rows 2 and 4, and only row 2 needs it.
    database.register('t', [{ id: 1, x: 1.5, d: 2 }, { id: 2, x: NaN, d: 0 }, { id: 3, x: null, d: 5 }, { id: 4, x: 0.5, d: 0 }]);
    const replaced = database.querySync('SELECT id, IFBLANK(x, 10 / d) AS v FROM t ORDER BY id');
    assert.deepEqual(replaced.toRows().map((row) => row.v), [1.5, null, 2, 0.5]);
    assert.deepEqual(replaced.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.count]), [['division_by_zero', 1]]);
    // A division in the tested value is counted once for each row with zero.
    const tested = database.querySync('SELECT IFEMPTY(10 / d, 0) AS v FROM t ORDER BY id');
    assert.deepEqual(tested.toRows().map((row) => row.v), [5, 0, 2, 0]);
    assert.deepEqual(tested.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.count]), [['division_by_zero', 2]]);
});

test('a function for blank values leaves the column itself as it is, in a table of several batches', () => {
    // Grain: one row for each id. Every third label is blank, and every third number is NaN.
    const rows = Array.from({ length: 5000 }, (_, id) => ({ id, label: id % 3 === 0 ? ' \u00a0' : `L${id}`, x: id % 3 === 1 ? NaN : id + 0.5 }));
    const database = new Database();
    database.register('t', rows);
    const result = database.querySync("SELECT IFBLANK(label, 'none') AS a, label, IFBLANK(x, -1) AS b, x FROM t ORDER BY id").toRows();
    assert.deepEqual(result, rows.map(({ id, label, x }) => ({ a: id % 3 === 0 ? 'none' : label, label, b: id % 3 === 1 ? -1 : x, x })));
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n FROM t WHERE ISBLANK(label) OR ISBLANK(x)').toRows(), [{ n: 3334 }]);
    assert.deepEqual(database.querySync('SELECT COUNT(*) AS n FROM t WHERE ISBLANK(label) AND id < 0').toRows(), [{ n: 0 }]);
});

test('two functions that count other values as missing are different expressions', () => {
    const database = new Database();
    database.register('t', [{ a: '' }, { a: ' ' }, { a: null }]);
    const counts = database.querySync("SELECT COUNT(COALESCE(a, NULL)) AS n, COUNT(COALESCE_EMPTY(a)) AS e, COUNT(COALESCE_BLANK(a)) AS b FROM t").toRows();
    assert.deepEqual(counts, [{ n: 2, e: 1, b: 0 }]);
    assert.equal(errorOf('SELECT ISEMPTY(a) AS v, COUNT(*) AS n FROM t GROUP BY ISBLANK(a)', database).code, ERROR_CODES.GROUPING_ERROR.code);
});

test('the result says which columns can be NULL and where their values come from', () => {
    const database = new Database();
    database.register('t', [{ a: 'x', b: '', n: 1, x: 0.5 }]);
    const columns = database.querySync(`SELECT ISBLANK(a) AS c1, IFEMPTY(a, 'none') AS c2, COALESCE_EMPTY(a, 'none') AS c3, COALESCE_EMPTY(a, '') AS c4,
        COALESCE_BLANK(a, ' ') AS c5, COALESCE_EMPTY(n) AS c6, COALESCE_BLANK(x) AS c7, IFBLANK(a, b) AS c8 FROM t`).columns;
    // The table has no NULL. An empty text, a blank text, and NaN can still become NULL.
    assert.deepEqual(columns.map((column) => [column.name, column.nullable]),
        [['c1', false], ['c2', false], ['c3', false], ['c4', true], ['c5', true], ['c6', false], ['c7', true], ['c8', false]]);
    assert.deepEqual(columns[7].lineage.map((edge) => [edge.sourceColumn, edge.role]), [['a', LINEAGE_ROLES.VALUE], ['b', LINEAGE_ROLES.VALUE]]);
});

test('a wrong number or a wrong type of arguments is an error that names the function and no value', () => {
    const cases = [
        ['SELECT ISEMPTY() AS v', /ISEMPTY needs one value/],
        ["SELECT ISBLANK('secret', 1) AS v", /ISBLANK needs one value/],
        ["SELECT IFEMPTY('secret') AS v", /IFEMPTY needs two values: the one to test and its replacement/],
        ["SELECT IFBLANK('secret', 1, 2) AS v", /IFBLANK needs two values/],
        ['SELECT COALESCE_EMPTY() AS v', /COALESCE_EMPTY needs at least one value/],
        ["SELECT COALESCE_BLANK('secret', 1) AS v", /values of COALESCE_BLANK need one common type, and they have the types TEXT and INTEGER/],
        ["SELECT IFEMPTY(1, 'secret') AS v", /values of IFEMPTY need one common type/],
        ["SELECT STARTSWITH(5, 'secret') AS v", /function STARTSWITH does not take \(INTEGER, TEXT\)\. It takes \(TEXT, TEXT\)/],
        ["SELECT ENDS_WITH('secret') AS v", /function ENDSWITH does not take \(TEXT\)/],
        ['SELECT STARTSWITH_BLANK(TRUE) AS v', /function STARTSWITH_BLANK does not take \(BOOLEAN\)/]
    ];
    for (const [sql, pattern] of cases) {
        const error = errorOf(String(sql));
        assert.equal(error.code, ERROR_CODES.TYPE_MISMATCH.code, String(sql));
        assert.match(error.message, /** @type {RegExp} */ (pattern));
        assert.doesNotMatch(error.message, /secret/);
    }
    assert.equal(errorOf('SELECT ISEMPTY(*) AS v').code, ERROR_CODES.PARSE_ERROR.code);
    // The names match without regard to letter case, as every name does.
    assert.equal(valueOf("SELECT isBlank(' ') AS v"), true);
    assert.equal(valueOf("SELECT Starts_With('abc', 'ab') AS v"), true);
});

test('functions inside functions stop at the nesting limit and not at the end of the call stack', () => {
    const database = new Database();
    database.register('t', [{ a: 'x' }]);
    /** @param {number} links @param {(alias: string) => string} step @returns {string} A SELECT list in which each alias uses the one before it. */
    const chain = (links, step) => `SELECT a AS a0${Array.from({ length: links }, (_, index) => `, ${step(`a${index}`)} AS a${index + 1}`).join('')} FROM t`;
    // Each function becomes two parts, so half as many fit below the limit.
    const fits = database.querySync(chain(100, (alias) => `COALESCE_BLANK(${alias})`)).toRows()[0];
    assert.equal(fits.a100, 'x');
    const error = errorOf(chain(MAX_BOUND_DEPTH / 2 + 1, (alias) => `COALESCE_BLANK(${alias})`), database);
    assert.equal(error.code, ERROR_CODES.RESOURCE_LIMIT.code);
});

test('the memory limit counts the work of these functions', () => {
    const rows = Array.from({ length: 2000 }, (_, id) => ({ id, label: id % 2 === 0 ? ' ' : `L${id}` }));
    // The limit is enough for a statement that reads the column, and too small for the vectors of IFBLANK as well.
    const database = new Database({ limits: { memoryBytes: 60000 } });
    database.register('t', rows);
    assert.equal(valueOf("SELECT COUNT(*) AS n FROM t WHERE label <> 'x'", database), 2000);
    assert.equal(errorOf("SELECT COUNT(*) AS n FROM t WHERE IFBLANK(label, 'none') <> 'x'", database).code, ERROR_CODES.RESOURCE_LIMIT.code);
});
