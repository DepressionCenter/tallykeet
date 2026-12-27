// This file is part of Tallykeet
// tests/harness/benchmark/baseline-operators.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Answers each benchmark query with hand-written JavaScript over typed arrays. It is a speed and correctness baseline for the engine, and it is not an engine.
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

// Each function below computes the same result as the SQL statement with the same key in
// benchmark-queries.mjs. The functions show how fast plain JavaScript can be with a hash
// table for grouping and equality joins, and with a sort and a binary search for a join
// on a range of minutes.

// A participant number and a minute are packed into one number so that a pair can be
// used as a single key. Both parts stay exact because the result is far below 2^53.
const KEY_FACTOR = 4294967296;
const EMPTY_SLOT = -1;
// Minutes after an event that the range join includes. The SQL statements use the same number.
const WINDOW_MINUTES = 120;

/** Hash table from a non-negative number to a small integer, with open addressing. */
class NumberTable {
    /** @param {number} expectedEntries How many keys the table will hold. */
    constructor(expectedEntries) {
        let capacity = 16;
        while (capacity < expectedEntries * 2) {
            capacity *= 2;
        }
        this.mask = capacity - 1;
        this.keys = new Float64Array(capacity).fill(EMPTY_SLOT);
        this.values = new Int32Array(capacity);
        this.size = 0;
    }

    /**
     * Finds the slot that holds a key, or the empty slot where the key belongs.
     * @param {number} key A whole number of at least zero.
     * @returns {number} Index into keys and values.
     */
    findSlot(key) {
        // Mix the low and high 32 bits of the key, then step forward until the key or an empty slot is found.
        const hash = (Math.imul((key % KEY_FACTOR) | 0, 0x9e3779b1) ^ Math.imul((key / KEY_FACTOR) | 0, 0x85ebca6b)) >>> 0;
        let slot = hash & this.mask;
        while (this.keys[slot] !== EMPTY_SLOT && this.keys[slot] !== key) {
            slot = (slot + 1) & this.mask;
        }
        return slot;
    }
}

/**
 * Returns the glucose rows in order of participant and minute.
 * @param {{pid: Int32Array, minute_no: Int32Array}} glucose The glucose table.
 * @returns {{order: Int32Array, sortedKeys: Float64Array}} Row numbers in sorted order, and the packed key of each.
 */
function sortByParticipantAndMinute(glucose) {
    const rowCount = glucose.pid.length;
    const keys = new Float64Array(rowCount);
    const order = new Int32Array(rowCount);
    for (let row = 0; row < rowCount; row += 1) {
        keys[row] = glucose.pid[row] * KEY_FACTOR + glucose.minute_no[row];
        order[row] = row;
    }
    order.sort((left, right) => keys[left] - keys[right]);
    const sortedKeys = new Float64Array(rowCount);
    for (let position = 0; position < rowCount; position += 1) {
        sortedKeys[position] = keys[order[position]];
    }
    return { order, sortedKeys };
}

/**
 * Calls a function for every pair of an event and a glucose reading of the same
 * participant taken from the event's minute up to, and not including, 120 minutes later.
 * @param {import('./generate-data.mjs').BenchmarkTables} tables The glucose and events tables.
 * @param {(eventRow: number, glucoseRow: number) => void} onMatch Called once per matching pair.
 */
function joinEventsToReadings(tables, onMatch) {
    const { glucose, events } = tables;
    const { order, sortedKeys } = sortByParticipantAndMinute(glucose);
    const rowCount = sortedKeys.length;
    for (let eventRow = 0; eventRow < events.pid.length; eventRow += 1) {
        const firstKey = events.pid[eventRow] * KEY_FACTOR + events.minute_no[eventRow];
        const endKey = firstKey + WINDOW_MINUTES;
        let low = 0;
        let high = rowCount;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (sortedKeys[middle] < firstKey) {
                low = middle + 1;
            } else {
                high = middle;
            }
        }
        for (let position = low; position < rowCount && sortedKeys[position] < endKey; position += 1) {
            onMatch(eventRow, order[position]);
        }
    }
}

/** @type {Record<string, (tables: import('./generate-data.mjs').BenchmarkTables) => Array<Record<string, number|string>>>} */
export const baselineOperators = {
    // Grain of the result: one row per participant per day.
    dailyStatistics({ glucose }) {
        const { pid, day_no: dayNo, mgdl } = glucose;
        const groups = new NumberTable(4096);
        let capacity = 4096;
        let sums = new Float64Array(capacity);
        let counts = new Int32Array(capacity);
        let minimums = new Int32Array(capacity);
        let maximums = new Int32Array(capacity);
        const groupParticipants = [];
        const groupDays = [];
        for (let row = 0; row < pid.length; row += 1) {
            const key = pid[row] * 1048576 + dayNo[row];
            const slot = groups.findSlot(key);
            let group;
            if (groups.keys[slot] === EMPTY_SLOT) {
                if (groups.size === capacity) {
                    throw new RangeError('The daily statistics baseline holds at most 4,096 groups. Use fewer days.');
                }
                groups.keys[slot] = key;
                group = groups.size;
                groups.values[slot] = group;
                groups.size += 1;
                groupParticipants.push(pid[row]);
                groupDays.push(dayNo[row]);
                minimums[group] = mgdl[row];
                maximums[group] = mgdl[row];
            } else {
                group = groups.values[slot];
            }
            const value = mgdl[row];
            sums[group] += value;
            counts[group] += 1;
            if (value < minimums[group]) {
                minimums[group] = value;
            }
            if (value > maximums[group]) {
                maximums[group] = value;
            }
        }
        const result = [];
        for (let group = 0; group < groups.size; group += 1) {
            result.push({ pid: groupParticipants[group], day_no: groupDays[group], a: sums[group] / counts[group], lo: minimums[group], hi: maximums[group], n: counts[group] });
        }
        return result;
    },

    // Grain of the result: one row per participant. The join is one to one on participant and minute.
    equalityJoin({ glucose, hr }) {
        const heartRateRows = new NumberTable(hr.pid.length);
        for (let row = 0; row < hr.pid.length; row += 1) {
            const key = hr.pid[row] * KEY_FACTOR + hr.minute_no[row];
            const slot = heartRateRows.findSlot(key);
            heartRateRows.keys[slot] = key;
            heartRateRows.values[slot] = row;
        }
        // Participant numbers are small, so they index these arrays directly.
        const glucoseSums = new Float64Array(64);
        const heartRateSums = new Float64Array(64);
        const counts = new Int32Array(64);
        for (let row = 0; row < glucose.pid.length; row += 1) {
            const slot = heartRateRows.findSlot(glucose.pid[row] * KEY_FACTOR + glucose.minute_no[row]);
            if (heartRateRows.keys[slot] === EMPTY_SLOT) {
                continue;
            }
            const participant = glucose.pid[row];
            glucoseSums[participant] += glucose.mgdl[row];
            heartRateSums[participant] += hr.bpm[heartRateRows.values[slot]];
            counts[participant] += 1;
        }
        const result = [];
        for (let participant = 0; participant < counts.length; participant += 1) {
            if (counts[participant] > 0) {
                result.push({ pid: participant, n: counts[participant], ag: glucoseSums[participant] / counts[participant], ah: heartRateSums[participant] / counts[participant] });
            }
        }
        return result;
    },

    // Grain of the result: one row per kind of event.
    timeWindowJoinAggregated(tables) {
        const { glucose, events } = tables;
        const totals = new Map();
        joinEventsToReadings(tables, (eventRow, glucoseRow) => {
            let total = totals.get(events.kind[eventRow]);
            if (!total) {
                total = { count: 0, sum: 0 };
                totals.set(events.kind[eventRow], total);
            }
            total.count += 1;
            total.sum += glucose.mgdl[glucoseRow];
        });
        return [...totals].map(([kind, total]) => ({ kind, n: total.count, a: total.sum / total.count }));
    },

    // Grain of the result: one row per pair of an event and a reading in its window.
    timeWindowJoinAllRows(tables) {
        const { glucose, events } = tables;
        const result = [];
        joinEventsToReadings(tables, (eventRow, glucoseRow) => {
            result.push({ kind: events.kind[eventRow], dt: glucose.minute_no[glucoseRow] - events.minute_no[eventRow], mgdl: glucose.mgdl[glucoseRow] });
        });
        return result;
    },

    // Grain of the result: one row per participant, with the largest rise between two readings in a row.
    largestRise({ glucose }) {
        const { order } = sortByParticipantAndMinute(glucose);
        const largest = new Map();
        for (let position = 1; position < order.length; position += 1) {
            const row = order[position];
            const previousRow = order[position - 1];
            if (glucose.pid[row] !== glucose.pid[previousRow]) {
                continue;
            }
            const rise = glucose.mgdl[row] - glucose.mgdl[previousRow];
            const participant = glucose.pid[row];
            if (!largest.has(participant) || rise > largest.get(participant)) {
                largest.set(participant, rise);
            }
        }
        return [...largest].map(([participant, rise]) => ({ pid: participant, m: rise }));
    }
};
