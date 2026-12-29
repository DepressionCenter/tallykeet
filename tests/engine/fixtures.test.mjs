// This file is part of Tallykeet
// tests/engine/fixtures.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Runs every fixture file under tests/fixtures against the engine and compares the results with the expected values of the file.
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


// A fixture file holds tables, statements, and the results that a reference gave. This
// test finds every file by itself, so a new file needs no change here. The format is the
// one of docs/templates/fixture-file.json.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Database, TallykeetError } from '../../src/index.js';
import { valuesAgree } from '../harness/lib/compare-outcomes.mjs';
import { decodeValue } from '../harness/lib/fixture-values.mjs';

const FIXTURE_FOLDER = new URL('../fixtures/', import.meta.url);

/**
 * Checks the parts of a fixture file that say where its expected values came from.
 * @param {any} fixture The parsed file.
 * @param {string} fileName
 * @returns {void}
 */
function checkOrigin(fixture, fileName) {
    for (const key of ['feature', 'specification']) {
        assert.equal(typeof fixture[key], 'string', `${fileName} needs the text field "${key}".`);
    }
    const origin = fixture.expectedValuesFrom ?? {};
    for (const key of ['reference', 'version', 'call', 'date', 'preparedBy']) {
        assert.ok(typeof origin[key] === 'string' && origin[key].length > 0 && !origin[key].includes('<'),
            `${fileName} needs "${key}" under "expectedValuesFrom", filled in and with no placeholder left.`);
    }
    assert.match(origin.date, /^\d{4}-\d{2}-\d{2}$/, `${fileName} needs its date in the form YYYY-MM-DD.`);
    const identifiers = fixture.cases.map((/** @type {{id: string}} */ entry) => entry.id);
    assert.equal(new Set(identifiers).size, identifiers.length, `${fileName} uses a case identifier twice.`);
}

/**
 * Runs one case and compares its outcome with the file.
 * @param {Database} database A database that holds the tables of the file.
 * @param {any} entry One entry of "cases".
 * @param {string} place The file and the case, for a message.
 * @returns {void}
 */
function runCase(database, entry, place) {
    assert.equal(entry.profile, 'native', `${place} asks for a profile that the engine does not have yet.`);
    if (entry.expectedError !== undefined) {
        try {
            database.querySync(entry.sql);
        } catch (error) {
            assert.ok(error instanceof TallykeetError, `${place} ended with an error that is not a TallykeetError: ${String(error)}`);
            assert.equal(error.code, entry.expectedError, `${place} ended with another error code. ${error.message}`);
            return;
        }
        assert.fail(`${place} did not fail, and the file expects the error ${entry.expectedError}.`);
    }
    const result = database.querySync(entry.sql);
    // A statement that changes the session has no rows, and its case can say how many rows it stored.
    if (entry.storedRows !== undefined) {
        assert.equal(result.change?.rowCount, entry.storedRows, `${place} stored another number of rows.`);
    }
    assert.deepEqual(result.columns.map((column) => column.name), entry.columns, `${place} returned other columns.`);
    const rows = result.toRows().map((row) => entry.columns.map((/** @type {string} */ column) => row[column]));
    assert.equal(rows.length, entry.expected.length, `${place} returned ${rows.length} rows, and the file expects ${entry.expected.length}.`);
    entry.expected.forEach((/** @type {Array<unknown>} */ expectedRow, /** @type {number} */ rowIndex) => {
        expectedRow.forEach((expectedValue, columnIndex) => {
            const expected = decodeValue(expectedValue, place);
            const actual = rows[rowIndex][columnIndex];
            // A DOUBLE agrees within the tolerance of section 22.2 of the specification. Every other value has to be equal.
            assert.ok(valuesAgree(actual, expected, result.columns[columnIndex].type.name),
                `${place}, row ${rowIndex + 1}, column "${entry.columns[columnIndex]}": the engine returned ${String(actual)}, and the reference gave ${String(expected)}.`);
        });
    });
}

const fileNames = readdirSync(FIXTURE_FOLDER).filter((name) => name.endsWith('.json')).sort();

test('the folder of fixture files holds at least one file', () => {
    assert.ok(fileNames.length > 0);
});

for (const fileName of fileNames) {
    test(`the engine gives the results of the fixture file ${fileName}`, () => {
        const fixture = JSON.parse(readFileSync(new URL(fileName, FIXTURE_FOLDER), 'utf8'));
        checkOrigin(fixture, fileName);
        // A file about dates names the time zone in which its reference ran.
        const database = new Database({ timeZone: fixture.timeZone });
        for (const [tableName, table] of Object.entries(/** @type {Record<string, {columns: Array<string>, rows: Array<Array<unknown>>}>} */ (fixture.tables))) {
            database.register(tableName, table.rows.map((row, rowIndex) =>
                Object.fromEntries(table.columns.map((column, index) => [column, decodeValue(row[index], `${fileName}, table "${tableName}", row ${rowIndex + 1}`)]))));
        }
        for (const entry of fixture.cases) {
            runCase(database, entry, `${fileName}, case "${entry.id}"`);
        }
    });
}

test('a value of a fixture file that is no plain value and no special number is refused', () => {
    assert.ok(Number.isNaN(decodeValue({ number: 'NaN' }, 'here')));
    assert.equal(decodeValue({ number: '-Infinity' }, 'here'), -Infinity);
    assert.equal(decodeValue(null, 'here'), null);
    assert.deepEqual(decodeValue({ instant: '2026-12-31T14:30:00.000Z' }, 'here'), new Date(Date.UTC(2026, 11, 31, 14, 30)));
    for (const value of [{ number: '1e999' }, { number: 5 }, { nan: true }, [1], { number: 'NaN', other: 1 }, { instant: '2026-12-31' }, { instant: 5 }]) {
        assert.throws(() => decodeValue(value, 'here'), /here holds a value/);
    }
});
