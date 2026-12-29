// This file is part of Tallykeet
// src/core/date-units.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Names the units of dates and times and reads the text of an interval.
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

import { MICROS_PER_SECOND } from './calendar.js';

const MICROS_PER_MINUTE = 60 * MICROS_PER_SECOND;
const MINUTES_PER_HOUR = 60;

/**
 * A unit of dates and times. A month has no fixed number of days, and a day has no fixed number of hours
 * where the clocks change, so each unit counts in months, in days, or in microseconds, and in one of them only.
 * @typedef {object} DateUnit
 * @property {string} name The name in upper case and in the singular.
 * @property {number} months
 * @property {number} days
 * @property {number} micros
 */

/**
 * A length of time in the three counts that stay apart.
 * @typedef {object} Interval
 * @property {number} months
 * @property {number} days
 * @property {number} micros
 * @property {boolean} timed True when a unit below a day was written, also with an amount of 0.
 */

/**
 * One value of the type INTERVAL.
 * @typedef {Pick<Interval, 'months'|'days'|'micros'>} IntervalValue
 */

// The number of days for which a month counts when two intervals are compared, sorted, or grouped.
export const DAYS_PER_COMPARED_MONTH = 30;

/** @type {(name: string, months: number, days: number, micros: number) => [string, DateUnit]} */
const unit = (name, months, days, micros) => [name, Object.freeze({ name, months, days, micros })];

/** @type {Map<string, DateUnit>} */
const UNITS = new Map([
    unit('YEAR', 12, 0, 0),
    unit('QUARTER', 3, 0, 0),
    unit('MONTH', 1, 0, 0),
    unit('WEEK', 0, 7, 0),
    unit('ISO_WEEK', 0, 7, 0),
    unit('DAY', 0, 1, 0),
    unit('HOUR', 0, 0, 3600000000),
    unit('MINUTE', 0, 0, 60000000),
    unit('SECOND', 0, 0, 1000000),
    unit('MILLISECOND', 0, 0, 1000),
    unit('MICROSECOND', 0, 0, 1)
]);

// The names of the units, for an error message.
export const UNIT_NAMES = [...UNITS.keys()].join(', ');

// Functions whose first value names a unit. The name can stand there without quotes, as in DATEDIFF(day, a, b).
export const UNIT_FUNCTIONS = new Set(['DATEADD', 'DATEDIFF', 'DATE_DIFF', 'DATE_TRUNC', 'DATETRUNC', 'TIME_BETWEEN']);

/**
 * @param {string} name The name of a unit in the singular or the plural, in any letter case.
 * @returns {DateUnit|undefined}
 */
export function unitNamed(name) {
    const upper = name.toUpperCase();
    return UNITS.get(upper) ?? (upper.endsWith('S') ? UNITS.get(upper.slice(0, -1)) : undefined);
}

/**
 * Multiplies a written number by the size of a unit without rounding.
 * @param {string} written A number such as "-3" or "1.5".
 * @param {number} size
 * @returns {number|undefined} Undefined when the text is no such number or the product is not a whole number that is exact.
 */
function multiplied(written, size) {
    const parts = /^([+-]?)(\d{1,15})(?:\.(\d{1,9}))?$/.exec(written);
    if (parts === null) {
        return undefined;
    }
    const fraction = parts[3] ?? '';
    const scale = 10n ** BigInt(fraction.length);
    const product = BigInt(parts[2] + fraction) * BigInt(size);
    const whole = Number(product / scale);
    return product % scale === 0n && Number.isSafeInteger(whole) ? (parts[1] === '-' && whole !== 0 ? -whole : whole) : undefined;
}

/**
 * Reads an interval, as in INTERVAL '3' MONTH or INTERVAL '1 day 12 hours'.
 * @param {string} written The text or the number after the word INTERVAL.
 * @param {string|null} unitName The unit after the text, or null when the text names its units.
 * @returns {Interval|undefined} Undefined for a text that is no interval.
 */
export function readInterval(written, unitName) {
    const words = written.trim().split(/\s+/);
    const pairs = unitName === null ? words : [...words, unitName];
    if (pairs.length % 2 !== 0 || (unitName !== null && words.length !== 1)) {
        return undefined;
    }
    const interval = { months: 0, days: 0, micros: 0, timed: false };
    for (let index = 0; index < pairs.length; index += 2) {
        const named = unitNamed(pairs[index + 1]);
        if (named === undefined) {
            return undefined;
        }
        for (const count of /** @type {const} */ (['months', 'days', 'micros'])) {
            const added = named[count] === 0 ? 0 : multiplied(pairs[index], named[count]);
            if (added === undefined || !Number.isSafeInteger(interval[count] + added)) {
                return undefined;
            }
            interval[count] += added;
        }
        interval.timed ||= named.micros !== 0;
    }
    return interval;
}

/**
 * Writes an interval as text in the form of ISO 8601, such as "P1Y2M3DT4H5M6.7S". Each part has its own sign, so one month
 * less one day is "P1M-1D". An interval of no length is "PT0S".
 * @param {IntervalValue} interval
 * @returns {string}
 */
export function writeInterval({ months, days, micros }) {
    const amount = (/** @type {number} */ count, /** @type {string} */ letter) => (count === 0 ? '' : `${count}${letter}`);
    const date = amount(Math.trunc(months / 12), 'Y') + amount(months % 12, 'M') + amount(days, 'D');
    // The operator % is exact, and each number that is divided is a multiple of the divisor.
    const seconds = micros % MICROS_PER_MINUTE;
    const minutes = ((micros - seconds) / MICROS_PER_MINUTE) % MINUTES_PER_HOUR;
    const hours = ((micros - seconds) / MICROS_PER_MINUTE - minutes) / MINUTES_PER_HOUR;
    let time = amount(hours, 'H') + amount(minutes, 'M');
    if (seconds !== 0) {
        const size = Math.abs(seconds);
        const fraction = String(size % MICROS_PER_SECOND).padStart(6, '0').replace(/0+$/, '');
        time += `${seconds < 0 ? '-' : ''}${Math.trunc(size / MICROS_PER_SECOND)}${fraction === '' ? '' : `.${fraction}`}S`;
    }
    return date === '' && time === '' ? 'PT0S' : `P${date}${time === '' ? '' : `T${time}`}`;
}
