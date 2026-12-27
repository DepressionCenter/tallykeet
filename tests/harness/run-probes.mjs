// This file is part of Tallykeet
// tests/harness/run-probes.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Command-line program that runs the probe sets against the Tallykeet engine and reports which probes pass.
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

// Usage: node tests/harness/run-probes.mjs [--set <name>] [--out <file>]
//   --set   Run one probe set. Without it, every set runs.
//   --out   Also write the outcomes to this file as JSON.
// Exit codes: 0 when the outcome agrees with expected-failures.json, 1 when it does not,
// 2 when the command line is wrong.

import { readFileSync, writeFileSync } from 'node:fs';
import { createTallykeetEngine } from './engines/tallykeet-engine.mjs';
import { compareWithExpectedFailures, countByStatus, runProbes, STATUS } from './lib/probe-runner.mjs';
import { probeSets } from './probe-sets.mjs';

const EXPECTED_FAILURES_FILE = new URL('./expected-failures.json', import.meta.url);

/**
 * Reads the command line.
 * @param {string[]} args Arguments after the script name.
 * @returns {{setName: string, outFile: string}} The chosen probe set and output file. Both are empty when not given.
 * @throws {Error} When an option is unknown, has no value, or names a probe set that does not exist.
 */
function readArguments(args) {
    const options = { setName: '', outFile: '' };
    for (let index = 0; index < args.length; index += 1) {
        const value = args[index + 1];
        if (args[index] === '--set' && value) {
            options.setName = value;
            index += 1;
        } else if (args[index] === '--out' && value) {
            options.outFile = value;
            index += 1;
        } else {
            throw new Error(`"${args[index]}" is not an option this program knows, or it has no value. Use --set <name> or --out <file>.`);
        }
    }
    if (options.setName && !Object.prototype.hasOwnProperty.call(probeSets, options.setName)) {
        throw new Error(`There is no probe set named "${options.setName}". The sets are: ${Object.keys(probeSets).join(', ')}.`);
    }
    return options;
}

/**
 * Writes a count with the right singular or plural word.
 * @param {number} count How many.
 * @param {string} singular The word for one item.
 * @returns {string} For example "1 probe" or "3 probes".
 */
function describeCount(count, singular) {
    return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

async function main() {
    let options;
    try {
        options = readArguments(process.argv.slice(2));
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 2;
        return;
    }

    /* ### Load configuration ### */
    const expectedFailures = JSON.parse(readFileSync(EXPECTED_FAILURES_FILE, 'utf8'));
    const setNames = options.setName ? [options.setName] : Object.keys(probeSets);

    /* ### Run the probes ### */
    /** @type {Record<string, import('./lib/probe-runner.mjs').ProbeOutcome[]>} */
    const outcomesBySet = {};
    let acceptable = true;
    for (const setName of setNames) {
        const probeSet = probeSets[setName];
        const engine = await createTallykeetEngine();
        const outcomes = await runProbes(engine, probeSet.tables, probeSet.probes);
        outcomesBySet[setName] = outcomes;

        /* ### Report ### */
        const counts = countByStatus(outcomes);
        console.log(`\n${probeSet.title}: ${counts[STATUS.PASS]} of ${outcomes.length} passed, ` +
            `${counts[STATUS.WRONG]} returned wrong rows, ${counts[STATUS.ERROR]} ended with an error, ` +
            `and ${counts[STATUS.NOT_APPLICABLE]} did not apply.`);
        const reasons = new Map();
        for (const outcome of outcomes) {
            if (outcome.status === STATUS.ERROR) {
                reasons.set(outcome.detail, (reasons.get(outcome.detail) || 0) + 1);
            }
        }
        for (const [reason, count] of reasons) {
            console.log(`  ${describeCount(count, 'probe')} ended with this error: ${reason}`);
        }

        const comparison = compareWithExpectedFailures(outcomes, expectedFailures[setName] || []);
        if (comparison.newFailures.length > 0) {
            console.log(`  ${describeCount(comparison.newFailures.length, 'probe')} failed and should have passed: ${comparison.newFailures.join(', ')}. Fix the engine, and do not add these to expected-failures.json.`);
        }
        if (comparison.unexpectedPasses.length > 0) {
            console.log(`  ${describeCount(comparison.unexpectedPasses.length, 'probe')} passed and is still listed as failing: ${comparison.unexpectedPasses.join(', ')}. Remove these from expected-failures.json in the same change.`);
        }
        if (comparison.unknownIdentifiers.length > 0) {
            console.log(`  expected-failures.json lists identifiers that no probe has: ${comparison.unknownIdentifiers.join(', ')}. Remove them.`);
        }
        acceptable = acceptable && comparison.acceptable;
    }

    /* ### Save results ### */
    if (options.outFile) {
        writeFileSync(options.outFile, JSON.stringify(outcomesBySet, null, 2) + '\n');
        console.log(`\nWrote the outcomes to ${options.outFile}.`);
    }
    console.log(acceptable
        ? '\nThe outcome agrees with expected-failures.json.'
        : '\nThe outcome does not agree with expected-failures.json. See the lines above.');
    process.exitCode = acceptable ? 0 : 1;
}

await main();
