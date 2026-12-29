// This file is part of Tallykeet
// src/core/conversions.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Converts values between text and the types for dates and times, and gives such values to the host.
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

// A converter takes one value that is not NULL and returns one value. It returns undefined
// for a text that does not name a value of the type. CAST turns that answer into an error,
// and TRY_CAST turns it into NULL. Decision 0013 has the rules.

import { END_DAY, FIRST_DAY, joinDateAndTime, MICROS_PER_DAY, millisecondsOf, readDate, readDateAndTime, readTime, staysExact, writeDate, writeOffset, writeTime, writeTimestamp } from './calendar.js';
import { writeInterval } from './date-units.js';
import { ERROR_CODES, TallykeetError } from './errors.js';
import { SQL_TYPES } from './types.js';

/** @typedef {import('./time-zones.js').TimeZone} TimeZone */
/** @typedef {import('./types.js').SqlType} SqlType */
/** @typedef {(value: any) => number|string|undefined} Converter */

const { DATE, INTERVAL, TIME, TIMESTAMP, TIMESTAMP_WITH_TIME_ZONE, TEXT } = SQL_TYPES;

// A form in which a text of each type can be written, for error messages.
/** @type {Readonly<Record<string, string>>} */
const WRITTEN_FORMS = Object.freeze({
    [DATE]: '2026-12-31',
    [TIME]: '14:30:00',
    [TIMESTAMP]: '2026-12-31 14:30:00',
    [TIMESTAMP_WITH_TIME_ZONE]: '2026-12-31 14:30:00-05:00'
});

/** @type {(days: number) => number} */
const startOfDay = (days) => days * MICROS_PER_DAY;
/** @type {(micros: number) => number} */
const dayOf = (micros) => Math.floor(micros / MICROS_PER_DAY);
/** @type {(micros: number) => number} */
const timeOfDay = (micros) => micros - startOfDay(dayOf(micros));

/**
 * Finds the converter between two types. A date, a time, or a timestamp always converts. Only text can fail.
 * @param {SqlType} from
 * @param {SqlType} to Another type than from.
 * @param {TimeZone} zone The time zone of the session.
 * @returns {Converter|null} Null when SQL has no conversion between the types or the engine has none yet.
 */
export function converterBetween(from, to, zone) {
    switch (`${from.name} to ${to.name}`) {
        case `${TEXT} to ${DATE}`:
            return (text) => {
                // The day of a text with an offset depends on a time zone, so such a text is not read as a date.
                const read = readDateAndTime(text);
                return read === undefined || read.offset !== undefined ? undefined : read.days;
            };
        case `${TEXT} to ${TIME}`:
            return readTime;
        case `${TEXT} to ${TIMESTAMP}`:
            return (text) => {
                const read = readDateAndTime(text);
                return read === undefined || read.offset !== undefined ? undefined : joinDateAndTime(read.days, read.micros);
            };
        case `${TEXT} to ${TIMESTAMP_WITH_TIME_ZONE}`:
            return (text) => {
                const read = readDateAndTime(text);
                const written = read === undefined ? undefined : joinDateAndTime(read.days, read.micros);
                if (read === undefined || written === undefined) {
                    return undefined;
                }
                if (read.offset === undefined) {
                    return zone.toInstant(written);
                }
                const instant = written - read.offset;
                return staysExact(instant) ? instant : undefined;
            };
        case `${DATE} to ${TIMESTAMP}`:
            return startOfDay;
        case `${DATE} to ${TIMESTAMP_WITH_TIME_ZONE}`:
            return (days) => zone.toInstant(startOfDay(days));
        case `${TIMESTAMP} to ${DATE}`:
            return dayOf;
        case `${TIMESTAMP} to ${TIME}`:
            return timeOfDay;
        case `${TIMESTAMP} to ${TIMESTAMP_WITH_TIME_ZONE}`:
            return zone.toInstant;
        case `${TIMESTAMP_WITH_TIME_ZONE} to ${DATE}`:
            return (instant) => dayOf(zone.toLocal(instant));
        case `${TIMESTAMP_WITH_TIME_ZONE} to ${TIME}`:
            return (instant) => timeOfDay(zone.toLocal(instant));
        case `${TIMESTAMP_WITH_TIME_ZONE} to ${TIMESTAMP}`:
            return zone.toLocal;
        case `${DATE} to ${TEXT}`:
            return writeDate;
        case `${TIME} to ${TEXT}`:
            return writeTime;
        case `${TIMESTAMP} to ${TEXT}`:
            return writeTimestamp;
        case `${TIMESTAMP_WITH_TIME_ZONE} to ${TEXT}`:
            return (instant) => {
                const local = zone.toLocal(instant);
                // At the ends of the calendar, the local date can lie outside the years that a text can name. UTC then has a date inside them.
                return dayOf(local) >= FIRST_DAY && dayOf(local) < END_DAY
                    ? `${writeTimestamp(local)}${writeOffset(zone.offsetAt(instant))}` : `${writeTimestamp(instant)}${writeOffset(0)}`;
            };
        default:
            return null;
    }
}

/**
 * Reads a text that stands in a statement where a date or a time belongs, such as DATE '2026-12-31' or the
 * text in day = '2026-12-31'. A text with a time of day is not a date here, because dropping the time would
 * change what the statement asks.
 * @param {string} text
 * @param {SqlType} type
 * @param {TimeZone} zone
 * @returns {number|undefined}
 */
export function readWritten(text, type, zone) {
    if (type.name === DATE) {
        return readDate(text);
    }
    const convert = converterBetween({ name: TEXT }, type, zone);
    return convert === null ? undefined : /** @type {number|undefined} */ (convert(text));
}

/**
 * Creates the error for a text that does not name a value of a type. The message never repeats the text.
 * @param {SqlType} type The type that was asked for.
 * @param {import('./errors.js').ErrorDetails['position']} [position] Where the text stands in the statement, when it stands there.
 * @returns {TallykeetError}
 */
export function unreadableText(type, position) {
    const advice = [`Write a ${type.name} in the form ${WRITTEN_FORMS[type.name]}.`];
    if (type.name === DATE || type.name === TIMESTAMP) {
        advice.push(`A text with an offset from UTC, such as one that ends in Z, names an instant, so convert it to ${TIMESTAMP_WITH_TIME_ZONE} first.`);
    }
    if (position === undefined) {
        advice.push('TRY_CAST gives NULL in place of this error.');
    }
    return new TallykeetError(ERROR_CODES.INVALID_CAST, `A text value cannot be read as the type ${type.name}.`, { position, suggestion: advice.join(' ') });
}

/**
 * Finds how a value of a type is given to the host. An instant becomes a JavaScript Date, which holds whole
 * milliseconds. A date, a time, and a timestamp become text, because a JavaScript Date always names an instant.
 * An interval becomes text too.
 * @param {SqlType} type
 * @returns {((value: any) => unknown)|null} Null for a type whose values are given as they are stored.
 */
export function hostConverterOf(type) {
    switch (type.name) {
        case SQL_TYPES.BOOLEAN:
            return (value) => value === 1;
        case DATE:
            return writeDate;
        case TIME:
            return writeTime;
        case TIMESTAMP:
            return writeTimestamp;
        case TIMESTAMP_WITH_TIME_ZONE:
            return (instant) => new Date(millisecondsOf(instant));
        case INTERVAL:
            return writeInterval;
        default:
            return null;
    }
}
