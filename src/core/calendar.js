// This file is part of Tallykeet
// src/core/calendar.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Computes with dates, times of day, and timestamps as whole numbers, and reads and writes them as text.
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

// A date is a count of days since 1970-01-01, and a time is a count of microseconds, as
// decision 0001 fixes. The calendar is the Gregorian calendar for every year, as ISO 8601
// and the SQL standard rule. Nothing here knows a time zone.
//
// Math.floor of a stored count divided by the microseconds of a second or of a day is exact
// for every count that the engine stores, because both units are multiples of 64 and the
// largest counts stand 32 apart. A millisecond is no such unit, so the day is split off
// before a count is divided into milliseconds.

export const MICROS_PER_SECOND = 1000000;
export const MICROS_PER_DAY = 86400000000;
export const SECONDS_PER_DAY = 86400;
const MICROS_PER_MILLISECOND = 1000;
const MILLISECONDS_PER_DAY = 86400000;

// The first and the last year that a date can have when it enters the engine.
export const MIN_YEAR = 1;
export const MAX_YEAR = 9999;

const CODE_ZERO = 48;
const CODE_SPACE = 32;
const CODE_HYPHEN = 45;
const CODE_PLUS = 43;
const CODE_COLON = 58;
const CODE_PERIOD = 46;
const CODE_LETTER_T = 84;
const CODE_LETTER_Z = 90;

// Digits after the decimal point of a second that a time can hold.
const FRACTION_DIGITS = 6;

/**
 * @param {number} year
 * @returns {boolean}
 */
function isLeapYear(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/**
 * @param {number} year
 * @param {number} month From 1 to 12.
 * @returns {number}
 */
export function daysInMonth(year, month) {
    return month === 2 ? (isLeapYear(year) ? 29 : 28) : month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/**
 * Counts the days from 1970-01-01 to a date.
 * @param {number} year
 * @param {number} month From 1 to 12.
 * @param {number} day
 * @returns {number} Below zero for an earlier date.
 */
export function daysOf(year, month, day) {
    // The year is counted from March, so that the leap day is the last day of a year.
    const shiftedYear = month > 2 ? year : year - 1;
    const era = Math.floor(shiftedYear / 400);
    const yearOfEra = shiftedYear - era * 400;
    const dayOfYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
    const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
    // 719468 days lie between 0000-03-01 and 1970-01-01, and an era of 400 years has 146097 days.
    return era * 146097 + dayOfEra - 719468;
}

/**
 * Splits a count of days into a year, a month, and a day.
 * @param {number} days
 * @returns {{year: number, month: number, day: number}}
 */
export function dateOf(days) {
    const shifted = days + 719468;
    const era = Math.floor(shifted / 146097);
    const dayOfEra = shifted - era * 146097;
    const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365);
    const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
    const monthFromMarch = Math.floor((5 * dayOfYear + 2) / 153);
    const month = monthFromMarch < 10 ? monthFromMarch + 3 : monthFromMarch - 9;
    return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day: dayOfYear - Math.floor((153 * monthFromMarch + 2) / 5) + 1 };
}

/**
 * Says whether a count of microseconds stays exact when a time zone moves it. The engine stores a timestamp or an
 * instant only when it does, so that no conversion between the two ever loses a digit.
 * @param {number} micros
 * @returns {boolean} False when a value less than one day away would need more digits than a number has.
 */
export function staysExact(micros) {
    return micros + MICROS_PER_DAY - MICROS_PER_DAY === micros && micros - MICROS_PER_DAY + MICROS_PER_DAY === micros;
}

/**
 * Joins a date and a time of day.
 * @param {number} days
 * @param {number} micros Whole microseconds since midnight, below one day.
 * @returns {number|undefined} Microseconds since 1970-01-01, or undefined when a number cannot hold them exactly.
 */
export function joinDateAndTime(days, micros) {
    // The start of a day is a multiple of 8192, so it is exact for every year. The time can lose
    // its last digits far from 1970: every microsecond is exact from 1685 to 2255 only.
    const midnight = days * MICROS_PER_DAY;
    const joined = midnight + micros;
    return joined - midnight === micros && staysExact(joined) ? joined : undefined;
}

/* ### Reading text ### */

/**
 * Reads a run of digits of a fixed length.
 * @param {string} text
 * @param {number} start
 * @param {number} count
 * @returns {number} The number, or -1 when a character is not a digit.
 */
function digits(text, start, count) {
    let value = 0;
    for (let index = start; index < start + count; index += 1) {
        const digit = text.charCodeAt(index) - CODE_ZERO;
        // The comparison is false for the NaN that stands for a character past the end.
        if (!(digit >= 0 && digit <= 9)) {
            return -1;
        }
        value = value * 10 + digit;
    }
    return value;
}

/**
 * Reads a date in the form YYYY-MM-DD at a place in a text.
 * @param {string} text
 * @param {number} start
 * @returns {number|undefined} The count of days, or undefined when no valid date stands there.
 */
function dateAt(text, start) {
    const year = digits(text, start, 4);
    const month = digits(text, start + 5, 2);
    const day = digits(text, start + 8, 2);
    if (text.charCodeAt(start + 4) !== CODE_HYPHEN || text.charCodeAt(start + 7) !== CODE_HYPHEN ||
        year < MIN_YEAR || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
        return undefined;
    }
    return daysOf(year, month, day);
}

/**
 * Reads a time in the form HH:MM, HH:MM:SS, or HH:MM:SS.ffffff at a place in a text.
 * @param {string} text
 * @param {number} start
 * @returns {{micros: number, end: number}|undefined} The microseconds since midnight and the place after the
 *     time, or undefined when no valid time stands there or a digit past the microseconds is not zero.
 */
function timeAt(text, start) {
    const hour = digits(text, start, 2);
    const minute = digits(text, start + 3, 2);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || text.charCodeAt(start + 2) !== CODE_COLON) {
        return undefined;
    }
    let end = start + 5;
    let second = 0;
    let fraction = 0;
    if (text.charCodeAt(end) === CODE_COLON) {
        second = digits(text, end + 1, 2);
        if (second < 0 || second > 59) {
            return undefined;
        }
        end += 3;
        if (text.charCodeAt(end) === CODE_PERIOD) {
            end += 1;
            const firstDigit = end;
            for (let digit = digits(text, end, 1); digit >= 0; digit = digits(text, end, 1)) {
                if (end - firstDigit < FRACTION_DIGITS) {
                    fraction = fraction * 10 + digit;
                } else if (digit !== 0) {
                    return undefined;
                }
                end += 1;
            }
            if (end === firstDigit) {
                return undefined;
            }
            for (let place = end - firstDigit; place < FRACTION_DIGITS; place += 1) {
                fraction *= 10;
            }
        }
    }
    return { micros: ((hour * 60 + minute) * 60 + second) * MICROS_PER_SECOND + fraction, end };
}

/**
 * Reads an offset from UTC at a place in a text: Z, +HH, +HHMM, +HH:MM, or +HH:MM:SS, or the same with a minus sign.
 * The form with seconds is the one that writeOffset gives for the local mean time of an early year.
 * @param {string} text
 * @param {number} start
 * @returns {{micros: number, end: number}|undefined}
 */
function offsetAt(text, start) {
    const sign = text.charCodeAt(start);
    if (sign === CODE_LETTER_Z) {
        return { micros: 0, end: start + 1 };
    }
    const hours = digits(text, start + 1, 2);
    if ((sign !== CODE_PLUS && sign !== CODE_HYPHEN) || hours < 0 || hours > 15) {
        return undefined;
    }
    let end = start + 3;
    let minutes = 0;
    let seconds = 0;
    const colon = text.charCodeAt(end) === CODE_COLON;
    if (colon || digits(text, end, 1) >= 0) {
        minutes = digits(text, colon ? end + 1 : end, 2);
        if (minutes < 0 || minutes > 59) {
            return undefined;
        }
        end += colon ? 3 : 2;
        if (colon && text.charCodeAt(end) === CODE_COLON) {
            seconds = digits(text, end + 1, 2);
            if (seconds < 0 || seconds > 59) {
                return undefined;
            }
            end += 3;
        }
    }
    return { micros: (sign === CODE_PLUS ? 1 : -1) * ((hours * 60 + minutes) * 60 + seconds) * MICROS_PER_SECOND, end };
}

/**
 * Removes the spaces at both ends of a text, as the SQL standard does before it reads a date or a time.
 * @param {string} text
 * @returns {string} The text itself when it has no such space.
 */
export function withoutSpaces(text) {
    let start = 0;
    let end = text.length;
    while (start < end && text.charCodeAt(start) === CODE_SPACE) {
        start += 1;
    }
    while (end > start && text.charCodeAt(end - 1) === CODE_SPACE) {
        end -= 1;
    }
    return start === 0 && end === text.length ? text : text.slice(start, end);
}

/**
 * Reads a text in the form YYYY-MM-DD.
 * @param {string} written
 * @returns {number|undefined} The count of days, or undefined when the text is not a valid date and nothing else.
 */
export function readDate(written) {
    const text = withoutSpaces(written);
    return text.length === 10 ? dateAt(text, 0) : undefined;
}

/**
 * Reads a text in the form HH:MM, HH:MM:SS, or HH:MM:SS.ffffff.
 * @param {string} written
 * @returns {number|undefined} Microseconds since midnight, or undefined when the text is not a valid time and nothing else.
 */
export function readTime(written) {
    const text = withoutSpaces(written);
    const time = timeAt(text, 0);
    return time !== undefined && time.end === text.length ? time.micros : undefined;
}

/**
 * Reads a date that a time of day and an offset from UTC can follow.
 * @param {string} written A date, then a space or a "T" and a time, then an offset. The time and the offset are optional.
 * @returns {{days: number, micros: number, offset: number|undefined}|undefined} The date, the time of day in
 *     microseconds, and the offset in microseconds when the text has one, or undefined when the text has another form.
 */
export function readDateAndTime(written) {
    const text = withoutSpaces(written);
    const days = dateAt(text, 0);
    if (days === undefined || text.length === 10) {
        return days === undefined ? undefined : { days, micros: 0, offset: undefined };
    }
    const separator = text.charCodeAt(10);
    const time = separator === CODE_SPACE || separator === CODE_LETTER_T ? timeAt(text, 11) : undefined;
    if (time === undefined || time.end === text.length) {
        return time === undefined ? undefined : { days, micros: time.micros, offset: undefined };
    }
    const offset = offsetAt(text, text.charCodeAt(time.end) === CODE_SPACE ? time.end + 1 : time.end);
    return offset !== undefined && offset.end === text.length ? { days, micros: time.micros, offset: offset.micros } : undefined;
}

/* ### Writing text ### */

/**
 * @param {number} value A whole number that is not negative.
 * @param {number} length The least number of digits.
 * @returns {string}
 */
function padded(value, length) {
    return String(value).padStart(length, '0');
}

/**
 * @param {number} days
 * @returns {string} The date as YYYY-MM-DD.
 */
export function writeDate(days) {
    const { year, month, day } = dateOf(days);
    return `${padded(year, 4)}-${padded(month, 2)}-${padded(day, 2)}`;
}

/**
 * @param {number} micros Microseconds since midnight.
 * @returns {string} The time as HH:MM:SS, with the fraction of the second when it is not zero.
 */
export function writeTime(micros) {
    const seconds = Math.floor(micros / MICROS_PER_SECOND);
    const fraction = micros - seconds * MICROS_PER_SECOND;
    const clock = `${padded(Math.floor(seconds / 3600), 2)}:${padded(Math.floor(seconds / 60) % 60, 2)}:${padded(seconds % 60, 2)}`;
    return fraction === 0 ? clock : `${clock}.${padded(fraction, FRACTION_DIGITS).replace(/0+$/, '')}`;
}

/**
 * @param {number} micros Microseconds since 1970-01-01.
 * @returns {string} The timestamp as YYYY-MM-DD HH:MM:SS, with the fraction of the second when it is not zero.
 */
export function writeTimestamp(micros) {
    const days = Math.floor(micros / MICROS_PER_DAY);
    return `${writeDate(days)} ${writeTime(micros - days * MICROS_PER_DAY)}`;
}

/**
 * @param {number} seconds An offset from UTC.
 * @returns {string} The offset as +HH:MM. An offset of local mean time also has seconds.
 */
export function writeOffset(seconds) {
    const size = Math.abs(seconds);
    const rest = size % 60;
    return `${seconds < 0 ? '-' : '+'}${padded(Math.floor(size / 3600), 2)}:${padded(Math.floor(size / 60) % 60, 2)}${rest === 0 ? '' : `:${padded(rest, 2)}`}`;
}

/* ### JavaScript dates ### */

/**
 * Reads the instant that a JavaScript Date holds. It works for a Date of another frame, and it runs no code of the
 * object, because it uses the method of the Date class and not a method of the object.
 * @param {object} value Any object.
 * @returns {number|null|undefined} Microseconds since 1970-01-01 UTC, null for a Date that the engine cannot store,
 *     or undefined for an object that is not a Date. UNSTORABLE_DATE says which dates the engine cannot store.
 */
export function microsOfDate(value) {
    /** @type {number} */
    let milliseconds;
    try {
        milliseconds = Date.prototype.getTime.call(value);
    } catch (error) {
        // The platform throws a TypeError for every object that is not a Date, and the object plays no part in it.
        return undefined;
    }
    return microsOfMilliseconds(milliseconds);
}

/**
 * @param {number} milliseconds Milliseconds since 1970-01-01 UTC. A fraction of a microsecond is cut off.
 * @returns {number|null} The microseconds, or null for a number that is not finite, that lies outside the years 1 to
 *     9999, or whose microseconds a number cannot hold exactly.
 */
export function microsOfMilliseconds(milliseconds) {
    const days = Math.floor(milliseconds / MILLISECONDS_PER_DAY);
    if (!(days >= FIRST_DAY && days < END_DAY)) {
        return null;
    }
    // The day is split off first, because the product of a large count and 1000 can round.
    return joinDateAndTime(days, Math.floor((milliseconds - days * MILLISECONDS_PER_DAY) * MICROS_PER_MILLISECOND)) ?? null;
}

// The dates that microsOfDate refuses, as an error message names them. Every millisecond is exact until the year 4253.
export const UNSTORABLE_DATE = 'that is not valid, lies outside the years 1 to 9999, or lies after the year 4253 and has milliseconds that the engine cannot keep exactly';

/**
 * @param {number} micros
 * @returns {number} Whole milliseconds since 1970-01-01, rounded down.
 */
export function millisecondsOf(micros) {
    const days = Math.floor(micros / MICROS_PER_DAY);
    return days * MILLISECONDS_PER_DAY + Math.floor((micros - days * MICROS_PER_DAY) / MICROS_PER_MILLISECOND);
}

// The first day that a value can have, and the day after the last one.
export const FIRST_DAY = daysOf(MIN_YEAR, 1, 1);
export const END_DAY = daysOf(MAX_YEAR + 1, 1, 1);
