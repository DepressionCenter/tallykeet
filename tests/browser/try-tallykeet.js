// This file is part of Tallykeet
// tests/browser/try-tallykeet.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Loads a built file of the engine into the test page, runs the checks, and runs the statement that a person types.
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

'use strict';

// The files that the page may load. The address of the page can only choose one of these names.
const FILES = new Map([
    ['dist-min', '../../dist/tallykeet.iife.min.js'],
    ['dist-full', '../../dist/tallykeet.iife.js'],
    ['build-min', '../../build/tallykeet.iife.min.js'],
    ['build-full', '../../build/tallykeet.iife.js']
]);
const DEFAULT_FILE = 'dist-min';
const PARTICIPANTS = 50;
const DAYS = 200;
// The page shows at most this many rows of a result, so that a large one does not slow the browser down.
const SHOWN_ROWS = 200;

const element = (id) => document.getElementById(id);

/**
 * Creates the rows of the example table. The values follow from the row number, so every load gives the same table.
 * Grain: one row for each participant and day.
 * @returns {Array<object>}
 */
function exampleRows() {
    const rows = [];
    for (let participant = 1; participant <= PARTICIPANTS; participant += 1) {
        for (let day = 1; day <= DAYS; day += 1) {
            const step = (participant * 7919 + day * 104729) % 9000;
            rows.push({
                participant: `P${String(participant).padStart(2, '0')}`,
                day,
                steps: step % 11 === 0 ? null : 1000 + step,
                sleep_hours: 5 + (step % 40) / 10
            });
        }
    }
    return rows;
}

/**
 * Writes a list of cells as one table row.
 * @param {Array<string>} cells The first cell is the header of a body row when "kind" is "body".
 * @param {'head'|'body'} kind
 * @returns {HTMLTableRowElement}
 */
function tableRow(cells, kind) {
    const row = document.createElement('tr');
    for (const text of cells) {
        const cell = document.createElement(kind === 'head' ? 'th' : 'td');
        if (kind === 'head') {
            cell.scope = 'col';
        }
        // textContent never reads the text as markup.
        cell.textContent = text;
        row.append(cell);
    }
    return row;
}

/**
 * Describes an error for the person who tests.
 * @param {unknown} error
 * @returns {string}
 */
function describeError(error) {
    if (error instanceof window.Tallykeet.TallykeetError) {
        return `${error.message} ${error.suggestion ?? ''} (code ${error.code})`;
    }
    return `The engine ended with an error that is not its own. This is a defect. ${String(error)}`;
}

/** The checks: a name, and a function that returns true when the engine gives the expected answer. */
const CHECKS = [
    ['A statement with groups gives the expected rows', (database) => {
        const rows = database.querySync('SELECT participant, COUNT(*) AS n FROM readings GROUP BY participant').toRows();
        return rows.length === PARTICIPANTS && rows.every((row) => row.n === DAYS);
    }],
    ['The same statement gives the same rows when it runs with pauses', async (database) => {
        const sql = 'SELECT participant, SUM(steps) AS total FROM readings GROUP BY participant ORDER BY participant';
        return JSON.stringify((await database.query(sql)).toRows()) === JSON.stringify(database.querySync(sql).toRows());
    }],
    ['JSON Lines text becomes a table', async (database) => {
        await database.import('visits', '{"id": 1, "site": "north"}\n{"id": 2, "site": null}\n', { format: 'jsonl' });
        return database.querySync('SELECT COUNT(*) AS n FROM visits WHERE site IS NULL').toRows()[0].n === 1;
    }],
    ['A mistake in a statement ends with an error of the engine', (database) => {
        try {
            database.querySync('SELECT nothing FROM readings');
        } catch (error) {
            return error instanceof window.Tallykeet.TallykeetError && error.code === 'TK2002';
        }
        return false;
    }],
    ['The page refuses code built from text, so the engine works without it', () => {
        try {
            // The content security policy of this page has to stop this line.
            new Function('return 1')();
        } catch {
            return true;
        }
        return false;
    }]
];

/**
 * Runs every check and lists the results.
 * @param {object} database
 * @returns {Promise<number>} How many checks failed.
 */
async function runChecks(database) {
    let failures = 0;
    for (const [name, check] of CHECKS) {
        let outcome = 'Failed';
        try {
            outcome = await check(database) === true ? 'Passed' : 'Failed';
        } catch (error) {
            outcome = `Failed. ${describeError(error)}`;
        }
        failures += outcome === 'Passed' ? 0 : 1;
        element('checks').append(tableRow([name, outcome], 'body'));
    }
    return failures;
}

/**
 * Runs the statement in the text box and shows its rows or its error.
 * @param {object} database
 */
async function runStatement(database) {
    element('run').disabled = true;
    element('outcome').textContent = 'Running the statement.';
    element('result-region').hidden = true;
    try {
        const start = performance.now();
        const result = await database.query(element('sql').value);
        const elapsed = Math.round(performance.now() - start);
        const rows = result.toRows();
        const names = result.columns.map((column) => column.name);
        element('result-head').replaceChildren(tableRow(names, 'head'));
        element('result-body').replaceChildren(...rows.slice(0, SHOWN_ROWS).map((row) =>
            tableRow(names.map((name) => (row[name] === null ? 'NULL' : String(row[name]))), 'body')));
        element('result-region').hidden = false;
        const shown = rows.length > SHOWN_ROWS ? ` The table shows the first ${SHOWN_ROWS}.` : '';
        element('outcome').textContent = `The statement returned ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} in ${elapsed} ms.${shown}`;
    } catch (error) {
        element('outcome').textContent = describeError(error);
    } finally {
        element('run').disabled = false;
    }
}

/** Starts the page after the built file has loaded. */
async function start() {
    const database = new window.Tallykeet.Database();
    database.register('readings', exampleRows());
    element('run').addEventListener('click', () => { runStatement(database); });
    const failures = await runChecks(database);
    const summary = failures === 0 ? `All ${CHECKS.length} checks passed.` : `${failures} of ${CHECKS.length} checks failed. The table below names them.`;
    element('state').textContent = `Tallykeet ${window.Tallykeet.ENGINE_VERSION} is loaded. ${summary}`;
}

const asked = new URLSearchParams(location.search).get('file');
const chosen = FILES.has(asked) ? asked : DEFAULT_FILE;
element('file').value = chosen;
const script = document.createElement('script');
script.src = FILES.get(chosen);
script.addEventListener('load', start);
script.addEventListener('error', () => {
    element('state').textContent = 'The browser could not load this file. If you chose your own build, run "npm run build" first and then load the page again.';
});
document.head.append(script);
