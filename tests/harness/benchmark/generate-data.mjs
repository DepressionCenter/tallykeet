// This file is part of Tallykeet
// tests/harness/benchmark/generate-data.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Generates the synthetic study data for the speed benchmark: glucose readings, heart rate readings, and events for ten participants.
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

// All values are synthetic and come from a fixed pseudo-random sequence, so every run
// and every engine sees the same data. No real participant data is involved.

export const PARTICIPANT_COUNT = 10;
export const MINUTES_PER_DAY = 1440;
export const EVENTS_PER_DAY = 6;
export const EVENT_KINDS = ['meal', 'snack', 'insulin', 'exercise'];
export const FULL_SCALE_DAYS = 180;

// Limits that keep the random walks inside plausible ranges.
const GLUCOSE_START_MG_DL = 110;
const GLUCOSE_MIN_MG_DL = 55;
const GLUCOSE_MAX_MG_DL = 320;
const GLUCOSE_STEP_MG_DL = 6;
const HEART_RATE_START_BPM = 70;
const HEART_RATE_MIN_BPM = 45;
const HEART_RATE_MAX_BPM = 180;
const HEART_RATE_STEP_BPM = 4;

/**
 * Creates a repeatable pseudo-random number generator.
 * @param {number} seed Starting value. The same seed always gives the same sequence.
 * @returns {() => number} A function that returns the next number, from 0 up to but not including 1.
 */
function createRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

/**
 * @typedef {object} BenchmarkTables
 * @property {{pid: Int32Array, minute_no: Int32Array, day_no: Int32Array, mgdl: Int32Array}} [glucose]
 *     Grain: one row per participant per minute. mgdl is glucose in mg/dL.
 * @property {{pid: Int32Array, minute_no: Int32Array, bpm: Int32Array}} [hr]
 *     Grain: one row per participant per minute. bpm is heart rate in beats per minute.
 * @property {{pid: Int32Array, minute_no: Int32Array, kind: string[]}} [events]
 *     Grain: one row per event. Several events of one participant can share a minute.
 */

/**
 * Generates the benchmark tables as columns. minute_no counts minutes from the start
 * of the study for each participant, and day_no counts days the same way. Neither is a clock time.
 * @param {{glucose?: boolean, hr?: boolean, events?: boolean}} needed The tables to generate.
 * @param {number} days Length of the study in days. 180 days gives 2,592,000 readings per table.
 * @returns {BenchmarkTables} The requested tables.
 * @throws {RangeError} When days is not a whole number of at least 1.
 */
export function generateTables(needed, days) {
    if (!Number.isInteger(days) || days < 1) {
        throw new RangeError('The number of days must be a whole number of at least 1.');
    }
    const minutesPerParticipant = days * MINUTES_PER_DAY;
    const readingCount = PARTICIPANT_COUNT * minutesPerParticipant;
    const eventCount = PARTICIPANT_COUNT * days * EVENTS_PER_DAY;
    /** @type {BenchmarkTables} */
    const tables = {};

    if (needed.glucose) {
        const random = createRandom(1);
        const pid = new Int32Array(readingCount);
        const minuteNo = new Int32Array(readingCount);
        const dayNo = new Int32Array(readingCount);
        const mgdl = new Int32Array(readingCount);
        let row = 0;
        for (let participant = 1; participant <= PARTICIPANT_COUNT; participant += 1) {
            let glucose = GLUCOSE_START_MG_DL;
            for (let minute = 0; minute < minutesPerParticipant; minute += 1, row += 1) {
                glucose += Math.round((random() - 0.5) * GLUCOSE_STEP_MG_DL);
                glucose = Math.min(GLUCOSE_MAX_MG_DL, Math.max(GLUCOSE_MIN_MG_DL, glucose));
                pid[row] = participant;
                minuteNo[row] = minute;
                dayNo[row] = Math.floor(minute / MINUTES_PER_DAY);
                mgdl[row] = glucose;
            }
        }
        tables.glucose = { pid, minute_no: minuteNo, day_no: dayNo, mgdl };
    }

    if (needed.hr) {
        const random = createRandom(2);
        const pid = new Int32Array(readingCount);
        const minuteNo = new Int32Array(readingCount);
        const bpm = new Int32Array(readingCount);
        let row = 0;
        for (let participant = 1; participant <= PARTICIPANT_COUNT; participant += 1) {
            let heartRate = HEART_RATE_START_BPM;
            for (let minute = 0; minute < minutesPerParticipant; minute += 1, row += 1) {
                heartRate += Math.round((random() - 0.5) * HEART_RATE_STEP_BPM);
                heartRate = Math.min(HEART_RATE_MAX_BPM, Math.max(HEART_RATE_MIN_BPM, heartRate));
                pid[row] = participant;
                minuteNo[row] = minute;
                bpm[row] = heartRate;
            }
        }
        tables.hr = { pid, minute_no: minuteNo, bpm };
    }

    if (needed.events) {
        const random = createRandom(3);
        const pid = new Int32Array(eventCount);
        const minuteNo = new Int32Array(eventCount);
        const kind = new Array(eventCount);
        let row = 0;
        for (let participant = 1; participant <= PARTICIPANT_COUNT; participant += 1) {
            for (let day = 0; day < days; day += 1) {
                for (let event = 0; event < EVENTS_PER_DAY; event += 1, row += 1) {
                    pid[row] = participant;
                    minuteNo[row] = day * MINUTES_PER_DAY + Math.floor(random() * MINUTES_PER_DAY);
                    kind[row] = EVENT_KINDS[Math.floor(random() * EVENT_KINDS.length)];
                }
            }
        }
        tables.events = { pid, minute_no: minuteNo, kind };
    }
    return tables;
}

/**
 * Turns a table of columns into an array of row objects.
 * @param {Record<string, ArrayLike<number|string>>} table Columns of equal length keyed by name.
 * @returns {Array<Record<string, number|string>>} One object per row.
 */
export function toRowObjects(table) {
    const names = Object.keys(table);
    const rowCount = table[names[0]].length;
    const rows = new Array(rowCount);
    for (let row = 0; row < rowCount; row += 1) {
        /** @type {Record<string, number|string>} */
        const object = {};
        for (const name of names) {
            object[name] = table[name][row];
        }
        rows[row] = object;
    }
    return rows;
}
