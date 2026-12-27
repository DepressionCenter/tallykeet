// This file is part of Tallykeet
// tests/harness/benchmark/benchmark-runner.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Times the five benchmark statements on the hand-written baseline and on an engine, and checks every result against the recorded expectation.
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

import { EngineUnavailableError } from '../engines/tallykeet-engine.mjs';
import { baselineOperators } from './baseline-operators.mjs';
import { benchmarkQueries, checksumOfResult } from './benchmark-queries.mjs';
import { FULL_SCALE_DAYS, generateTables, toRowObjects } from './generate-data.mjs';

// Lengths of the synthetic study, in days, that have a recorded row count and checksum.
export const RECORDED_SIZES_IN_DAYS = [2, FULL_SCALE_DAYS];
const TIMED_RUNS = 3;

/**
 * Runs a function several times, checks the result of every run, and keeps the fastest time.
 * A fast run that returned the wrong rows must not count, so the time of a run is kept
 * only when its result is as expected. Checking a result is not part of the timed work.
 * @param {() => Promise<Array<Record<string, unknown>>>|Array<Record<string, unknown>>} run Produces the result rows.
 * @param {(rows: Array<Record<string, unknown>>) => boolean} isExpected Says whether a result is the expected one.
 * @returns {Promise<{bestMilliseconds: number, unexpectedRuns: number}>} The fastest time among the runs
 *     with the expected result, which is Infinity when there was none, and the number of runs
 *     whose result was not the expected one.
 */
async function timeFastestRun(run, isExpected) {
    let bestMilliseconds = Infinity;
    let unexpectedRuns = 0;
    for (let attempt = 0; attempt < TIMED_RUNS; attempt += 1) {
        const start = performance.now();
        const rows = await run();
        const elapsedMilliseconds = performance.now() - start;
        if (isExpected(rows)) {
            bestMilliseconds = Math.min(bestMilliseconds, elapsedMilliseconds);
        } else {
            unexpectedRuns += 1;
        }
    }
    return { bestMilliseconds, unexpectedRuns };
}

/**
 * Says whether a result has the recorded row count and checksum.
 * @param {import('./benchmark-queries.mjs').BenchmarkQuery} query The statement the rows belong to.
 * @param {Array<Record<string, unknown>>} rows The result rows.
 * @param {{rows: number, checksum: string}} expected The recorded expectation.
 * @returns {boolean} True when both the row count and the checksum agree.
 */
function resultIsExpected(query, rows, expected) {
    return Array.isArray(rows) && rows.length === expected.rows && checksumOfResult(query, rows) === expected.checksum;
}

/**
 * Runs the benchmark. Each statement runs several times. The run fails when the result of
 * any of those runs differs from the expectation, or when the engine throws while it loads
 * data or runs a statement. An engine that reports itself as
 * not built yet, by throwing EngineUnavailableError, is the one case that does not fail the run.
 * @param {number} days Length of the synthetic study. Must be one of RECORDED_SIZES_IN_DAYS.
 * @param {import('../lib/probe-runner.mjs').Engine} engine The engine to measure.
 * @param {(line: string) => void} log Receives each line of the report.
 * @returns {Promise<{succeeded: boolean, engineMeasured: boolean, failures: string[]}>} Whether the run
 *     succeeded, whether the engine ran every statement, and one sentence for each failure.
 * @throws {RangeError} When no expectation is recorded for the number of days.
 */
export async function runBenchmark(days, engine, log) {
    if (!RECORDED_SIZES_IN_DAYS.includes(days)) {
        throw new RangeError(`No expected results are recorded for a study of ${days} days.`);
    }
    /** @type {string[]} */
    const failures = [];

    /* ### Generate the data ### */
    const tables = generateTables({ glucose: true, hr: true, events: true }, days);
    log(`Synthetic study of ${days} days: ${tables.glucose.pid.length.toLocaleString('en-US')} readings per table and ${tables.events.pid.length.toLocaleString('en-US')} events.`);

    /* ### Load the engine ### */
    let engineUsable = true;
    try {
        await engine.load({
            glucose: { columns: [], rows: toRowObjects(tables.glucose) },
            hr: { columns: [], rows: toRowObjects(tables.hr) },
            events: { columns: [], rows: toRowObjects(tables.events) }
        });
    } catch (error) {
        engineUsable = false;
        const message = error instanceof Error ? error.message : String(error);
        failures.push(`The engine "${engine.name}" could not load the data: ${message}`);
        log(`${engine.name}: could not load the data. ${message}`);
    }

    /* ### Run and compare ### */
    let engineMeasured = engineUsable;
    for (const [name, query] of Object.entries(benchmarkQueries)) {
        const expected = query.expected[days];
        log(`\n${query.title}`);

        /** @param {Array<Record<string, unknown>>} rows */
        const isExpected = (rows) => resultIsExpected(query, rows, expected);

        const baseline = await timeFastestRun(() => baselineOperators[name](tables), isExpected);
        if (baseline.unexpectedRuns === 0) {
            log(`  Hand-written baseline: ${Math.round(baseline.bestMilliseconds)} ms, result as expected.`);
        } else {
            failures.push(`The hand-written baseline gave an unexpected result for "${name}" in ${baseline.unexpectedRuns} of ${TIMED_RUNS} runs.`);
            log(`  Hand-written baseline: RESULT DIFFERS FROM THE EXPECTATION in ${baseline.unexpectedRuns} of ${TIMED_RUNS} runs.`);
        }

        if (!engineUsable) {
            continue;
        }
        try {
            const measured = await timeFastestRun(() => engine.query(query.sql, 'native'), isExpected);
            if (measured.unexpectedRuns === 0) {
                log(`  ${engine.name}: ${Math.round(measured.bestMilliseconds)} ms, result as expected.`);
            } else {
                failures.push(`The engine "${engine.name}" gave an unexpected result for "${name}" in ${measured.unexpectedRuns} of ${TIMED_RUNS} runs.`);
                log(`  ${engine.name}: RESULT DIFFERS FROM THE EXPECTATION in ${measured.unexpectedRuns} of ${TIMED_RUNS} runs.`);
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            engineMeasured = false;
            if (error instanceof EngineUnavailableError) {
                log(`  ${engine.name}: not measured. ${message}`);
            } else {
                failures.push(`The engine "${engine.name}" failed on "${name}": ${message}`);
                log(`  ${engine.name}: FAILED. ${message}`);
            }
        }
    }
    return { succeeded: failures.length === 0, engineMeasured, failures };
}
