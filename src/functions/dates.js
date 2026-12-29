// This file is part of Tallykeet
// src/functions/dates.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Defines the built-in scalar functions on dates and times.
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

// A function here gets a date as a count of days, and a time or a timestamp as a count of
// microseconds. A function that sets readsLocalTime also takes an instant, and the engine
// then passes the local time of the instant in the time zone of the session.

import { dateOf, daysInMonth, MICROS_PER_DAY, MICROS_PER_SECOND } from '../core/calendar.js';
import { SQL_TYPES } from '../core/types.js';
import { checkDays } from './date-arithmetic.js';
import { scalarFunction } from './text.js';

/** @typedef {import('../core/functions.js').FunctionEntry} FunctionEntry */

/**
 * Creates the forms of a function that takes one part of a date, for a DATE, a TIMESTAMP, and an instant.
 * @param {string} name
 * @param {(date: {year: number, month: number, day: number}) => number} partOf
 * @returns {Array<FunctionEntry>}
 */
function datePart(name, partOf) {
    return [
        scalarFunction(name, [SQL_TYPES.DATE], SQL_TYPES.INTEGER, (/** @type {number} */ days) => partOf(dateOf(days))),
        localTimeFunction(name, SQL_TYPES.INTEGER, (micros) => partOf(dateOf(Math.floor(micros / MICROS_PER_DAY))))
    ];
}

/**
 * Creates the forms of a function that takes one part of a time of day, for a TIME, a TIMESTAMP, and an instant.
 * A DATE has the form of a TIMESTAMP at midnight.
 * @param {string} name
 * @param {(seconds: number) => number} partOf Takes the whole seconds since midnight.
 * @returns {Array<FunctionEntry>}
 */
function timePart(name, partOf) {
    return [
        scalarFunction(name, [SQL_TYPES.TIME], SQL_TYPES.INTEGER, (/** @type {number} */ micros) => partOf(Math.floor(micros / MICROS_PER_SECOND))),
        localTimeFunction(name, SQL_TYPES.INTEGER, (micros) => partOf(Math.floor((micros - Math.floor(micros / MICROS_PER_DAY) * MICROS_PER_DAY) / MICROS_PER_SECOND)))
    ];
}

/**
 * Creates the form of a function that takes a TIMESTAMP or an instant.
 * @param {string} name
 * @param {string} returns SQL type name of the result.
 * @param {(micros: number) => number} implementation Takes the local time.
 * @returns {FunctionEntry}
 */
function localTimeFunction(name, returns, implementation) {
    const entry = scalarFunction(name, [SQL_TYPES.TIMESTAMP], returns, implementation);
    return { ...entry, signature: { ...entry.signature, readsLocalTime: true } };
}

/**
 * @param {number} days
 * @returns {number} The last day of the month that holds the date.
 */
function endOfMonth(days) {
    const { year, month, day } = dateOf(days);
    return checkDays(days - day + daysInMonth(year, month));
}

/** @type {ReadonlyArray<FunctionEntry>} */
export const dateFunctions = Object.freeze([
    ...datePart('YEAR', (date) => date.year),
    ...datePart('QUARTER', (date) => Math.ceil(date.month / 3)),
    ...datePart('MONTH', (date) => date.month),
    ...datePart('DAY', (date) => date.day),
    ...timePart('HOUR', (seconds) => Math.floor(seconds / 3600)),
    ...timePart('MINUTE', (seconds) => Math.floor(seconds / 60) % 60),
    // The fraction of the second is left out, as DATEPART of SQL Server does.
    ...timePart('SECOND', (seconds) => seconds % 60),
    { ...scalarFunction('EOMONTH', [SQL_TYPES.DATE], SQL_TYPES.DATE, endOfMonth), aliases: ['LAST_DAY'] },
    { ...localTimeFunction('EOMONTH', SQL_TYPES.DATE, (micros) => endOfMonth(Math.floor(micros / MICROS_PER_DAY))), aliases: ['LAST_DAY'] }
]);
