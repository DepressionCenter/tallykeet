// This file is part of Tallykeet
// tests/harness/lib/probe-runner.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Runs a set of probes against one engine and compares the outcome with the list of probes that are expected to fail.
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

import { normalizeRows, rowsMatch } from './compare-rows.mjs';

/**
 * @typedef {object} Probe
 * @property {string} id Short stable identifier.
 * @property {string} category Feature group the probe belongs to.
 * @property {string} title The feature the probe exercises.
 * @property {string[]} columns Output columns, in the order the expected rows list them.
 * @property {string} sql The statement to run. Every output column has an alias and the order is fixed.
 * @property {Array<Array<string|number|boolean|null>>} expected Rows the statement must return.
 * @property {string} [referenceSql] The same question in the words of the reference database, for a statement that it cannot run as written.
 * @property {string} [profile] Dialect profile the probe needs. A probe without one runs under the native profile.
 */

/**
 * @typedef {object} ProbeTable
 * @property {Array<[string, string]>} columns Column names with their SQL types.
 * @property {Array<Record<string, unknown>>} rows Rows keyed by column name.
 */

/**
 * @typedef {object} Engine
 * @property {string} name Name shown in reports.
 * @property {string[]} profiles Dialect profiles the engine can run. Every engine lists "native".
 * @property {(tables: Record<string, ProbeTable>) => Promise<void>|void} load Makes the tables available to queries.
 * @property {(sql: string, profile: string) => Promise<Array<Record<string, unknown>>>|Array<Record<string, unknown>>} query
 *     Runs one statement and returns its rows keyed by column name.
 * @property {() => Promise<void>|void} [close] Releases what the engine holds.
 */

/**
 * @typedef {object} ProbeOutcome
 * @property {string} id The probe's identifier.
 * @property {'pass'|'wrong'|'error'|'not applicable'} status How the probe ended.
 * @property {string} detail The rows returned, the error text, or the reason the probe did not apply.
 */

export const STATUS = Object.freeze({
    PASS: 'pass',
    WRONG: 'wrong',
    ERROR: 'error',
    NOT_APPLICABLE: 'not applicable'
});

const MAX_DETAIL_LENGTH = 200;

/**
 * Checks that a probe set is usable before any statement runs.
 * @param {Probe[]} probes The probes to check.
 * @throws {Error} When the set is empty, an identifier repeats, or an expected row has the wrong width.
 */
export function validateProbes(probes) {
    if (!Array.isArray(probes) || probes.length === 0) {
        throw new Error('The probe set is empty. Give the runner at least one probe.');
    }
    const seen = new Set();
    for (const probe of probes) {
        if (seen.has(probe.id)) {
            throw new Error(`The probe identifier "${probe.id}" is used more than once.`);
        }
        seen.add(probe.id);
        for (const row of probe.expected) {
            if (row.length !== probe.columns.length) {
                throw new Error(`Probe "${probe.id}" lists ${probe.columns.length} columns, and one of its expected rows has ${row.length} values.`);
            }
        }
    }
}

/**
 * Runs every probe against one engine. A probe that throws does not stop the run.
 * @param {Engine} engine The engine under test.
 * @param {Record<string, ProbeTable>} tables Tables the probes read.
 * @param {Probe[]} probes The probes to run.
 * @returns {Promise<ProbeOutcome[]>} One outcome per probe, in the order given.
 */
export async function runProbes(engine, tables, probes) {
    validateProbes(probes);
    await engine.load(tables);
    // TODO: run each probe in a separate process, so that a statement that never returns cannot stop the run.
    const outcomes = [];
    for (const probe of probes) {
        const profile = probe.profile || 'native';
        if (!engine.profiles.includes(profile)) {
            outcomes.push({ id: probe.id, status: STATUS.NOT_APPLICABLE, detail: `The engine has no "${profile}" profile.` });
            continue;
        }
        try {
            const rows = normalizeRows(await engine.query(probe.sql, profile), probe.columns);
            const passed = rowsMatch(rows, probe.expected);
            outcomes.push({ id: probe.id, status: passed ? STATUS.PASS : STATUS.WRONG, detail: JSON.stringify(rows).slice(0, MAX_DETAIL_LENGTH) });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            outcomes.push({ id: probe.id, status: STATUS.ERROR, detail: message.split('\n')[0].slice(0, MAX_DETAIL_LENGTH) });
        }
    }
    if (typeof engine.close === 'function') {
        await engine.close();
    }
    return outcomes;
}

/**
 * Compares outcomes with the list of probes that are expected to fail.
 * The run is acceptable only when the two agree exactly, so a probe that starts
 * passing has to be taken off the list in the same change.
 * @param {ProbeOutcome[]} outcomes Outcomes from runProbes.
 * @param {string[]} expectedFailures Identifiers of probes that are expected to fail.
 * @returns {{newFailures: string[], unexpectedPasses: string[], unknownIdentifiers: string[], acceptable: boolean}}
 *     Probes that fail without being listed, listed probes that pass, and listed identifiers that no probe has.
 */
export function compareWithExpectedFailures(outcomes, expectedFailures) {
    const listed = new Set(expectedFailures);
    const known = new Set(outcomes.map((outcome) => outcome.id));
    const newFailures = [];
    const unexpectedPasses = [];
    for (const outcome of outcomes) {
        const failed = outcome.status === STATUS.WRONG || outcome.status === STATUS.ERROR;
        if (failed && !listed.has(outcome.id)) {
            newFailures.push(outcome.id);
        }
        if (outcome.status === STATUS.PASS && listed.has(outcome.id)) {
            unexpectedPasses.push(outcome.id);
        }
    }
    const unknownIdentifiers = expectedFailures.filter((id) => !known.has(id));
    return {
        newFailures,
        unexpectedPasses,
        unknownIdentifiers,
        acceptable: newFailures.length === 0 && unexpectedPasses.length === 0 && unknownIdentifiers.length === 0
    };
}

/**
 * Counts outcomes by status.
 * @param {ProbeOutcome[]} outcomes Outcomes from runProbes.
 * @returns {Record<string, number>} A count for each status, including statuses with a count of zero.
 */
export function countByStatus(outcomes) {
    /** @type {Record<string, number>} */
    const counts = {};
    for (const status of Object.values(STATUS)) {
        counts[status] = 0;
    }
    for (const outcome of outcomes) {
        counts[outcome.status] += 1;
    }
    return counts;
}
