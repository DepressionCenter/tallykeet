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
// Exit codes: 0 when every result has the expected row count and checksum, and the engine
// ran every statement except the ones that expected-failures.json lists under "benchmark"
// as not built. 1 when a result differs, the engine fails, or that list is not exact.
// 2 when the command line is wrong.

import { readFileSync } from 'node:fs';
import { createTallykeetEngine } from '../engines/tallykeet-engine.mjs';
import { RECORDED_SIZES_IN_DAYS, runBenchmark } from './benchmark-runner.mjs';

/**
 * Reads the command line.
 * @param {string[]} args Arguments after the script name.
 * @returns {number} Length of the study in days.
 * @throws {Error} When an option is unknown or the number of days has no recorded expectation.
 */
function readDays(args) {
    if (args.length === 0) {
        return RECORDED_SIZES_IN_DAYS[0];
    }
    const days = Number(args[1]);
    if (args.length !== 2 || args[0] !== '--days' || !RECORDED_SIZES_IN_DAYS.includes(days)) {
        throw new Error(`Use --days ${RECORDED_SIZES_IN_DAYS.join(' or --days ')}. Expected results are recorded for those sizes only.`);
    }
    return days;
}

let days;
try {
    days = readDays(process.argv.slice(2));
} catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
}
const expectedFailures = JSON.parse(readFileSync(new URL('../expected-failures.json', import.meta.url), 'utf8'));
const outcome = await runBenchmark(days, await createTallykeetEngine(), (line) => console.log(line), expectedFailures.benchmark);
process.exitCode = outcome.succeeded ? 0 : 1;
