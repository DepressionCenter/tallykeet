// This file is part of Tallykeet
// tests/harness/reference/check-expected-rows.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Command-line program that runs every probe on the reference database and reports any expected row that the reference does not confirm.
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

// Usage: node tests/harness/reference/check-expected-rows.mjs
// Exit codes: 0 when the reference database confirms every expected row, 1 when it does
// not, 2 when the reference database is not installed.

import { runProbes, STATUS } from '../lib/probe-runner.mjs';
import { probeSets } from '../probe-sets.mjs';
import { createDuckDbEngine } from './duckdb-engine.mjs';

let disagreements = 0;
for (const [setName, probeSet] of Object.entries(probeSets)) {
    let engine;
    try {
        engine = await createDuckDbEngine();
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(2);
    }
    // A function that only Tallykeet has is written out in the words of the reference database.
    const probes = probeSet.probes.map((probe) => ({ ...probe, sql: probe.referenceSql ?? probe.sql }));
    const outcomes = await runProbes(engine, probeSet.tables, probes);
    const confirmed = outcomes.filter((outcome) => outcome.status === STATUS.PASS).length;
    const skipped = outcomes.filter((outcome) => outcome.status === STATUS.NOT_APPLICABLE).length;
    console.log(`${probeSet.title} (${setName}): the reference database confirmed ${confirmed} of ${outcomes.length - skipped} expected results.`);
    for (const outcome of outcomes) {
        if (outcome.status === STATUS.WRONG || outcome.status === STATUS.ERROR) {
            disagreements += 1;
            const probe = probeSet.probes.find((candidate) => candidate.id === outcome.id);
            console.log(`  ${outcome.id}: expected ${JSON.stringify(probe ? probe.expected : null)}, and the reference database gave ${outcome.detail}`);
        }
    }
}
process.exitCode = disagreements === 0 ? 0 : 1;
