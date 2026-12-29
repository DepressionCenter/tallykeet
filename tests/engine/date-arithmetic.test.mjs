// This file is part of Tallykeet
// tests/engine/date-arithmetic.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Tests intervals, adding to dates, counting between dates, and cutting a date to the start of a unit.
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

// The file tests/fixtures/date-arithmetic.json holds the answers of PostgreSQL. The tests here cover
// the examples of the SQL Server manual, the engine's own rules, which decision 0014 states, and the values at
// which a rule changes.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Database, ERROR_CODES, TallykeetError } from '../../src/index.js';

const DETROIT = 'America/Detroit';

/**
 * Runs a statement without a table and returns its only value.
 * @param {string} expression
 * @param {import('../../src/database.js').DatabaseOptions} [options]
 * @param {Array<unknown>} [params]
 * @returns {any}
 */
const valueOf = (expression, options, params) => new Database(options).querySync(`SELECT ${expression} AS v`, params).toRows()[0].v;

/**
 * Checks that an expression ends with an error of the engine.
 * @param {string} expression
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} pattern What the message has to say.
 * @param {RegExp} [suggestion] What the suggestion has to say.
 */
function failure(expression, definition, pattern, suggestion) {
    assert.throws(() => valueOf(expression), (error) => {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, definition.code, `${expression}: ${error.message}`);
        assert.match(error.message, pattern);
        if (suggestion !== undefined) {
            assert.match(String(error.suggestion), suggestion);
        }
        return true;
    }, expression);
}

test('an interval is written with a unit after the text, with units in the text, or with a plain number', () => {
    for (const interval of ["'36' HOUR", "'36 hours'", '36 HOURS', "'1 day 12 hours'", "' 2160  minutes '", "'129600' SECOND"]) {
        assert.equal(valueOf(`TIMESTAMP '2026-12-31 00:00' + INTERVAL ${interval}`), '2027-01-01 12:00:00', interval);
    }
    assert.equal(valueOf("TIMESTAMP '2026-12-31 00:00' + INTERVAL '1.5' HOUR"), '2026-12-31 01:30:00');
    assert.equal(valueOf("TIMESTAMP '2026-12-31 00:00' - INTERVAL '0.000001' SECOND"), '2026-12-30 23:59:59.999999');
    assert.equal(valueOf("TIMESTAMP '2026-12-31 00:00' + INTERVAL '-3' MONTH"), '2026-09-30 00:00:00');
    assert.equal(valueOf("DATE '2026-12-31' + INTERVAL '1 quarter -1 month 2 weeks'"), '2027-03-14');
    for (const interval of ["'1.5' MONTH", "'1.5' DAY", "'north'", "'1'", "''", "'1 day' HOUR", "'1 day 2' HOUR", "'1 fortnight'", "'0.0000001' SECOND", "'99999999999999999' YEAR"]) {
        failure(`DATE '2026-12-31' + INTERVAL ${interval}`, ERROR_CODES.INVALID_CAST, /^The text after INTERVAL cannot be read as an interval\.$/);
    }
    // The word stays usable as a name.
    const database = new Database();
    database.register('t', [{ interval: 1 }]);
    assert.deepEqual(database.querySync('SELECT interval FROM t').toRows(), [{ interval: 1 }]);
});

test('a date stays a date until hours are added, and a day that a month does not have becomes its last day', () => {
    const typeOf = (/** @type {string} */ expression) => new Database().querySync(`DESCRIBE SELECT ${expression} AS v`).toRows()[0].type;
    assert.equal(typeOf("DATE '2026-01-31' + INTERVAL '1' MONTH"), 'DATE');
    assert.equal(typeOf("DATE '2026-01-31' + INTERVAL '1' HOUR"), 'TIMESTAMP');
    assert.equal(typeOf("DATE '2026-01-31' + INTERVAL '0' HOUR"), 'TIMESTAMP');
    assert.equal(typeOf("DATE '2026-01-31' + INTERVAL '1 hour -1 hour'"), 'TIMESTAMP');
    assert.equal(typeOf("DATEADD(DAY, 1, DATE '2026-01-31')"), 'DATE');
    assert.equal(typeOf("DATEADD(HOUR, 1, DATE '2026-01-31')"), 'TIMESTAMP');
    assert.equal(typeOf("DATE '2026-01-31' + 1"), 'DATE');
    assert.equal(typeOf("DATE '2026-01-31' - DATE '2026-01-01'"), 'INTEGER');
    assert.equal(typeOf("DATE_TRUNC('hour', DATE '2026-01-31')"), 'DATE');
    assert.equal(valueOf("DATEADD(HOUR, 25, DATE '2026-01-31')"), '2026-02-01 01:00:00');
    assert.equal(valueOf("DATEADD('months', -1, DATE '2024-03-31')"), '2024-02-29');
    assert.equal(valueOf("DATEADD(quarter, 1, TIMESTAMP '2026-11-30 10:00')"), '2027-02-28 10:00:00');
    assert.equal(valueOf("2 + DATE '2026-12-31'"), '2027-01-02');
    assert.equal(valueOf("DATE '2026-12-31' - '2026-12-01'"), 30);
    assert.equal(valueOf('DATEADD(DAY, ?, CAST(? AS DATE))', undefined, [7, '2026-12-31']), '2027-01-07');
});

test('a day added to an instant keeps the local time, and hours are elapsed time', () => {
    const options = { timeZone: DETROIT };
    const at = (/** @type {string} */ text) => new Date(text);
    // PostgreSQL 16 gives the same instants.
    assert.deepEqual(valueOf("TIMESTAMPTZ '2026-03-07 02:30:00' + INTERVAL '1' DAY", options), at('2026-03-08T07:30:00Z'));
    assert.deepEqual(valueOf("TIMESTAMPTZ '2026-10-31 01:30:00' + INTERVAL '1' DAY", options), at('2026-11-01T06:30:00Z'));
    assert.deepEqual(valueOf("TIMESTAMPTZ '2026-10-31 01:30:00' + INTERVAL '1 day 1 hour'", options), at('2026-11-01T07:30:00Z'));
    assert.deepEqual(valueOf("TIMESTAMPTZ '2026-10-31 01:30:00' + INTERVAL '24' HOUR", options), at('2026-11-01T05:30:00Z'));
    // A zone with an offset of half an hour has its own full hours.
    assert.deepEqual(valueOf("DATE_TRUNC('hour', TIMESTAMPTZ '2026-11-01 05:45:00Z')", { timeZone: 'Asia/Kolkata' }), at('2026-11-01T05:30:00Z'));
    // Forty minutes that pass one full hour count as one hour, although the clock then shows an earlier time.
    assert.equal(valueOf("DATEDIFF(HOUR, TIMESTAMPTZ '2026-11-01 05:30:00Z', TIMESTAMPTZ '2026-11-01 06:10:00Z')", options), 1);
    // The clocks on Lord Howe Island go back by half an hour between these two instants. The order of the values only decides the sign.
    const [before, after] = ["TIMESTAMPTZ '2026-04-04 14:45:00Z'", "TIMESTAMPTZ '2026-04-04 15:15:00Z'"];
    assert.equal(valueOf(`DATEDIFF(HOUR, ${before}, ${after})`, { timeZone: 'Australia/Lord_Howe' }), 1);
    assert.equal(valueOf(`DATEDIFF(HOUR, ${after}, ${before})`, { timeZone: 'Australia/Lord_Howe' }), -1);
    // From 10:50 to 11:10 in Kolkata, a full hour of the local clock passes, and no full hour in UTC does.
    assert.equal(valueOf("DATEDIFF(HOUR, TIMESTAMPTZ '2026-11-01 05:20:00Z', TIMESTAMPTZ '2026-11-01 05:40:00Z')", { timeZone: 'Asia/Kolkata' }), 1);
    assert.equal(valueOf("DATEDIFF(DAY, TIMESTAMPTZ '2026-12-28 04:59:00Z', TIMESTAMPTZ '2026-12-28 05:00:00Z')", options), 1);
    assert.equal(valueOf("DATEDIFF(DAY, TIMESTAMPTZ '2026-12-28 04:59:00Z', TIMESTAMPTZ '2026-12-28 05:00:00Z')"), 0);
});

test('a week starts on the day of the calendar settings, and an ISO week always starts on Monday', () => {
    // The first days of the weeks around Sunday 2026-12-27 come from a calendar. The database counts weeks from Sunday unless the host says otherwise.
    /** @type {Array<[string, string, string]>} */
    const cases = [['sunday', '2026-12-27', '2026-12-20'], ['monday', '2026-12-21', '2026-12-14'], ['saturday', '2026-12-26', '2026-12-19'], ['wednesday', '2026-12-23', '2026-12-16']];
    for (const [weekStart, sunday, before] of cases) {
        const options = { calendars: { weekStart } };
        assert.equal(valueOf("DATE_TRUNC(WEEK, DATE '2026-12-27')", options), sunday, weekStart);
        assert.equal(valueOf(`DATE_TRUNC(WEEK, DATE '${sunday}')`, options), sunday, weekStart);
        assert.equal(valueOf(`DATE_TRUNC(WEEK, DATE '${sunday}' - 1)`, options), before, weekStart);
        assert.equal(valueOf(`DATEDIFF(WEEK, DATE '${sunday}' - 1, DATE '${sunday}')`, options), 1, weekStart);
        assert.equal(valueOf(`DATEDIFF(WEEK, DATE '${sunday}', DATE '${sunday}' + 6)`, options), 0, weekStart);
        assert.equal(valueOf("DATE_TRUNC(ISO_WEEK, TIMESTAMP '2026-12-27 10:00')", options), '2026-12-21 00:00:00', weekStart);
    }
    assert.equal(valueOf("DATE_TRUNC(WEEK, DATE '2026-12-27')"), '2026-12-27');
    // A count of weeks is a whole number for each distance, also where a division by 7 has to round.
    const database = new Database();
    database.register('days', Array.from({ length: 4000 }, (_, index) => ({ n: index * 211 - 400000 })));
    for (const unit of ['WEEK', 'ISO_WEEK']) {
        const rows = database.querySync(`SELECT n, DATEDIFF(${unit}, DATE '2026-12-28', DATE '2026-12-28' + n) AS weeks FROM days`).toRows();
        // Monday 2026-12-28 is one day after a Sunday.
        const shift = unit === 'WEEK' ? 1 : 0;
        assert.deepEqual(rows, rows.map(({ n }) => ({ n, weeks: Math.floor((Number(n) + shift) / 7) })), unit);
    }
    // The first week of the calendar would start before it.
    failure("DATE_TRUNC(WEEK, DATE '0001-01-01')", ERROR_CODES.NUMERIC_OVERFLOW, /outside the years 1 to 9999/);
});

test('DATEDIFF gives the answers in the manual of SQL Server', () => {
    // The page is https://learn.microsoft.com/en-us/sql/t-sql/functions/datediff-transact-sql. Its two times are 0.0000001
    // seconds apart. The engine keeps six digits after the second, so the first time here has the last of them.
    const values = "TIMESTAMP '2005-12-31 23:59:59.999999', TIMESTAMP '2006-01-01 00:00:00'";
    for (const unit of ['YEAR', 'QUARTER', 'MONTH', 'DAY', 'WEEK', 'HOUR', 'MINUTE', 'SECOND', 'MILLISECOND', 'MICROSECOND']) {
        assert.equal(valueOf(`DATEDIFF(${unit}, ${values})`), 1, unit);
    }
    assert.equal(valueOf("DATEDIFF(day, DATE '2036-03-01', DATE '2036-02-28')"), -2);
    assert.equal(valueOf("DATEDIFF(day, TIMESTAMP '2007-05-06 12:10:09', TIMESTAMP '2007-05-07 12:10:09')"), 1);
});

test('DATEDIFF counts boundaries, and TIME_BETWEEN gives elapsed time', () => {
    const start = "TIMESTAMP '2025-12-31 23:59'";
    const end = "TIMESTAMP '2026-01-01 00:01'";
    // Acceptance example N08 of the specification.
    assert.deepEqual(['DAY', 'YEAR', 'HOUR'].map((unit) => valueOf(`DATEDIFF(${unit}, ${start}, ${end})`)), [1, 1, 1]);
    assert.equal(valueOf(`TIME_BETWEEN(MINUTE, ${start}, ${end})`), 2);
    assert.equal(valueOf(`TIME_BETWEEN(DAY, ${end}, ${start})`), -2 / 1440);
    assert.equal(valueOf("TIME_BETWEEN(WEEK, DATE '2026-01-01', '2026-01-08')"), 1);
    assert.equal(valueOf("TIME_BETWEEN(HOUR, TIMESTAMPTZ '2026-03-08 00:00:00', TIMESTAMPTZ '2026-03-09 00:00:00')", { timeZone: DETROIT }), 23);
    assert.equal(valueOf("DATE_DIFF('day', DATE '2026-01-01', TIMESTAMP '2026-01-03 23:00')"), 2);
    assert.equal(valueOf("DATEDIFF(MICROSECOND, TIMESTAMP '2026-01-01', TIMESTAMP '2026-01-01 00:00:00.000007')"), 7);
    failure("DATEDIFF(MICROSECOND, DATE '0001-01-01', DATE '9999-12-31')", ERROR_CODES.NUMERIC_OVERFLOW, /too large for the type BIGINT/);
});

test('a unit of time starts at the same place for each value in it, also where the clocks change within an hour', () => {
    // The clocks on Lord Howe Island go back from 02:00 to 01:30, and forward from 02:00 to 02:30.
    const options = { timeZone: 'Australia/Lord_Howe' };
    const startOf = (/** @type {string} */ instant) => valueOf(`DATE_TRUNC(HOUR, TIMESTAMPTZ '${instant}')`, options).toISOString();
    for (const instant of ['2026-04-04 14:00:00Z', '2026-04-04 14:45:00Z', '2026-04-04 15:00:00Z', '2026-04-04 15:15:00Z', '2026-04-04 15:29:59Z']) {
        assert.equal(startOf(instant), '2026-04-04T14:00:00.000Z', instant);
    }
    assert.equal(startOf('2026-04-04 15:30:00Z'), '2026-04-04T15:30:00.000Z');
    for (const instant of ['2026-10-03 15:30:00Z', '2026-10-03 15:59:59Z']) {
        assert.equal(startOf(instant), '2026-10-03T15:30:00.000Z', instant);
    }
    assert.equal(startOf('2026-10-03 15:29:59Z'), '2026-10-03T14:30:00.000Z');
    // The clocks on the Chatham Islands go from 02:45 to 03:45, so the fourth hour of that day has 15 minutes.
    const chatham = { timeZone: 'Pacific/Chatham' };
    for (const [instant, start] of [['13:59:59', '13:15:00'], ['14:00:00', '14:00:00'], ['14:14:59', '14:00:00'], ['14:15:00', '14:15:00']]) {
        assert.equal(valueOf(`DATE_TRUNC(HOUR, TIMESTAMPTZ '2026-09-26 ${instant}Z')`, chatham).toISOString(), `2026-09-26T${start}.000Z`, instant);
    }
    // In Toronto, the clocks went from 23:30 to 00:30 on 1919-03-30, so the next day started at 00:30.
    assert.equal(valueOf("DATE_TRUNC(DAY, TIMESTAMPTZ '1919-03-31 04:45:00Z')", { timeZone: 'America/Toronto' }).toISOString(), '1919-03-31T04:30:00.000Z');
    // In Havana, the clocks showed the hour from 00:00 to 01:00 twice on 2020-11-01. The day and the month start at the first midnight.
    for (const unit of ['DAY', 'MONTH']) {
        for (const instant of ['04:00:00', '04:30:00', '05:30:00', '12:00:00']) {
            assert.equal(valueOf(`DATE_TRUNC(${unit}, TIMESTAMPTZ '2020-11-01 ${instant}Z')`, { timeZone: 'America/Havana' }).toISOString(), '2020-11-01T04:00:00.000Z', `${unit} ${instant}`);
        }
    }
    // The half hour that the clocks show twice keeps its minutes apart.
    assert.equal(valueOf("DATEDIFF(MINUTE, DATE_TRUNC(MINUTE, TIMESTAMPTZ '2026-04-04 14:45:30Z'), DATE_TRUNC(MINUTE, TIMESTAMPTZ '2026-04-04 15:15:30Z'))", options), 30);
});

test('a time just before the start of a unit far from 1970 is not taken for the start', () => {
    assert.equal(valueOf("DATEDIFF(MILLISECOND, TIMESTAMP '9999-01-01', TIMESTAMP '9999-01-01 00:00:00.000992')"), 0);
    assert.equal(valueOf("DATE_TRUNC(MILLISECOND, TIMESTAMP '9999-01-01 00:00:00.000992')"), '9999-01-01 00:00:00');
    assert.equal(valueOf("DATE_TRUNC(SECOND, TIMESTAMP '9999-12-31 23:59:59.999968')"), '9999-12-31 23:59:59');
    assert.equal(valueOf("DATE_TRUNC(MILLISECOND, TIMESTAMP '1969-12-31 23:59:59.999999')"), '1969-12-31 23:59:59.999');
    // The start of this millisecond, .001, has no exact number so far from 1970.
    failure("DATE_TRUNC(MILLISECOND, TIMESTAMP '9999-01-01 00:00:00.001024')", ERROR_CODES.NUMERIC_OVERFLOW, /cannot keep it exactly/);
    failure("DATE_TRUNC(MILLISECOND, TIMESTAMPTZ '9999-01-01 00:00:00.001024Z')", ERROR_CODES.NUMERIC_OVERFLOW, /cannot keep it exactly/);
    // The local day starts before the year 1 of UTC.
    assert.throws(() => valueOf("DATE_TRUNC(DAY, TIMESTAMPTZ '0001-01-01 00:00:00Z')", { timeZone: 'Asia/Kolkata' }),
        (error) => error instanceof TallykeetError && error.code === ERROR_CODES.NUMERIC_OVERFLOW.code);
});

test('YESTERDAY and TOMORROW are the neighbors of the local day', () => {
    const options = { timeZone: DETROIT, clock: { now: () => Date.UTC(2026, 11, 28, 3) } };
    assert.equal(valueOf("CAST(YESTERDAY() AS TEXT) || ' ' || CAST(TODAY() AS TEXT) || ' ' || CAST(TOMORROW() AS TEXT)", options), '2026-12-26 2026-12-27 2026-12-28');
    assert.equal(valueOf("TODAY() - INTERVAL '1' YEAR", options), '2025-12-27');
    // The calendar has no day after 9999-12-31, and none before 0001-01-01.
    for (const [expression, now, settings] of /** @type {Array<[string, string, object]>} */ ([
        ['TOMORROW()', '9999-12-31T12:00:00Z', {}], ['YESTERDAY()', '0001-01-01T12:00:00Z', {}], ['EOMONTH(NOW())', '9999-12-31T23:00:00Z', { timeZone: 'Pacific/Auckland' }]])) {
        assert.throws(() => valueOf(expression, { ...settings, clock: { now: () => Date.parse(now) } }),
            (error) => error instanceof TallykeetError && error.code === ERROR_CODES.NUMERIC_OVERFLOW.code, expression);
    }
});

test('NULL in any place gives NULL', () => {
    for (const expression of ["DATEADD(DAY, NULL, DATE '2026-01-01')", 'DATEADD(DAY, 1, NULL)', "DATE '2026-01-01' + NULL", "NULL + INTERVAL '1' DAY", "DATEDIFF(DAY, NULL, DATE '2026-01-01')",
        'DATEDIFF(DAY, NULL, NULL)', "TIME_BETWEEN(DAY, DATE '2026-01-01', CAST(NULL AS DATE))", 'DATE_TRUNC(DAY, NULL)', 'EOMONTH(CAST(NULL AS DATE))', "DATE '2026-01-01' - CAST(NULL AS DATE)"]) {
        assert.equal(valueOf(expression), null, expression);
    }
});

test('a date outside the calendar and a digit that would be lost are errors and never another date', () => {
    for (const expression of ["DATE '9999-12-31' + 1", "DATE '0001-01-01' - 1", "DATE '9999-12-01' + INTERVAL '1' MONTH", "DATEADD(YEAR, 9007199254740991, DATE '2026-01-01')", "DATEADD(YEAR, -9007199254740991, DATE '2026-01-01')",
        "DATEADD(DAY, 9007199254740991, DATE '2026-01-01')", "TIMESTAMP '9999-12-31 23:00' + INTERVAL '1' HOUR", "TIMESTAMPTZ '0001-01-01 00:00:00Z' - INTERVAL '1' SECOND",
        "TIMESTAMP '2026-01-01 00:00:00.000001' + INTERVAL '300' YEAR", "TIMESTAMP '9999-01-01' + INTERVAL '1' MICROSECOND", "DATEADD(MILLISECOND, 80000000000001, TIMESTAMP '2026-01-01')"]) {
        failure(expression, ERROR_CODES.NUMERIC_OVERFLOW, /^The result of a date calculation lies outside the years 1 to 9999, or the engine cannot keep it exactly\.$/);
    }
    assert.equal(valueOf("DATE '9999-12-30' + 1"), '9999-12-31');
    assert.equal(valueOf("DATEADD(MILLISECOND, 1, TIMESTAMP '4000-01-01')"), '4000-01-01 00:00:00.001');
});

test('a wrong use says what to write in its place', () => {
    const { INVALID_CAST, NOT_IMPLEMENTED, PARSE_ERROR, TYPE_MISMATCH, UNKNOWN_COLUMN } = ERROR_CODES;
    failure("DATEDIFF(DATE '2026-01-02', DATE '2026-01-01')", TYPE_MISMATCH, /DATEDIFF needs 3 values/, /DATEDIFF\(unit, start, end\)/);
    failure("DATEDIFF(fortnight, DATE '2026-01-02', DATE '2026-01-01')", TYPE_MISMATCH, /has to name a unit of dates/, /one of these units: YEAR/);
    failure("DATEDIFF(1, DATE '2026-01-02', DATE '2026-01-01')", TYPE_MISMATCH, /has to name a unit of dates/);
    failure("DATEDIFF(DAY, '2026-01-02', '2026-01-01')", TYPE_MISMATCH, /needs a date or a timestamp, and it was given a value of the type TEXT/, /CAST/);
    failure("DATEADD(DAY, 1.5e0, DATE '2026-01-02')", TYPE_MISMATCH, /needs a whole number as its second value/);
    failure("DATEADD(DAY, 1, TIME '10:00')", TYPE_MISMATCH, /type TIME/);
    failure("TIME_BETWEEN(MONTH, DATE '2026-01-02', DATE '2026-01-01')", TYPE_MISMATCH, /its length changes/, /DATEDIFF/);
    failure("DATE_TRUNC('day')", TYPE_MISMATCH, /needs 2 values/);
    failure("TIMESTAMP '2026-01-02' + 1", TYPE_MISMATCH, /cannot combine values of the types TIMESTAMP and INTEGER/, /DATEADD/);
    failure("1 - DATE '2026-01-02'", TYPE_MISMATCH, /cannot combine/);
    failure("DATE '2026-01-02' + DATE '2026-01-02'", TYPE_MISMATCH, /cannot combine/);
    failure("DATE '2026-01-02' - 'north'", INVALID_CAST, /as the type DATE/);
    failure("NOW() - TIMESTAMP '2026-01-02'", NOT_IMPLEMENTED, /subtract two values unless both are dates/, /TIME_BETWEEN/);
    failure("INTERVAL '1' DAY - DATE '2026-01-02'", TYPE_MISMATCH, /can be subtracted from one/);
    failure("INTERVAL '1' DAY + INTERVAL '1' DAY", TYPE_MISMATCH, /can be added to a date or a time/);
    failure("INTERVAL '1' DAY", NOT_IMPLEMENTED, /use an interval other than/, /DATEADD/);
    failure("3 * INTERVAL '1' DAY", NOT_IMPLEMENTED, /use an interval other than/);
    failure("'2026-01-02' + INTERVAL '1' DAY", TYPE_MISMATCH, /type TEXT/, /CAST/);
    failure("TIME '10:00' + INTERVAL '1' HOUR", NOT_IMPLEMENTED, /add an interval to a TIME/);
    failure("DATE_PART('week', DATE '2026-01-02')", NOT_IMPLEMENTED, /a part other than YEAR/);
    failure('DATEDIFF(DAY, missing, missing)', UNKNOWN_COLUMN, /missing/);
    failure("DATEADD(DAY, 1, DATE '2026-01-02'", PARSE_ERROR, /./);
});

test('calls with different units are different expressions, and the same call is one expression', () => {
    const database = new Database();
    // Grain: one row for each visit.
    database.register('visits', [{ day: '2026-01-15' }, { day: '2026-01-20' }, { day: '2026-02-03' }]);
    assert.deepEqual(database.querySync(`SELECT DATE_TRUNC('month', CAST(day AS DATE)) AS month_start, COUNT(*) AS n
        FROM visits GROUP BY DATETRUNC(MONTH, day::DATE) ORDER BY month_start`).toRows(), [{ month_start: '2026-01-01', n: 2 }, { month_start: '2026-02-01', n: 1 }]);
    for (const [first, second] of [["DATE_TRUNC('month', day::DATE)", "DATE_TRUNC('year', day::DATE)"], ["day::DATE + INTERVAL '1' DAY", "day::DATE + INTERVAL '1' MONTH"], ['DATEADD(DAY, 1, day::DATE)', 'DATEADD(MONTH, 1, day::DATE)']]) {
        assert.throws(() => database.querySync(`SELECT ${second} AS v FROM visits GROUP BY ${first}`), (error) => error instanceof TallykeetError && /GROUP BY/.test(`${error.message}${error.suggestion}`), first);
    }
});
