// This file is part of Tallykeet
// src/core/time-zones.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Finds the offset of a time zone from UTC and turns instants into local times and back.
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

// The engine holds no table of time zones. It asks the platform through Intl for the local
// time of an instant and computes the offset from the answer, as decision 0001 rules. One
// such question takes microseconds, so the answers are kept for each day.

import { daysOf, MICROS_PER_DAY, MICROS_PER_SECOND, SECONDS_PER_DAY } from './calendar.js';

/**
 * A time zone. Instants and local times are counts of microseconds since 1970-01-01, the first in UTC and the second on the local clock.
 * @typedef {object} TimeZone
 * @property {string} name The name that the host gave, such as "America/Detroit".
 * @property {(instant: number) => number} offsetAt Returns the seconds by which the local clock is ahead of UTC at an instant.
 * @property {(instant: number) => number} toLocal Returns the local time of an instant.
 * @property {(local: number) => number} toInstant Returns the instant of a local time. A local time that the clocks show
 *     twice means the second time, and one that the clocks skip is read with the offset before the change. PostgreSQL
 *     follows the same two rules.
 * @property {(local: number) => number} toStart Returns the instant at which a local hour, day, or longer unit starts.
 *     A local time that the clocks show twice means the first time here, so that no value lies before the start of its
 *     own day. For a time that the clocks skip, it is the instant of the change.
 */

/**
 * The offset during one day of UTC. The clocks change at most once in a day.
 * @typedef {object} DayOffsets
 * @property {number} before The offset at the start of the day, in seconds.
 * @property {number} after The offset at the end of the day.
 * @property {number} change The first second, counted from 1970, at which the second offset holds. Infinity for a day without a change.
 */

// Days whose offsets are kept. The number covers 270 years and bounds the memory.
const MAX_KEPT_DAYS = 100000;

/**
 * Creates the time zone of a name.
 * @param {string} name A name that the platform knows.
 * @returns {TimeZone}
 * @throws {RangeError} When the platform does not know the name.
 */
export function createTimeZone(name) {
    const format = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
        timeZone: name, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
    });
    if (format.resolvedOptions().timeZone === 'UTC') {
        return { name, offsetAt: () => 0, toLocal: (instant) => instant, toInstant: (local) => local, toStart: (local) => local };
    }

    /**
     * Asks the platform for the offset at an instant.
     * @param {number} seconds Seconds since 1970-01-01 UTC.
     * @returns {number} Seconds.
     */
    const askOffset = (seconds) => {
        const parts = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0 };
        let beforeChrist = false;
        for (const { type, value } of format.formatToParts(new Date(seconds * 1000))) {
            if (type === 'era') {
                beforeChrist = value[0] === 'B';
            } else if (type in parts) {
                parts[/** @type {keyof typeof parts} */ (type)] = Number(value);
            }
        }
        // The year before year 1 is the year 1 BC, which the calendar counts as year 0.
        const days = daysOf(beforeChrist ? 1 - parts.year : parts.year, parts.month, parts.day);
        return days * SECONDS_PER_DAY + (parts.hour * 60 + parts.minute) * 60 + parts.second - seconds;
    };

    /** @type {Map<number, DayOffsets>} */
    const keptDays = new Map();
    let latestDay = NaN;
    /** @type {DayOffsets} */
    let latestOffsets = { before: 0, after: 0, change: Infinity };

    /**
     * @param {number} day Days since 1970-01-01.
     * @returns {DayOffsets}
     */
    const offsetsOf = (day) => {
        if (day === latestDay) {
            return latestOffsets;
        }
        let offsets = keptDays.get(day);
        if (offsets === undefined) {
            const start = day * SECONDS_PER_DAY;
            // The end of a day is the start of the next one, so a run of days asks one question for each day.
            const before = keptDays.get(day - 1)?.after ?? askOffset(start);
            const after = keptDays.get(day + 1)?.before ?? askOffset(start + SECONDS_PER_DAY);
            let change = Infinity;
            if (before !== after) {
                // The change lies between a second with the first offset and a second with another one.
                let low = start;
                change = start + SECONDS_PER_DAY;
                while (change - low > 1) {
                    const middle = Math.floor((low + change) / 2);
                    if (askOffset(middle) === before) {
                        low = middle;
                    } else {
                        change = middle;
                    }
                }
            }
            offsets = { before, after, change };
            if (keptDays.size >= MAX_KEPT_DAYS) {
                keptDays.clear();
            }
            keptDays.set(day, offsets);
        }
        latestDay = day;
        latestOffsets = offsets;
        return offsets;
    };

    /** @type {TimeZone['offsetAt']} */
    const offsetAt = (instant) => {
        const seconds = Math.floor(instant / MICROS_PER_SECOND);
        const offsets = offsetsOf(Math.floor(seconds / SECONDS_PER_DAY));
        return seconds < offsets.change ? offsets.before : offsets.after;
    };

    /** @type {TimeZone['toLocal']} */
    const toLocal = (instant) => instant + offsetAt(instant) * MICROS_PER_SECOND;

    /** @type {TimeZone['toInstant']} */
    const toInstant = (local) => {
        // No offset reaches a full day, so these two instants lie before and after every instant that the local time can mean.
        const before = offsetAt(local - MICROS_PER_DAY);
        const after = offsetAt(local + MICROS_PER_DAY);
        const late = local - after * MICROS_PER_SECOND;
        // The offset after a change gives the later of two instants when the clocks showed the time twice.
        return before === after || offsetAt(late) === after ? late : local - before * MICROS_PER_SECOND;
    };

    /** @type {TimeZone['toStart']} */
    const toStart = (local) => {
        const early = local - offsetAt(local - MICROS_PER_DAY) * MICROS_PER_SECOND;
        if (toLocal(early) === local) {
            return early;
        }
        const instant = toInstant(local);
        if (toLocal(instant) === local) {
            return instant;
        }
        // The clocks skip the time. The instant lies after the change by less than a day, so the change is on the same day of UTC or on the one before.
        const day = Math.floor(instant / MICROS_PER_DAY);
        const change = offsetsOf(day).change * MICROS_PER_SECOND;
        return change <= instant ? change : offsetsOf(day - 1).change * MICROS_PER_SECOND;
    };

    return { name, offsetAt, toLocal, toInstant, toStart };
}
