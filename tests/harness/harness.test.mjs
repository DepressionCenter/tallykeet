// This file is part of Tallykeet
// tests/harness/harness.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Tests for the test harness itself: row comparison, the probe runner, the fixture files, and the benchmark baseline.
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

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { baselineOperators } from './benchmark/baseline-operators.mjs';
import { benchmarkQueries, checksumOfResult } from './benchmark/benchmark-queries.mjs';
import { generateTables, toRowObjects } from './benchmark/generate-data.mjs';
import { RECORDED_SIZES_IN_DAYS, runBenchmark } from './benchmark/benchmark-runner.mjs';
import { createTallykeetEngine, EngineUnavailableError } from './engines/tallykeet-engine.mjs';
import { findColumnName, normalizeRows, normalizeValue, rowsMatch } from './lib/compare-rows.mjs';
import { compareWithExpectedFailures, countByStatus, runProbes, STATUS, validateProbes } from './lib/probe-runner.mjs';
import { probeSets } from './probe-sets.mjs';

const readJson = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));

/**
 * Creates an engine that answers each statement from a prepared list, for testing the runner.
 * @param {Record<string, Array<Record<string, unknown>>|Error>} answers Rows or an error by statement text.
 * @returns {import('./lib/probe-runner.mjs').Engine} An engine for runProbes.
 */
function createScriptedEngine(answers) {
    return {
        name: 'scripted',
        profiles: ['native'],
        load() {},
        query(sql) {
            const answer = answers[sql];
            if (answer instanceof Error) {
                throw answer;
            }
            return answer;
        }
    };
}

const sampleProbes = [
    { id: 'p1', category: 'sample', title: 'right rows', columns: ['a'], sql: 'ONE', expected: [[1]] },
    { id: 'p2', category: 'sample', title: 'wrong rows', columns: ['a'], sql: 'TWO', expected: [[2]] },
    { id: 'p3', category: 'sample', title: 'error', columns: ['a'], sql: 'THREE', expected: [[3]] },
    { id: 'p4', category: 'sample', title: 'other profile', columns: ['a'], sql: 'FOUR', expected: [[4]], profile: 'sqlserver' }
];
const sampleAnswers = { ONE: [{ a: 1 }], TWO: [{ a: 5 }], THREE: new Error('no such table\nsecond line') };

/* ### Row comparison ### */

test('normalizeValue turns missing values, bigints, and long decimals into comparable values', () => {
    assert.equal(normalizeValue(undefined), null);
    assert.equal(normalizeValue(null), null);
    assert.equal(normalizeValue(12n), 12);
    assert.equal(normalizeValue(0.1 + 0.2), 0.3);
    assert.equal(normalizeValue(NaN), 'NaN');
    assert.equal(normalizeValue(Infinity), 'Infinity');
    assert.equal(normalizeValue(-Infinity), '-Infinity');
    assert.equal(normalizeValue({ toDouble: () => Infinity }), 'Infinity');
    assert.equal(normalizeValue(''), '');
    assert.equal(normalizeValue({ toDouble: () => 2.50004 }), 2.5);
});

test('findColumnName finds a column whatever its letter case, and treats a name such as __proto__ as data', () => {
    assert.equal(findColumnName({ Total: 4 }, 'total'), 'Total');
    assert.equal(findColumnName({ a: 1 }, 'b'), undefined);
    assert.equal(findColumnName({ a: 1 }, '__proto__'), undefined);
    assert.equal(findColumnName({ a: 1 }, 'constructor'), undefined);
    assert.equal(findColumnName(/** @type {any} */ (null), 'a'), undefined);
});

test('normalizeRows rejects a result that is not an array, and accepts an empty result', () => {
    assert.throws(() => normalizeRows(/** @type {any} */ ({ rows: [] }), ['a']), TypeError);
    assert.deepEqual(normalizeRows([], ['a']), []);
});

test('normalizeRows rejects a row that lacks a requested column, and keeps a NULL that the row does hold', () => {
    assert.throws(() => normalizeRows([{}], ['v']), /no column named "v"/);
    assert.throws(() => normalizeRows([{ a: 1 }], ['a', 'b']), /no column named "b"/);
    assert.throws(() => normalizeRows(/** @type {any} */ ([null]), ['a']), /not an object/);
    assert.deepEqual(normalizeRows([{ V: null }], ['v']), [[null]]);
    assert.deepEqual(normalizeRows([{ v: undefined }], ['v']), [[null]]);
});

test('rowsMatch tells NULL from an empty text and respects row order', () => {
    assert.equal(rowsMatch([[null]], [['']]), false);
    assert.equal(rowsMatch([[1], [2]], [[2], [1]]), false);
    assert.equal(rowsMatch([[1, 'x']], [[1, 'x']]), true);
});

/* ### Probe runner ### */

test('a number that is not finite never matches NULL', async () => {
    for (const notFinite of [Infinity, -Infinity, NaN]) {
        assert.equal(rowsMatch(normalizeRows([{ v: notFinite }], ['v']), [[null]]), false, String(notFinite));
        assert.equal(rowsMatch([[notFinite]], [[null]]), false, String(notFinite));
        assert.equal(rowsMatch([[null]], [[notFinite]]), false, String(notFinite));
    }
    assert.equal(rowsMatch(normalizeRows([{ v: Infinity }], ['v']), [[Infinity]]), true);
    assert.equal(rowsMatch([[Infinity]], [[-Infinity]]), false);

    const probe = { id: 't-null', category: 'test', title: 'A probe that expects NULL.', columns: ['v'], sql: 'SELECT NULL AS v', expected: [[null]] };
    const engine = { name: 'test engine', profiles: ['native'], load() {}, query: () => [{ v: Infinity }] };
    const [outcome] = await runProbes(engine, {}, [probe]);
    assert.equal(outcome.status, STATUS.WRONG);
});

test('runProbes reports a pass, wrong rows, an error, and a probe that does not apply', async () => {
    const outcomes = await runProbes(createScriptedEngine(sampleAnswers), {}, sampleProbes);
    assert.deepEqual(outcomes.map((outcome) => outcome.status), [STATUS.PASS, STATUS.WRONG, STATUS.ERROR, STATUS.NOT_APPLICABLE]);
    assert.equal(outcomes[2].detail, 'no such table');
    assert.deepEqual(countByStatus(outcomes), { pass: 1, wrong: 1, error: 1, 'not applicable': 1 });
});

test('a result without the requested column does not pass a probe that expects NULL', async () => {
    const probe = { id: 'n', category: 'sample', title: 'NULL', columns: ['v'], sql: 'NULL_VALUE', expected: [[null]] };
    const missingColumn = await runProbes(createScriptedEngine({ NULL_VALUE: [{}] }), {}, [probe]);
    assert.equal(missingColumn[0].status, STATUS.ERROR);
    assert.match(missingColumn[0].detail, /no column named "v"/);
    const realNull = await runProbes(createScriptedEngine({ NULL_VALUE: [{ v: null }] }), {}, [probe]);
    assert.equal(realNull[0].status, STATUS.PASS);
});

test('validateProbes rejects an empty set, a repeated identifier, and an expected row of the wrong width', () => {
    assert.throws(() => validateProbes([]), /empty/);
    assert.throws(() => validateProbes([sampleProbes[0], sampleProbes[0]]), /more than once/);
    assert.throws(() => validateProbes([{ ...sampleProbes[0], expected: [[1, 2]] }]), /1 columns/);
});

test('compareWithExpectedFailures accepts only an exact match with the list', async () => {
    const outcomes = await runProbes(createScriptedEngine(sampleAnswers), {}, sampleProbes);
    assert.equal(compareWithExpectedFailures(outcomes, ['p2', 'p3']).acceptable, true);
    assert.deepEqual(compareWithExpectedFailures(outcomes, ['p3']).newFailures, ['p2']);
    assert.deepEqual(compareWithExpectedFailures(outcomes, ['p1', 'p2', 'p3']).unexpectedPasses, ['p1']);
    assert.deepEqual(compareWithExpectedFailures(outcomes, ['p2', 'p3', 'gone']).unknownIdentifiers, ['gone']);
});

/* ### Probe sets and fixture files ### */

test('every probe set is valid, and expected-failures.json lists only probes that exist', () => {
    const expectedFailures = readJson('./expected-failures.json');
    for (const [name, probeSet] of Object.entries(probeSets)) {
        validateProbes(probeSet.probes);
        const identifiers = new Set(probeSet.probes.map((probe) => probe.id));
        for (const id of expectedFailures[name]) {
            assert.ok(identifiers.has(id), `expected-failures.json lists "${id}" under "${name}", and no probe has that identifier.`);
        }
        for (const probe of probeSet.probes) {
            for (const column of probe.columns) {
                assert.match(probe.sql, new RegExp(`\\bAS ${column}\\b`, 'i'), `Probe "${probe.id}" has no alias for its column "${column}".`);
            }
        }
    }
    assert.equal(probeSets.correctness.probes.length, 59);
    assert.equal(probeSets.analytical.probes.length, 16);
    for (const name of expectedFailures.benchmark) {
        assert.ok(Object.prototype.hasOwnProperty.call(benchmarkQueries, name), `expected-failures.json lists "${name}" under "benchmark", and no benchmark statement has that name.`);
    }
});

test('the outcome of the Tallykeet engine agrees with expected-failures.json', async () => {
    const expectedFailures = readJson('./expected-failures.json');
    for (const [name, probeSet] of Object.entries(probeSets)) {
        const outcomes = await runProbes(await createTallykeetEngine(), probeSet.tables, probeSet.probes);
        const comparison = compareWithExpectedFailures(outcomes, expectedFailures[name]);
        assert.deepEqual({ newFailures: comparison.newFailures, unexpectedPasses: comparison.unexpectedPasses }, { newFailures: [], unexpectedPasses: [] });
    }
});

test('the acceptance examples have unique identifiers, an input, and a required outcome', () => {
    const { examples } = readJson('./fixtures/acceptance-examples.json');
    assert.ok(examples.length > 0);
    assert.equal(new Set(examples.map((example) => example.id)).size, examples.length);
    for (const example of examples) {
        assert.ok(example.input && example.requiredOutcome, `Acceptance example "${example.id}" lacks an input or a required outcome.`);
    }
});

test('each period in period-boundaries.json starts before it ends', () => {
    const { periods } = readJson('./fixtures/period-boundaries.json');
    assert.equal(periods.length, 22);
    for (const period of periods) {
        assert.match(period.start, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(period.start < period.endExclusive, `The period "${period.spec}" does not start before it ends.`);
    }
});

/* ### Benchmark ### */

test('the benchmark data is the same on every run, and rejects a study shorter than one day', () => {
    const first = generateTables({ glucose: true, events: true }, 1);
    const second = generateTables({ glucose: true, events: true }, 1);
    assert.deepEqual(first.glucose.mgdl, second.glucose.mgdl);
    assert.deepEqual(first.events.kind, second.events.kind);
    assert.equal(first.glucose.pid.length, 14400);
    assert.equal(first.hr, undefined);
    assert.throws(() => generateTables({ glucose: true }, 0), RangeError);
    assert.throws(() => generateTables({ glucose: true }, 1.5), RangeError);
    assert.deepEqual(toRowObjects({ a: [1, 2], b: ['x', 'y'] }), [{ a: 1, b: 'x' }, { a: 2, b: 'y' }]);
});

test('the hand-written baseline gives the expected result for every benchmark statement', () => {
    const days = 2;
    const tables = generateTables({ glucose: true, hr: true, events: true }, days);
    for (const [name, query] of Object.entries(benchmarkQueries)) {
        const rows = baselineOperators[name](tables);
        assert.equal(rows.length, query.expected[days].rows, name);
        assert.equal(checksumOfResult(query, rows), query.expected[days].checksum, name);
    }
});

test('the checksum ignores row order and notices a changed value', () => {
    const query = benchmarkQueries.largestRise;
    const rows = [{ pid: 1, m: 3 }, { pid: 2, m: 4 }];
    assert.equal(checksumOfResult(query, rows), checksumOfResult(query, [rows[1], rows[0]]));
    assert.notEqual(checksumOfResult(query, rows), checksumOfResult(query, [{ pid: 1, m: 3 }, { pid: 2, m: 5 }]));
});

/**
 * Creates an engine for the benchmark whose statements run a given function.
 * @param {(sql: string) => Array<Record<string, unknown>>} answer Returns rows for a statement, or throws.
 * @param {() => void} [load] Runs when the benchmark loads its tables.
 * @returns {import('./lib/probe-runner.mjs').Engine} An engine for runBenchmark.
 */
function createBenchmarkEngine(answer, load = () => {}) {
    return { name: 'test engine', profiles: ['native'], load, query: answer };
}

test('the benchmark succeeds when the engine cannot run the statements that are listed as not built', async () => {
    const outcome = await runBenchmark(RECORDED_SIZES_IN_DAYS[0], createBenchmarkEngine(() => {
        throw new EngineUnavailableError('The engine is not built yet.');
    }), () => {}, Object.keys(benchmarkQueries));
    assert.deepEqual(outcome, { succeeded: true, engineMeasured: false, failures: [] });
});

test('the benchmark fails when the engine cannot run a statement that is not listed as not built', async () => {
    const [firstName, ...otherNames] = Object.keys(benchmarkQueries);
    const outcome = await runBenchmark(RECORDED_SIZES_IN_DAYS[0], createBenchmarkEngine(() => {
        throw new EngineUnavailableError('The engine is not built yet.');
    }), () => {}, otherNames);
    assert.equal(outcome.succeeded, false);
    assert.equal(outcome.failures.length, 1);
    assert.match(outcome.failures[0], new RegExp(`cannot run "${firstName}", and the statement is not listed as not built`));
});

test('the benchmark fails when a statement that is listed as not built runs, or when the list names no statement', async () => {
    const days = RECORDED_SIZES_IN_DAYS[0];
    const tables = generateTables({ glucose: true, hr: true, events: true }, days);
    const nameBySql = new Map(Object.entries(benchmarkQueries).map(([name, query]) => [query.sql, name]));
    const engine = createBenchmarkEngine((sql) => baselineOperators[nameBySql.get(sql)](tables));
    const listedAndRuns = await runBenchmark(days, engine, () => {}, ['dailyStatistics']);
    assert.equal(listedAndRuns.succeeded, false);
    assert.match(listedAndRuns.failures[0], /ran "dailyStatistics", which is still listed as not built/);

    const unknownName = await runBenchmark(days, engine, () => {}, ['noSuchStatement']);
    assert.equal(unknownName.succeeded, false);
    assert.match(unknownName.failures[0], /names "noSuchStatement", and no benchmark statement has that name/);
});

test('the benchmark fails when the engine throws on a statement', async () => {
    const outcome = await runBenchmark(RECORDED_SIZES_IN_DAYS[0], createBenchmarkEngine(() => {
        throw new Error('out of memory');
    }), () => {});
    assert.equal(outcome.succeeded, false);
    assert.equal(outcome.failures.length, Object.keys(benchmarkQueries).length);
    assert.match(outcome.failures[0], /out of memory/);
});

test('the benchmark fails when the engine cannot load the data', async () => {
    const outcome = await runBenchmark(RECORDED_SIZES_IN_DAYS[0], createBenchmarkEngine(() => [], () => {
        throw new Error('table is too large');
    }), () => {});
    assert.equal(outcome.succeeded, false);
    assert.equal(outcome.failures.length, 1);
    assert.match(outcome.failures[0], /could not load the data: table is too large/);
});

test('the benchmark fails when the engine returns the wrong rows, and succeeds when it returns the right ones', async () => {
    const days = RECORDED_SIZES_IN_DAYS[0];
    const wrong = await runBenchmark(days, createBenchmarkEngine(() => []), () => {});
    assert.equal(wrong.succeeded, false);

    const tables = generateTables({ glucose: true, hr: true, events: true }, days);
    const nameBySql = new Map(Object.entries(benchmarkQueries).map(([name, query]) => [query.sql, name]));
    const right = await runBenchmark(days, createBenchmarkEngine((sql) => baselineOperators[nameBySql.get(sql)](tables)), () => {});
    assert.deepEqual(right, { succeeded: true, engineMeasured: true, failures: [] });
});

test('the benchmark fails when only the first run of each statement returns the wrong rows', async () => {
    const days = RECORDED_SIZES_IN_DAYS[0];
    const tables = generateTables({ glucose: true, hr: true, events: true }, days);
    const nameBySql = new Map(Object.entries(benchmarkQueries).map(([name, query]) => [query.sql, name]));
    const seen = new Set();
    const engine = createBenchmarkEngine((sql) => {
        if (!seen.has(sql)) {
            seen.add(sql);
            return [];
        }
        return baselineOperators[nameBySql.get(sql)](tables);
    });
    const outcome = await runBenchmark(days, engine, () => {});
    assert.equal(outcome.succeeded, false);
    assert.equal(outcome.failures.length, Object.keys(benchmarkQueries).length);
    assert.match(outcome.failures[0], /in 1 of 3 runs/);
});

test('the benchmark rejects a study length that has no recorded expectation', async () => {
    await assert.rejects(runBenchmark(5, createBenchmarkEngine(() => []), () => {}), RangeError);
});
