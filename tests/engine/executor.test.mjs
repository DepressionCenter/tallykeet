// This file is part of Tallykeet
// tests/engine/executor.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Tests for the parts of the executor: vectors, the loops over vectors, the group table, the aggregates, the function registry, and the drivers.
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
import { test } from 'node:test';
import { ERROR_CODES, FUNCTION_KINDS, TallykeetError } from '../../src/index.js';
import { NOT_READY } from '../../src/core/operators.js';
import { BIGINT, BOOLEAN, DATE, DOUBLE, INTEGER, NULL_TYPE, TEXT, TIMESTAMP_WITH_TIME_ZONE } from '../../src/core/type-rules.js';
import { asAsyncOperator, createExecutionContext, runPlan, runPlanAsync } from '../../src/exec/driver.js';
import { GroupTable } from '../../src/exec/group-table.js';
import { compileExpression } from '../../src/exec/expressions.js';
import { aggregateOperator } from '../../src/exec/operators/aggregate.js';
import { scanOperator } from '../../src/exec/operators/scan.js';
import { createResultCollector } from '../../src/exec/result.js';
import { arithmetic, compare, divide, logic, not } from '../../src/exec/kernels.js';
import { concatVectors, constantVector, createValidity, gather, makeVector, setNull, sliceVector, valueAt } from '../../src/exec/vectors.js';
import { BUILT_IN_FUNCTIONS } from '../../src/functions/builtins.js';
import { createFunctionRegistry } from '../../src/functions/registry.js';

/**
 * Builds a vector from JavaScript values, where null stands for NULL.
 * @param {import('../../src/core/types.js').SqlType} type
 * @param {Array<number|string|boolean|null>} values
 * @returns {import('../../src/core/columns.js').ColumnVector}
 */
function vectorOf(type, values) {
    const length = values.length;
    const filled = values.map((value) => (value === null ? (type === TEXT ? '' : 0) : value === true ? 1 : value === false ? 0 : value));
    const storage = type === TEXT ? filled : type === INTEGER ? Int32Array.from(/** @type {number[]} */ (filled)) : type === DOUBLE || type === BIGINT ? Float64Array.from(/** @type {number[]} */ (filled)) : Uint8Array.from(/** @type {number[]} */ (filled));
    let validity = null;
    values.forEach((value, row) => {
        if (value === null) {
            validity = validity ?? createValidity(length, true);
            setNull(validity, row);
        }
    });
    return makeVector(type, /** @type {any} */ (storage), validity, length);
}

/** @param {import('../../src/core/columns.js').ColumnVector} vector @returns {Array<unknown>} The rows as JavaScript values. */
const valuesOf = (vector) => Array.from({ length: vector.length }, (_, row) => valueAt(vector, row));

/* ### Vectors ### */

test('a slice that starts inside a byte of the validity bitmap keeps the right NULLs', () => {
    const values = Array.from({ length: 20 }, (_, row) => (row % 3 === 0 ? null : row));
    const vector = vectorOf(INTEGER, values);
    assert.deepEqual(valuesOf(sliceVector(vector, 5, 17)), values.slice(5, 17));
    assert.deepEqual(valuesOf(sliceVector(vector, 8, 20)), values.slice(8, 20));
    assert.deepEqual(valuesOf(sliceVector(vectorOf(TEXT, ['a', null, 'c']), 1, 3)), [null, 'c']);
});

test('gather and concatVectors keep values and NULLs, and a constant vector repeats one value', () => {
    const vector = vectorOf(DOUBLE, [1.5, null, -2, NaN]);
    assert.deepEqual(valuesOf(gather(vector, Int32Array.of(3, 1, 0, 0), 3)), [NaN, null, 1.5]);
    assert.deepEqual(valuesOf(concatVectors(TEXT, [vectorOf(TEXT, ['a', null]), vectorOf(TEXT, []), vectorOf(TEXT, ['b'])])), ['a', null, 'b']);
    assert.equal(concatVectors(INTEGER, [vectorOf(INTEGER, [1]), vectorOf(INTEGER, [2])]).validity, null);
    assert.deepEqual(valuesOf(constantVector(BOOLEAN, true, 3)), [true, true, true]);
    assert.deepEqual(valuesOf(constantVector(TEXT, null, 2)), [null, null]);
    assert.deepEqual(valuesOf(constantVector(NULL_TYPE, null, 2)), [null, null]);
});

/* ### Loops over vectors ### */

test('AND, OR, and NOT follow the three-valued logic of SQL', () => {
    const left = vectorOf(BOOLEAN, [true, true, true, false, false, false, null, null, null]);
    const right = vectorOf(BOOLEAN, [true, false, null, true, false, null, true, false, null]);
    assert.deepEqual(valuesOf(logic('AND', left, right)), [true, false, null, false, false, false, null, false, null]);
    assert.deepEqual(valuesOf(logic('OR', left, right)), [true, true, true, true, false, null, true, null, null]);
    assert.deepEqual(valuesOf(not(vectorOf(BOOLEAN, [true, false, null]))), [false, true, null]);
    assert.deepEqual(valuesOf(logic('AND', vectorOf(BOOLEAN, [true, false]), vectorOf(BOOLEAN, [true, true]))), [true, false]);
});

test('a comparison is NULL when a side is NULL, and a value that is not a number has a place in the order', () => {
    assert.deepEqual(valuesOf(compare('<', vectorOf(INTEGER, [1, 2, null, 4]), vectorOf(DOUBLE, [1.5, 2, 3, null]))), [true, false, null, null]);
    assert.deepEqual(valuesOf(compare('=', vectorOf(DOUBLE, [NaN, NaN, 1]), vectorOf(DOUBLE, [NaN, 1, NaN]))), [true, false, false]);
    assert.deepEqual(valuesOf(compare('>', vectorOf(DOUBLE, [NaN, Infinity]), vectorOf(DOUBLE, [Infinity, NaN]))), [true, false]);
    assert.deepEqual(valuesOf(compare('<=', vectorOf(TEXT, ['B', 'a', '10']), vectorOf(TEXT, ['a', 'B', '9']))), [true, false, true]);
});

test('arithmetic raises an overflow only for a row that is not NULL, whatever the slot of a NULL row holds', () => {
    const large = vectorOf(INTEGER, [2147483647, 2147483647]);
    const withNull = makeVector(INTEGER, Int32Array.of(1, 2147483647), Uint8Array.of(0b01), 2);
    assert.deepEqual(valuesOf(arithmetic('+', large, makeVector(INTEGER, Int32Array.of(-1, 2147483647), Uint8Array.of(0b01), 2), INTEGER)), [2147483646, null]);
    assert.deepEqual(valuesOf(arithmetic('*', withNull, withNull, INTEGER)), [1, null]);
    assert.throws(() => arithmetic('+', large, vectorOf(INTEGER, [0, 1]), INTEGER), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.NUMERIC_OVERFLOW.code);
    assert.deepEqual(valuesOf(arithmetic('+', large, vectorOf(INTEGER, [0, 1]), BIGINT)), [2147483647, 2147483648]);
});

test('a division counts a zero divisor only in a row where neither side is NULL, and leaves its inputs unchanged', () => {
    const divisor = vectorOf(INTEGER, [0, 0, 2, null]);
    const dividend = vectorOf(INTEGER, [1, null, 5, 7]);
    const result = divide(dividend, divisor, DOUBLE);
    assert.deepEqual(valuesOf(result.vector), [null, null, 2.5, null]);
    assert.equal(result.zeroDivisors, 1);
    assert.deepEqual(valuesOf(divisor), [0, 0, 2, null]);
    assert.deepEqual(valuesOf(dividend), [1, null, 5, 7]);
    const noNulls = divide(vectorOf(INTEGER, [1, 2]), vectorOf(INTEGER, [0, 4]), DOUBLE);
    assert.deepEqual([valuesOf(noNulls.vector), noNulls.zeroDivisors], [[null, 0.5], 1]);
});

/* ### Group table ### */

test('the group table gives equal keys one group across batches, and NULL, NaN, and the two zeros each form one group', () => {
    const table = new GroupTable([DOUBLE, TEXT]);
    const first = table.assign([vectorOf(DOUBLE, [1.5, NaN, 0, null, 1.5]), vectorOf(TEXT, ['a', 'a', null, null, 'b'])], 5);
    assert.deepEqual([...first.subarray(0, 5)], [0, 1, 2, 3, 4]);
    const second = table.assign([vectorOf(DOUBLE, [NaN, -0, null, 1.5, 1.5]), vectorOf(TEXT, ['a', null, null, 'b', 'c'])], 5);
    assert.deepEqual([...second.subarray(0, 5)], [1, 2, 3, 4, 5]);
    assert.equal(table.count, 6);
    const [numbers, texts] = table.keyVectors();
    assert.deepEqual(valuesOf(numbers), [1.5, NaN, 0, null, 1.5, 1.5]);
    assert.deepEqual(valuesOf(texts), ['a', 'a', null, null, 'b', 'c']);

    // A new text of 1,000 characters adds two bytes for each character. A text that the table holds already adds nothing.
    const before = table.bytes;
    table.assign([vectorOf(DOUBLE, [7]), vectorOf(TEXT, ['k'.repeat(1000)])], 1);
    const withText = table.bytes;
    assert.ok(withText - before >= 2000, `the table grew by ${withText - before} bytes`);
    table.assign([vectorOf(DOUBLE, [7]), vectorOf(TEXT, ['k'.repeat(1000)])], 1);
    assert.equal(table.bytes, withText);
    assert.equal(table.count, 7);
});

test('the group table grows past its first size and keeps every group', () => {
    const table = new GroupTable([INTEGER, BIGINT, BOOLEAN]);
    const keyCount = 5000;
    const integers = vectorOf(INTEGER, Array.from({ length: keyCount }, (_, row) => row - 2500));
    const larges = vectorOf(BIGINT, Array.from({ length: keyCount }, (_, row) => 4294967296 * (row % 7)));
    const flags = vectorOf(BOOLEAN, Array.from({ length: keyCount }, (_, row) => (row % 5 === 0 ? null : row % 2 === 0)));
    const once = [...table.assign([integers, larges, flags], keyCount)];
    assert.deepEqual(once, Array.from({ length: keyCount }, (_, row) => row));
    assert.deepEqual([...table.assign([integers, larges, flags], keyCount)], once);
    assert.equal(table.count, keyCount);
    assert.deepEqual(table.keyVectors().map((vector) => valueAt(vector, 4999)), [2499, 4294967296 * 1, false]);
    // For each of the 5,000 groups and again for each of the 5,000 rows of the batch: nine bytes for each of the three keys, and eight more.
    assert.ok(table.bytes >= 2 * keyCount * (3 * 9 + 8), `the table reports ${table.bytes} bytes`);
});

/* ### Aggregates ### */

test('merging two states of an aggregate gives the same result as one pass over all rows', () => {
    const registry = createFunctionRegistry(BUILT_IN_FUNCTIONS);
    const inputs = {
        whole: vectorOf(INTEGER, [5, null, -3, 8, 8, null, 2, 100]),
        fraction: vectorOf(DOUBLE, [0.5, 2.25, null, -1, NaN, 3, null, 7]),
        // The first half of group 0 adds up to more than a BIGINT holds exactly, and the second half brings the sum back to 2.
        huge: vectorOf(BIGINT, [9007199254740991, 5, null, 2, -9007199254740991, null, -9007199254740991, 7]),
        text: vectorOf(TEXT, ['b', 'B', null, 'a', 'zz', null, '', 'b']),
        flag: vectorOf(BOOLEAN, [true, null, false, true, null, null, true, false])
    };
    // Rows 0 to 7 belong to groups 0, 1, 2, 0, 1, 2, 0, 3. The second state numbers its groups in another order.
    const groups = Int32Array.of(0, 1, 2, 0, 1, 2, 0, 3);
    const groupsOfFirstHalf = groups.slice(0, 4);
    const groupsOfSecondHalf = Int32Array.of(2, 0, 3, 1);
    const secondToFirst = Int32Array.of(2, 3, 1, 0);
    /** @type {Array<[string, keyof typeof inputs|null, import('../../src/core/types.js').SqlType|null]>} */
    const calls = [['COUNT', null, null], ['COUNT', 'text', TEXT], ['SUM', 'whole', INTEGER], ['SUM', 'fraction', DOUBLE], ['AVG', 'whole', INTEGER], ['AVG', 'fraction', DOUBLE], ['SUM', 'huge', BIGINT], ['AVG', 'huge', BIGINT],
        ['MIN', 'whole', INTEGER], ['MAX', 'whole', INTEGER], ['MIN', 'fraction', DOUBLE], ['MAX', 'fraction', DOUBLE], ['MIN', 'text', TEXT], ['MAX', 'text', TEXT], ['MIN', 'flag', BOOLEAN], ['MAX', 'flag', BOOLEAN]];
    for (const [name, input, type] of calls) {
        const entry = registry.resolve(name, type === null ? [] : [type]);
        assert.equal(entry.kind, FUNCTION_KINDS.AGGREGATE);
        const aggregate = /** @type {import('../../src/core/functions.js').GroupedAggregate<any>} */ (entry.implementation);
        const whole = input === null ? [] : [inputs[input]];
        const onePass = aggregate.init();
        aggregate.step(onePass, 4, groups, 8, whole);
        const first = aggregate.init();
        aggregate.step(first, 3, groupsOfFirstHalf, 4, whole.map((vector) => sliceVector(vector, 0, 4)));
        const second = aggregate.init();
        aggregate.step(second, 4, groupsOfSecondHalf, 4, whole.map((vector) => sliceVector(vector, 4, 8)));
        aggregate.merge(first, 4, second, secondToFirst, 4);
        assert.deepEqual(valuesOf(aggregate.final(first, 4)), valuesOf(aggregate.final(onePass, 4)), `${name}(${input ?? '*'})`);
        if (input === 'huge') {
            const exact = name === 'SUM' ? [2, 5 - 9007199254740991, null, 7] : [2 / 3, (5 - 9007199254740991) / 2, null, 7];
            assert.deepEqual(valuesOf(aggregate.final(first, 4)), exact, `${name}(huge) is exact`);
        }
        assert.deepEqual(valuesOf(aggregate.final(aggregate.init(), 2)), name === 'COUNT' ? [0, 0] : [null, null], `${name}(${input ?? '*'}) over no rows`);

        // The memory an aggregate reports has to grow with the number of groups, because the memory limit relies on it.
        const small = aggregate.bytes(aggregate.init());
        const manyGroups = aggregate.init();
        const row = whole.map((vector) => sliceVector(vector, 0, 1));
        for (let group = 0; group < 500; group += 1) {
            aggregate.step(manyGroups, group + 1, Int32Array.of(group), 1, row);
        }
        assert.ok(small > 0 && aggregate.bytes(manyGroups) >= small + 500, `${name}(${input ?? '*'}) reports ${aggregate.bytes(manyGroups)} bytes for 500 groups`);
    }
});

test('MIN and MAX of text count the text that they keep, and no longer the text that they replaced', () => {
    const registry = createFunctionRegistry(BUILT_IN_FUNCTIONS);
    const longest = /** @type {import('../../src/core/functions.js').GroupedAggregate<any>} */ (registry.resolve('MAX', [TEXT]).implementation);
    const state = longest.init();
    const empty = longest.bytes(state);
    const oneGroup = Int32Array.of(0, 0);
    // The second text is larger, so the state keeps its 10 characters and drops the 1,000 of the first.
    longest.step(state, 1, oneGroup, 2, [vectorOf(TEXT, ['a'.repeat(1000), 'b'.repeat(10)])]);
    assert.equal(longest.bytes(state) - empty, 8 + 2 * 10);
    longest.step(state, 1, oneGroup, 2, [vectorOf(TEXT, ['c'.repeat(500), null])]);
    assert.equal(longest.bytes(state) - empty, 8 + 2 * 500);

    // A merge takes over the larger text of the other state, and its count with it.
    const other = longest.init();
    longest.step(other, 1, oneGroup, 1, [vectorOf(TEXT, ['d'.repeat(300)])]);
    longest.merge(state, 1, other, Int32Array.of(0), 1);
    assert.equal(longest.bytes(state) - empty, 8 + 2 * 300);
    assert.deepEqual(valuesOf(longest.final(state, 1)), ['d'.repeat(300)]);
});

test('the registry chooses the form of a function that fits the argument types most closely', () => {
    const registry = createFunctionRegistry(BUILT_IN_FUNCTIONS);
    assert.equal(registry.kindOf('upper'), FUNCTION_KINDS.SCALAR);
    assert.equal(registry.kindOf('Sum'), FUNCTION_KINDS.AGGREGATE);
    assert.equal(registry.kindOf('Lag'), FUNCTION_KINDS.WINDOW);
    assert.equal(registry.kindOf('nothing'), undefined);
    assert.equal(registry.resolve('SUM', [INTEGER]).signature.returns, 'BIGINT');
    assert.equal(registry.resolve('sum', [DOUBLE]).signature.returns, 'DOUBLE');
    assert.equal(registry.resolve('MAX', [TEXT]).signature.returns, 'TEXT');
    assert.equal(registry.resolve('COUNT', [BOOLEAN]).signature.returns, 'BIGINT');
    assert.equal(registry.resolve('UPPER', [NULL_TYPE]).signature.returns, 'TEXT');
    // A date widens to a timestamp. An instant is no timestamp, and only a function that reads the local time takes it as one.
    assert.deepEqual(registry.resolve('YEAR', [DATE]).signature.args, ['DATE']);
    assert.deepEqual(registry.resolve('YEAR', [TIMESTAMP_WITH_TIME_ZONE]).signature.args, ['TIMESTAMP']);
    assert.deepEqual(registry.resolve('HOUR', [DATE]).signature.args, ['TIMESTAMP']);
    assert.deepEqual(registry.names().sort(), ['AVG', 'COUNT', 'DAY', 'ENDSWITH', 'ENDSWITH_BLANK', 'EOMONTH', 'GENERATE_SERIES', 'HOUR', 'INV_LOGIT', 'LAG', 'LOWER', 'MAX', 'MIN', 'MINUTE', 'MONTH', 'QUARTER', 'ROW_NUMBER', 'SECOND',
        'STARTSWITH', 'STARTSWITH_BLANK', 'SUM', 'UPPER', 'YEAR']);
});

/* ### Drivers ### */

/**
 * Creates an operator that returns a prepared list of answers and records the calls it receives.
 * @param {Array<unknown>} answers What next returns, in order. An Error is thrown.
 * @returns {{operator: import('../../src/core/operators.js').Operator, calls: Array<string>}}
 */
function scriptedOperator(answers) {
    /** @type {Array<string>} */
    const calls = [];
    let index = 0;
    return {
        calls,
        operator: {
            name: 'scripted',
            schema: [],
            open: () => { calls.push('open'); },
            next() {
                calls.push('next');
                const answer = answers[index];
                index += 1;
                if (answer instanceof Error) {
                    throw answer;
                }
                return /** @type {any} */ (answer);
            },
            close: () => { calls.push('close'); }
        }
    };
}

test('both drivers hand on every batch, call next again after NOT_READY, and close the plan also after an error', async () => {
    const batch = { length: 1, columns: [] };
    const limits = { memoryBytes: 1000, timeMs: 60000 };
    for (const run of [runPlan, (/** @type {any} */ root, /** @type {any} */ context, /** @type {any} */ onBatch) => runPlanAsync(asAsyncOperator(root), context, onBatch)]) {
        const plan = scriptedOperator([NOT_READY, batch, NOT_READY, batch, null]);
        let received = 0;
        await run(plan.operator, createExecutionContext({ clock: { now: () => 0 }, limits }).context, () => { received += 1; });
        assert.equal(received, 2);
        assert.deepEqual(plan.calls, ['open', 'next', 'next', 'next', 'next', 'next', 'close']);

        const failing = scriptedOperator([batch, new RangeError('inner failure')]);
        let failure = null;
        try {
            await run(failing.operator, createExecutionContext({ clock: { now: () => 0 }, limits }).context, () => {});
        } catch (error) {
            failure = error;
        }
        assert.ok(failure instanceof RangeError);
        assert.equal(failing.calls[failing.calls.length - 1], 'close');
    }
});

test('the aggregation operator counts its result before it builds it, and gives everything back when it closes', () => {
    const registry = createFunctionRegistry(BUILT_IN_FUNCTIONS);
    // Grain of the input: one row for each of 1,000 keys. The result therefore has 1,000 groups.
    const groupCount = 1000;
    const input = scriptedOperator([{ length: groupCount, columns: [vectorOf(INTEGER, Array.from({ length: groupCount }, (_, row) => row))] }, null]);
    const counting = /** @type {import('../../src/core/functions.js').GroupedAggregate<any>} */ (registry.resolve('COUNT', []).implementation);
    const operator = aggregateOperator(input.operator, [compileExpression({ kind: 'column', index: 0, type: INTEGER, nullable: false })], [{ aggregate: counting, args: [] }],
        [{ name: '', type: INTEGER, nullable: false }, { name: '', type: BIGINT, nullable: false }]);
    const real = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 10000000, timeMs: 60000 } }).context;
    /** @type {Array<number>} */
    const reserved = [];
    let released = 0;
    const context = { ...real, reserve: (/** @type {number} */ bytes) => { reserved.push(bytes); real.reserve(bytes); }, release: (/** @type {number} */ bytes) => { released += bytes; real.release(bytes); } };
    operator.open(context);
    assert.equal(operator.next(), NOT_READY);
    const before = reserved.length;
    const result = operator.next();
    assert.ok(result !== null && result !== NOT_READY && result.length === groupCount);
    // Four bytes for each key, eight for each count, and a validity bitmap of 125 bytes for each of the two columns.
    assert.deepEqual(reserved.slice(before), [groupCount * (4 + 8) + 2 * 125]);
    assert.equal(operator.next(), null);
    operator.close();
    assert.equal(released, reserved.reduce((total, bytes) => total + bytes, 0));
});

test('the result counts its arrays before it builds them, and checks the limits once more when they are complete', () => {
    const columns = [{ position: 1, name: 'x', type: INTEGER, nullable: true, lineage: [] }];
    /**
     * @param {boolean} slowCopy True to let the time limit pass while the arrays are built.
     * @returns {{finish: () => import('../../src/database.js').QueryResult, reserved: Array<number>}}
     */
    const collect = (slowCopy) => {
        const real = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 1000, timeMs: 50 } }).context;
        /** @type {Array<number>} */
        const reserved = [];
        let elapsed = 0;
        const context = {
            ...real,
            elapsedMs: () => elapsed,
            reserve(/** @type {number} */ bytes) {
                reserved.push(bytes);
                real.reserve(bytes);
                // The third count is the one for the arrays, so the clock moves while they are built.
                elapsed = slowCopy && reserved.length === 3 ? 51 : elapsed;
            }
        };
        const collector = createResultCollector(columns, context);
        collector.add({ length: 2, columns: [vectorOf(INTEGER, [1, 2])] });
        collector.add({ length: 2, columns: [vectorOf(INTEGER, [null, 4])] });
        return { finish: () => collector.finish([]), reserved };
    };
    const quick = collect(false);
    assert.deepEqual(quick.finish().toRows(), [{ x: 1 }, { x: 2 }, { x: null }, { x: 4 }]);
    // Two batches of two INTEGER values, the second with a validity bitmap of one byte. Then the array of four values with its bitmap.
    assert.deepEqual(quick.reserved, [8, 9, 17]);

    const slow = collect(true);
    assert.throws(() => slow.finish(), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.RESOURCE_LIMIT.code && /longer than its time limit of 50 milliseconds/.test(error.message));
});

test('both drivers give back the memory of one step before the next step starts', async () => {
    const batch = { length: 1, columns: [] };
    for (const run of [(/** @type {any} */ root, /** @type {any} */ context) => runPlan(root, context, () => {}), (/** @type {any} */ root, /** @type {any} */ context) => runPlanAsync(asAsyncOperator(root), context, () => {})]) {
        const { context } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 100, timeMs: 60000 } });
        const plan = scriptedOperator([batch, NOT_READY, batch, null]);
        const next = plan.operator.next;
        // Every step counts 60 of the 100 bytes for itself. A second step fits only when the first one was given back.
        const counting = { ...plan.operator, next: () => { context.reserveTemporary(60); return next(); } };
        await run(counting, context);
        assert.deepEqual(plan.calls, ['open', 'next', 'next', 'next', 'next', 'close']);
    }
});

test('both drivers check the limits after the plan opens and after the call that ends the rows', async () => {
    const limits = { memoryBytes: 1000, timeMs: 50 };
    /**
     * @param {(root: any, context: any) => unknown} run
     * @param {any} root
     * @param {any} context
     * @returns {Promise<unknown>} What the driver threw, or null.
     */
    const failureOf = async (run, root, context) => {
        try {
            await run(root, context);
        } catch (error) {
            return error;
        }
        return null;
    };
    for (const run of [(/** @type {any} */ root, /** @type {any} */ context) => runPlan(root, context, () => {}), (/** @type {any} */ root, /** @type {any} */ context) => runPlanAsync(asAsyncOperator(root), context, () => {})]) {
        // The plan has no rows. The step named here takes the statement past its time limit.
        for (const slowStep of /** @type {Array<'open'|'next'>} */ (['open', 'next'])) {
            let elapsed = 0;
            const plan = scriptedOperator([null]);
            const step = plan.operator[slowStep];
            const slow = { ...plan.operator, [slowStep]: (/** @type {any} */ argument) => { elapsed = 51; return step(argument); } };
            const context = { ...createExecutionContext({ clock: { now: () => 0 }, limits }).context, elapsedMs: () => elapsed };
            const failure = await failureOf(run, slow, context);
            assert.ok(failure instanceof TallykeetError && failure.code === ERROR_CODES.RESOURCE_LIMIT.code, `a slow ${slowStep}: ${String(failure)}`);
            assert.match(failure.message, /longer than its time limit of 50 milliseconds/);
            assert.deepEqual(plan.calls, slowStep === 'open' ? ['open', 'close'] : ['open', 'next', 'close']);
        }

        // A request to cancel that arrives during the last call of next is honored too.
        const controller = new AbortController();
        const plan = scriptedOperator([null]);
        const next = plan.operator.next;
        const cancelled = { ...plan.operator, next: () => { controller.abort(); return next(); } };
        const failure = await failureOf(run, cancelled, createExecutionContext({ clock: { now: () => 0 }, limits, signal: controller.signal }).context);
        assert.ok(failure instanceof TallykeetError && failure.code === ERROR_CODES.CANCELLED.code, String(failure));
        assert.equal(plan.calls[plan.calls.length - 1], 'close');
    }
});

test('the scan operator counts what a source reserves, gives it back when it closes, and refuses a count that is not a number of bytes', () => {
    const { context } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 100, timeMs: 1000 } });
    const tooMuch = (/** @type {unknown} */ error) => error instanceof TallykeetError && error.code === ERROR_CODES.RESOURCE_LIMIT.code;
    /** @param {unknown} bytes @returns {import('../../src/core/sources.js').Source} A source with no rows that counts this much memory. */
    const sourceThatCounts = (bytes) => ({
        describe: () => ({ schema: [] }),
        scan(request) {
            if (request.reserve !== undefined) {
                request.reserve(/** @type {number} */ (bytes));
            }
            return { applied: { filters: [], order: false, limit: false }, batches: [] };
        }
    });
    const scan = scanOperator(sourceThatCounts(60), []);
    scan.open(context);
    assert.equal(scan.next(), null);
    assert.throws(() => context.reserve(41), tooMuch);
    scan.close();
    context.reserve(100);
    context.release(100);

    const large = scanOperator(sourceThatCounts(101), []);
    assert.throws(() => large.open(context), tooMuch);
    large.close();
    for (const count of [NaN, -1, Infinity, '8', undefined]) {
        const faulty = scanOperator(sourceThatCounts(count), []);
        assert.throws(() => faulty.open(context), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.SOURCE_FAILED.code && /not a number of bytes/.test(error.message), String(count));
        faulty.close();
    }
    context.reserve(100);
});

test('the context of a statement adds up reports of one kind and enforces the memory limit', () => {
    const { context, diagnostics } = createExecutionContext({ clock: { now: () => 0 }, limits: { memoryBytes: 100, timeMs: 1000 } });
    context.report({ code: 'division_by_zero', severity: 'warning', count: 2, message: 'm' });
    context.report({ code: 'division_by_zero', severity: 'warning', count: 3, message: 'm' });
    context.report({ code: 'alias_reuse', severity: 'information', count: 1, message: 'n' });
    assert.deepEqual(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.count]), [['division_by_zero', 5], ['alias_reuse', 1]]);
    context.reserve(60);
    assert.throws(() => context.reserve(41), (error) => error instanceof TallykeetError && error.code === ERROR_CODES.RESOURCE_LIMIT.code);
    context.release(60);
    context.reserve(100);
    assert.ok(context.elapsedMs() >= 0);

    // Memory for one step counts toward the same limit, and it is given back all at once.
    const tooMuch = (/** @type {unknown} */ error) => error instanceof TallykeetError && error.code === ERROR_CODES.RESOURCE_LIMIT.code;
    context.release(100);
    context.reserve(10);
    context.reserveTemporary(60);
    context.reserveTemporary(30);
    assert.throws(() => context.reserveTemporary(1), tooMuch);
    assert.throws(() => context.reserve(1), tooMuch);
    context.releaseTemporary();
    context.reserve(90);
    context.releaseTemporary();
    assert.throws(() => context.reserve(1), tooMuch);
});
