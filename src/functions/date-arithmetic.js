// This file is part of Tallykeet
// src/functions/date-arithmetic.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Creates the functions that add to a date, count between two dates, and cut a date to the start of a unit.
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

// These functions depend on the unit in the statement, on the types of the values, and on the
// settings of the session. The binder therefore asks for a function that is made for one place
// in a statement. The unit is also an argument of that function, so that two calls with
// different units never count as one expression. Decision 0014 has the rules.

import { dateOf, daysInMonth, daysOf, END_DAY, FIRST_DAY, joinDateAndTime, MAX_YEAR, MICROS_PER_DAY, MIN_YEAR, staysExact } from '../core/calendar.js';
import { ERROR_CODES, TallykeetError } from '../core/errors.js';
import { SQL_TYPES } from '../core/types.js';
import { scalarFunction } from './text.js';

/** @typedef {import('../core/date-units.js').DateUnit} DateUnit */
/** @typedef {import('../core/date-units.js').Interval} Interval */
/** @typedef {import('../core/date-units.js').IntervalValue} IntervalValue */
/** @typedef {import('../core/functions.js').FunctionEntry} FunctionEntry */
/** @typedef {import('../core/time-zones.js').TimeZone} TimeZone */

const { BIGINT, DATE, DOUBLE, INTEGER, INTERVAL, TEXT, TIMESTAMP, TIMESTAMP_WITH_TIME_ZONE } = SQL_TYPES;

// 1970-01-01 was a Thursday, which is day 4 of a week that counts from Sunday as day 0.
const FIRST_WEEK_DAY = 4;
const MONDAY = 1;

/**
 * Creates the error for a date that no value can hold.
 * @returns {TallykeetError}
 */
function outOfRange() {
    return new TallykeetError(ERROR_CODES.NUMERIC_OVERFLOW, 'The result of a date calculation lies outside the years 1 to 9999, or the engine cannot keep it exactly.',
        { suggestion: 'Add a smaller amount, or leave out the rows with such dates in WHERE.' });
}

/**
 * @param {number} days
 * @returns {number} The same number.
 * @throws {TallykeetError} With the code NUMERIC_OVERFLOW for a day outside the calendar.
 */
export function checkDays(days) {
    // The comparison is false for a number that is not finite.
    if (!(days >= FIRST_DAY && days < END_DAY)) {
        throw outOfRange();
    }
    return days;
}

/**
 * Moves a date by months and then by days. A day that the new month does not have becomes the last day of that month.
 * @param {number} days
 * @param {Omit<Interval, 'timed'>} interval
 * @returns {number}
 */
function moveDate(days, interval) {
    if (interval.months === 0) {
        return checkDays(days + interval.days);
    }
    const { year, month, day } = dateOf(days);
    const months = year * 12 + month - 1 + interval.months;
    const newYear = Math.floor(months / 12);
    if (!(newYear >= MIN_YEAR && newYear <= MAX_YEAR)) {
        throw outOfRange();
    }
    const newMonth = months - newYear * 12 + 1;
    return checkDays(daysOf(newYear, newMonth, Math.min(day, daysInMonth(newYear, newMonth))) + interval.days);
}

/**
 * Checks a timestamp or an instant that a function computed.
 * @param {number} value
 * @returns {number} The same value.
 */
function checkMicros(value) {
    if (!staysExact(value)) {
        throw outOfRange();
    }
    checkDays(Math.floor(value / MICROS_PER_DAY));
    return value;
}

/**
 * Adds microseconds to a timestamp or an instant.
 * @param {number} value
 * @param {number} micros
 * @returns {number}
 */
function addMicros(value, micros) {
    const sum = value + micros;
    // A sum that rounds gives back another number when one of its two parts is taken away.
    if (sum - value !== micros || sum - micros !== value) {
        throw outOfRange();
    }
    return checkMicros(sum);
}

/**
 * Finds the time since the last start of a unit. The operator % is exact. A division would round far from 1970, and
 * a time just before the start of a unit would then count as the start.
 * @param {number} value A count of microseconds.
 * @param {number} size The length of the unit in microseconds.
 * @returns {number} From 0 to one less than the size.
 */
const sinceStart = (value, size) => ((value % size) + size) % size;

/**
 * Numbers the units of a fixed length, from 0 for the one that starts at 1970-01-01 00:00.
 * @param {number} value A count of microseconds.
 * @param {number} size The length of the unit in microseconds.
 * @returns {number}
 */
const numberOfTime = (value, size) => Math.round((value - sinceStart(value, size)) / size);

/**
 * Moves a local time by months and days. The time of day stays.
 * @param {number} local
 * @param {Omit<Interval, 'timed'>} interval
 * @returns {number}
 */
function moveLocal(local, interval) {
    const days = Math.floor(local / MICROS_PER_DAY);
    const moved = joinDateAndTime(moveDate(days, interval), local - days * MICROS_PER_DAY);
    if (moved === undefined) {
        throw outOfRange();
    }
    return moved;
}

/**
 * Adds an interval to a value of a type.
 * @param {number} value
 * @param {string} type DATE, TIMESTAMP, or TIMESTAMP WITH TIME ZONE.
 * @param {Omit<Interval, 'timed'>} interval For a DATE, the microseconds are 0.
 * @param {TimeZone} zone
 * @returns {number}
 */
function add(value, type, interval, zone) {
    if (type === DATE) {
        return moveDate(value, interval);
    }
    if (interval.months === 0 && interval.days === 0) {
        return addMicros(value, interval.micros);
    }
    // Months and days belong to the local calendar, and hours are elapsed time.
    const moved = type === TIMESTAMP ? moveLocal(value, interval) : zone.toInstant(moveLocal(zone.toLocal(value), interval));
    return addMicros(moved, interval.micros);
}

/**
 * Finds the type of the sum of a date and an amount. A date stays a date until hours or smaller units are added.
 * The units decide and not the amount, so that adding 0 hours has the type of adding 1 hour.
 * @param {string} type DATE, TIMESTAMP, or TIMESTAMP WITH TIME ZONE.
 * @param {boolean} timed True when the amount has a unit below a day.
 * @returns {string}
 */
function typeOfSum(type, timed) {
    return type === DATE && timed ? TIMESTAMP : type;
}

/**
 * Creates the function that adds one interval to a date, a timestamp, or an instant.
 * @param {string} type The type of the first argument.
 * @param {Interval} interval
 * @param {TimeZone} zone
 * @returns {{entry: FunctionEntry, label: string}} The function, and the text for its second argument, which names the interval.
 */
export function intervalFunction(type, interval, zone) {
    const returns = typeOfSum(type, interval.timed);
    const entry = scalarFunction('adding an interval', [type, TEXT], returns, (/** @type {number} */ value) =>
        add(returns === type ? value : value * MICROS_PER_DAY, returns, interval, zone));
    return { entry, label: `${interval.months} months ${interval.days} days ${interval.micros} microseconds${interval.timed ? ' with a time' : ''}` };
}

/**
 * Creates the function that adds an interval from a column, or subtracts it. The units of such an interval are not known when
 * the statement is bound, so a DATE becomes a TIMESTAMP at midnight, whatever the interval holds.
 * @param {string} type The type of the first argument: DATE, TIMESTAMP, or TIMESTAMP WITH TIME ZONE.
 * @param {1|-1} sign -1 for a subtraction.
 * @param {TimeZone} zone
 * @returns {FunctionEntry} A function of the date and the interval.
 */
export function intervalColumnFunction(type, sign, zone) {
    const returns = typeOfSum(type, true);
    return scalarFunction(sign === 1 ? 'adding an interval' : 'subtracting an interval', [type, INTERVAL], returns,
        (/** @type {number} */ value, /** @type {IntervalValue} */ { months, days, micros }) =>
            add(returns === type ? value : value * MICROS_PER_DAY, returns, { months: sign * months, days: sign * days, micros: sign * micros }, zone));
}

// The function behind one TIMESTAMP minus another. The result is a number of days of 24 hours, which every day of a TIMESTAMP
// has, and the rest of the time. Both have the same sign, and the months are 0, because a month has no fixed length.
export const timestampDifference = scalarFunction('time between timestamps', [TIMESTAMP, TIMESTAMP], INTERVAL, (/** @type {number} */ left, /** @type {number} */ right) => {
    // A difference that was rounded does not lead back to the two values.
    const difference = left - right;
    if (right + difference !== left || left - difference !== right) {
        throw outOfRange();
    }
    const micros = difference % MICROS_PER_DAY;
    return { months: 0, days: (difference - micros) / MICROS_PER_DAY, micros };
});

/**
 * Creates the function that adds a whole number of days to a date.
 * @param {1|-1} sign -1 for a subtraction.
 * @returns {FunctionEntry}
 */
export function dayFunction(sign) {
    return scalarFunction(sign === 1 ? 'adding days' : 'subtracting days', [DATE, BIGINT], DATE, (/** @type {number} */ days, /** @type {number} */ count) => checkDays(days + sign * count));
}

// The function behind one date minus another. The result is a number of days.
export const daysBetween = scalarFunction('days between', [DATE, DATE], INTEGER, (/** @type {number} */ left, /** @type {number} */ right) => left - right);

/**
 * Creates DATEADD for one unit.
 * @param {DateUnit} unit
 * @param {string} type The type of the value to which the function adds.
 * @param {TimeZone} zone
 * @returns {FunctionEntry} A function of the name of the unit, the count, and the value.
 */
export function addFunction(unit, type, zone) {
    const returns = typeOfSum(type, unit.micros !== 0);
    return scalarFunction('DATEADD', [TEXT, BIGINT, type], returns, (/** @type {string} */ name, /** @type {number} */ count, /** @type {number} */ value) => {
        const micros = count * unit.micros;
        // A product that was rounded is no multiple of the unit any more.
        if (micros !== 0 && micros % unit.micros !== 0) {
            throw outOfRange();
        }
        return add(returns === type ? value : value * MICROS_PER_DAY, returns, { months: count * unit.months, days: count * unit.days, micros }, zone);
    });
}

/**
 * Finds the first day of the week that holds a date.
 * @param {number} days
 * @param {number} weekStart The first day of a week, from 0 for Sunday to 6 for Saturday.
 * @returns {number}
 */
function startOfWeek(days, weekStart) {
    const weekDay = days + FIRST_WEEK_DAY - weekStart;
    return days - (weekDay - Math.floor(weekDay / 7) * 7);
}

/**
 * Finds the first day of the unit that holds a date.
 * @param {DateUnit} unit A day or a longer unit.
 * @param {number} days
 * @param {number} weekStart
 * @returns {number}
 */
function startOfUnit(unit, days, weekStart) {
    if (unit.months === 0) {
        return unit.days === 1 ? days : startOfWeek(days, unit.name === 'ISO_WEEK' ? MONDAY : weekStart);
    }
    const { year, month } = dateOf(days);
    return daysOf(year, month - ((month - 1) % unit.months), 1);
}

/**
 * Numbers the units of the calendar, so that two dates in the same unit have the same number.
 * @param {DateUnit} unit A day or a longer unit.
 * @param {number} days
 * @param {number} weekStart
 * @returns {number}
 */
function numberOfUnit(unit, days, weekStart) {
    if (unit.months === 0) {
        return unit.days === 1 ? days : Math.floor((days + FIRST_WEEK_DAY - (unit.name === 'ISO_WEEK' ? MONDAY : weekStart)) / 7);
    }
    const { year, month } = dateOf(days);
    return Math.floor((year * 12 + month - 1) / unit.months);
}

/**
 * Creates DATEDIFF for one unit, which counts the starts of a unit between two values.
 * @param {DateUnit} unit
 * @param {string} type The common type of the two values.
 * @param {TimeZone} zone
 * @param {number} weekStart
 * @returns {FunctionEntry} A function of the name of the unit, the start, and the end.
 */
export function boundaryFunction(unit, type, zone, weekStart) {
    const local = type === TIMESTAMP_WITH_TIME_ZONE ? zone.toLocal : (/** @type {number} */ value) => value;
    const dayOf = type === DATE ? local : (/** @type {number} */ value) => Math.floor(local(value) / MICROS_PER_DAY);
    return scalarFunction('DATEDIFF', [TEXT, type, type], BIGINT, (/** @type {string} */ name, /** @type {number} */ start, /** @type {number} */ end) => {
        if (unit.micros === 0) {
            return numberOfUnit(unit, dayOf(end), weekStart) - numberOfUnit(unit, dayOf(start), weekStart);
        }
        // Hours and smaller units of two instants are counted along one clock, so that a change of the clocks adds or drops none.
        // It is the clock of the earlier instant, so that the count only changes its sign when the two values change places.
        const earlier = Math.min(start, end);
        const shift = type === TIMESTAMP_WITH_TIME_ZONE ? zone.toLocal(earlier) - earlier : 0;
        const scale = type === DATE ? MICROS_PER_DAY : 1;
        const count = numberOfTime(end * scale + shift, unit.micros) - numberOfTime(start * scale + shift, unit.micros);
        if (!Number.isSafeInteger(count)) {
            throw new TallykeetError(ERROR_CODES.NUMERIC_OVERFLOW, 'The count of units between two dates is too large for the type BIGINT.', { suggestion: 'Count a larger unit.' });
        }
        return count;
    });
}

/**
 * Creates TIME_BETWEEN for one unit, which gives elapsed time with a fraction.
 * @param {DateUnit} unit A unit that has no months. A day is 24 hours here.
 * @param {string} type The common type of the two values.
 * @returns {FunctionEntry} A function of the name of the unit, the start, and the end.
 */
export function elapsedFunction(unit, type) {
    const scale = type === DATE ? MICROS_PER_DAY : 1;
    const size = unit.days * MICROS_PER_DAY + unit.micros;
    return scalarFunction('TIME_BETWEEN', [TEXT, type, type], DOUBLE, (/** @type {string} */ name, /** @type {number} */ start, /** @type {number} */ end) => ((end - start) * scale) / size);
}

/**
 * Creates DATE_TRUNC for one unit, which gives the start of the unit that holds a value.
 * @param {DateUnit} unit
 * @param {string} type The type of the value, which is also the type of the result.
 * @param {TimeZone} zone
 * @param {number} weekStart
 * @returns {FunctionEntry} A function of the name of the unit and the value.
 */
export function truncateFunction(unit, type, zone, weekStart) {
    /** @type {(value: number) => number} */
    let truncate;
    if (unit.micros !== 0) {
        const cut = (/** @type {number} */ value) => addMicros(value, -sinceStart(value, unit.micros));
        truncate = type === DATE ? (days) => days : type === TIMESTAMP ? cut : (instant) => {
            const local = zone.toLocal(instant);
            const passed = sinceStart(local, unit.micros);
            // An hour that the clocks show twice stays two hours, because the time that passed is taken away from the instant.
            const start = addMicros(instant, -passed);
            // Where the clocks changed within the hour, that is another local time, and the start of the local hour decides.
            return zone.toLocal(start) === local - passed ? start : checkMicros(zone.toStart(local - passed));
        };
    } else if (type === DATE) {
        truncate = (days) => checkDays(startOfUnit(unit, days, weekStart));
    } else {
        const startOf = (/** @type {number} */ local) => checkDays(startOfUnit(unit, Math.floor(local / MICROS_PER_DAY), weekStart)) * MICROS_PER_DAY;
        truncate = type === TIMESTAMP ? startOf : (instant) => checkMicros(zone.toStart(startOf(zone.toLocal(instant))));
    }
    return scalarFunction('DATE_TRUNC', [TEXT, type], type, (/** @type {string} */ name, /** @type {number} */ value) => truncate(value));
}
