// This file is part of Tallykeet
// tests/harness/benchmark/run-benchmark.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Command-line program that times the five benchmark statements on the hand-written baseline and, once it exists, on the Tallykeet engine.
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

// Usage: node tests/harness/benchmark/run-benchmark.mjs [--days <number>]
//   --days  Length of the synthetic study. 2 runs in about a second. 180 is the full
//           size, with 2,592,000 readings per table, and needs about 1 GB of memory.
// Exit codes: 0 when every result that was produced has the expected checksum, 1 when
// one does not, 2 when the command line is wrong.

import { createTallykeetEngine, EngineUnavailableError } from '../engines/tallykeet-engine.mjs';
import { baselineOperators } from './baseline-operators.mjs';
import { benchmarkQueries, checksumOfResult } from './benchmark-queries.mjs';
import { FULL_SCALE_DAYS, generateTables, toRowObjects } from './generate-data.mjs';

const DEFAULT_DAYS = 2;
const TIMED_RUNS = 3;

/**
 * Reads the command line.
 * @param {string[]} args Arguments after the script name.
 * @returns {number} Length of the study in days.
 * @throws {Error} When an option is unknown or the number of days has no recorded expectation.
 */
function readDays(args) {
    if (args.length === 0) {
        return DEFAULT_DAYS;
    }
    const days = Number(args[1]);
    if (args.length !== 2 || args[0] !== '--days' || ![DEFAULT_DAYS, FULL_SCALE_DAYS].includes(days)) {
        throw new Error(`Use --days ${DEFAULT_DAYS} or --days ${FULL_SCALE_DAYS}. Expected results are recorded for those two sizes only.`);
    }
    return days;
}

/**
 * Times a function and keeps the fastest of several runs.
 * @param {() => Promise<Array<Record<string, unknown>>>|Array<Record<string, unknown>>} run Produces the result rows.
 * @returns {Promise<{rows: Array<Record<string, unknown>>, bestMilliseconds: number}>} The last result and the fastest time.
 */
async function timeFastestRun(run) {
    let bestMilliseconds = Infinity;
    let rows = [];
    for (let attempt = 0; attempt < TIMED_RUNS; attempt += 1) {
        const start = performance.now();
        rows = await run();
        bestMilliseconds = Math.min(bestMilliseconds, performance.now() - start);
    }
    return { rows, bestMilliseconds };
}

async function main() {
    let days;
    try {
        days = readDays(process.argv.slice(2));
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 2;
        return;
    }

    /* ### Generate the data ### */
    const tables = generateTables({ glucose: true, hr: true, events: true }, days);
    console.log(`Synthetic study of ${days} days: ${tables.glucose.pid.length.toLocaleString('en-US')} readings per table and ${tables.events.pid.length.toLocaleString('en-US')} events.`);

    /* ### Load the engine ### */
    const engine = await createTallykeetEngine();
    let engineReason = '';
    try {
        await engine.load({
            glucose: { columns: [], rows: toRowObjects(tables.glucose) },
            hr: { columns: [], rows: toRowObjects(tables.hr) },
            events: { columns: [], rows: toRowObjects(tables.events) }
        });
    } catch (error) {
        engineReason = error instanceof Error ? error.message : String(error);
    }

    /* ### Run and compare ### */
    let allCorrect = true;
    for (const [name, query] of Object.entries(benchmarkQueries)) {
        const expected = query.expected[days];
        console.log(`\n${query.title}`);

        const baseline = await timeFastestRun(() => baselineOperators[name](tables));
        const baselineCorrect = baseline.rows.length === expected.rows && checksumOfResult(query, baseline.rows) === expected.checksum;
        console.log(`  Hand-written baseline: ${Math.round(baseline.bestMilliseconds)} ms, ${baselineCorrect ? 'result as expected' : 'RESULT DIFFERS FROM THE EXPECTATION'}.`);
        allCorrect = allCorrect && baselineCorrect;

        try {
            if (engineReason) {
                throw new EngineUnavailableError(engineReason);
            }
            const measured = await timeFastestRun(() => engine.query(query.sql, 'native'));
            const correct = measured.rows.length === expected.rows && checksumOfResult(query, measured.rows) === expected.checksum;
            console.log(`  Tallykeet: ${Math.round(measured.bestMilliseconds)} ms, ${correct ? 'result as expected' : 'RESULT DIFFERS FROM THE EXPECTATION'}.`);
            allCorrect = allCorrect && correct;
        } catch (error) {
            console.log(`  Tallykeet: not measured. ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    process.exitCode = allCorrect ? 0 : 1;
}

await main();
