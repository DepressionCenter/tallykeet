// This file is part of Tallykeet
// tests/harness/benchmark/benchmark-queries.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Defines the five statements of the speed benchmark, their expected results, and the checksum that compares a result with the expectation.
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

import { createHash } from 'node:crypto';
import { EVENT_KINDS } from './generate-data.mjs';

/**
 * @typedef {object} BenchmarkQuery
 * @property {string} title The operation the statement measures.
 * @property {{glucose?: boolean, hr?: boolean, events?: boolean}} tables The tables the statement reads.
 * @property {string} sql The statement. No ORDER BY, because the checksum does not depend on row order.
 * @property {string[]} columns Output columns.
 * @property {boolean} [summarizeByKind] True for a result too large to sort. Its checksum
 *     covers the row count and the column sums for each kind of event.
 * @property {Record<number, {rows: number, checksum: string}>} expected Row count and checksum
 *     by length of the study in days. DuckDB 2.0.1 produced the same values on 2026-12-27.
 */

/** @type {Record<string, BenchmarkQuery>} */
export const benchmarkQueries = {
    // Grain of the result: one row per participant per day.
    dailyStatistics: {
        title: 'Group readings into daily statistics',
        tables: { glucose: true },
        sql: 'SELECT pid AS pid, day_no AS day_no, AVG(mgdl) AS a, MIN(mgdl) AS lo, MAX(mgdl) AS hi, COUNT(*) AS n FROM glucose GROUP BY pid, day_no',
        columns: ['pid', 'day_no', 'a', 'lo', 'hi', 'n'],
        expected: { 2: { rows: 20, checksum: '5732d7cf24' }, 180: { rows: 1800, checksum: '88d750e607' } }
    },
    // Grain of the result: one row per participant. The join is one to one on participant and minute.
    equalityJoin: {
        title: 'Join two tables of readings on two columns, then aggregate',
        tables: { glucose: true, hr: true },
        sql: 'SELECT g.pid AS pid, COUNT(*) AS n, AVG(g.mgdl) AS ag, AVG(h.bpm) AS ah FROM glucose g JOIN hr h ON h.pid = g.pid AND h.minute_no = g.minute_no GROUP BY g.pid',
        columns: ['pid', 'n', 'ag', 'ah'],
        expected: { 2: { rows: 10, checksum: 'e82b46d008' }, 180: { rows: 10, checksum: '154c2ef070' } }
    },
    // Grain of the result: one row per kind of event. The join matches each event to the readings of the next 120 minutes.
    timeWindowJoinAggregated: {
        title: 'Join events to the readings of the next 120 minutes, then aggregate',
        tables: { glucose: true, events: true },
        sql: 'SELECT e.kind AS kind, COUNT(*) AS n, AVG(g.mgdl) AS a FROM events e JOIN glucose g ON g.pid = e.pid AND g.minute_no >= e.minute_no AND g.minute_no < e.minute_no + 120 GROUP BY e.kind',
        columns: ['kind', 'n', 'a'],
        expected: { 2: { rows: 4, checksum: 'eaec827bd4' }, 180: { rows: 4, checksum: '5866565f3a' } }
    },
    // Grain of the result: one row per pair of an event and a reading in its window.
    timeWindowJoinAllRows: {
        title: 'Join events to the readings of the next 120 minutes, and return every pair',
        tables: { glucose: true, events: true },
        sql: 'SELECT e.kind AS kind, g.minute_no - e.minute_no AS dt, g.mgdl AS mgdl FROM events e JOIN glucose g ON g.pid = e.pid AND g.minute_no >= e.minute_no AND g.minute_no < e.minute_no + 120',
        columns: ['kind', 'dt', 'mgdl'],
        summarizeByKind: true,
        expected: { 2: { rows: 14068, checksum: '4b350e3271' }, 180: { rows: 1295725, checksum: '900997dd47' } }
    },
    // Grain of the result: one row per participant, with the largest rise between two readings in a row.
    largestRise: {
        title: 'Compare each reading with the one before it',
        tables: { glucose: true },
        sql: 'SELECT t.pid AS pid, MAX(t.d) AS m FROM (SELECT pid AS pid, mgdl - LAG(mgdl) OVER (PARTITION BY pid ORDER BY minute_no) AS d FROM glucose) t GROUP BY t.pid',
        columns: ['pid', 'm'],
        expected: { 2: { rows: 10, checksum: '509ab80eeb' }, 180: { rows: 10, checksum: '509ab80eeb' } }
    }
};

/**
 * Turns a result value into a number where it holds one.
 * @param {unknown} value A value from a result row.
 * @returns {number|string|null} A number for numeric values, null for missing ones, and text otherwise.
 */
function toComparable(value) {
    if (value === null || value === undefined) {
        return null;
    }
    if (typeof value === 'bigint') {
        return Number(value);
    }
    if (typeof value === 'number') {
        return value;
    }
    return String(value);
}

/**
 * Computes a short checksum of a query result that does not depend on row order.
 * @param {BenchmarkQuery} query The query the rows belong to.
 * @param {Array<Record<string, unknown>>} rows The result rows keyed by column name.
 * @returns {string} Ten hexadecimal characters. Two results with the same checksum hold the
 *     same values after rounding numbers to three decimal places.
 */
export function checksumOfResult(query, rows) {
    let content;
    if (query.summarizeByKind) {
        const totals = Object.fromEntries(EVENT_KINDS.map((kind) => [kind, [0, 0, 0]]));
        for (const row of rows) {
            const total = totals[String(row.kind)];
            total[0] += 1;
            total[1] += Number(toComparable(row.dt));
            total[2] += Number(toComparable(row.mgdl));
        }
        content = totals;
    } else {
        const comparableRows = rows.map((row) => query.columns.map((column) => {
            const value = toComparable(row[column]);
            return typeof value === 'number' ? Math.round(value * 1000) / 1000 : value;
        }));
        comparableRows.sort((left, right) => (JSON.stringify(left) < JSON.stringify(right) ? -1 : 1));
        content = comparableRows;
    }
    return createHash('sha1').update(JSON.stringify(content)).digest('hex').slice(0, 10);
}
