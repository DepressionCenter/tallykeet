// This file is part of Tallykeet
// tests/engine/dates.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Tests dates, times, timestamps, and instants: reading, converting, comparing, the clock, and the values that a host gives and gets.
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

// The file tests/fixtures/dates-and-times.json holds the answers of DuckDB. The tests here cover
// the engine's own rules, which decision 0013 states, and the ways in which data enters and leaves.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createTimeZone } from '../../src/core/time-zones.js';
import { ADDIN_INTERFACE_VERSION, Database, ERROR_CODES, TallykeetError } from '../../src/index.js';

const DETROIT = 'America/Detroit';

/**
 * Checks that a call ends with an error of the engine.
 * @param {() => unknown} call
 * @param {{code: string}} definition An entry of ERROR_CODES.
 * @param {RegExp} pattern What the message has to say.
 * @returns {TallykeetError}
 */
function failure(call, definition, pattern) {
    try {
        call();
    } catch (error) {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, definition.code, error.message);
        assert.match(error.message, pattern);
        return error;
    }
    throw new assert.AssertionError({ message: 'The call did not fail.' });
}

/**
 * Runs a statement without a table and returns its only value.
 * @param {string} expression
 * @param {import('../../src/database.js').DatabaseOptions} [options]
 * @returns {unknown}
 */
const valueOf = (expression, options) => new Database(options).querySync(`SELECT ${expression} AS v`).toRows()[0].v;

/* ### Reading text ### */

test('a text is read as a date or a time only in the forms of ISO 8601', () => {
    /** @type {Array<[string, string, unknown]>} */
    const cases = [
        ['DATE', '2026-12-31', '2026-12-31'], ['DATE', ' 2026-12-31  ', '2026-12-31'], ['DATE', '0001-01-01', '0001-01-01'], ['DATE', '9999-12-31', '9999-12-31'],
        ['DATE', '2026-12-31 10:00', '2026-12-31'],
        ...['', ' ', '2026-1-5', '12/31/2026', '2026-12-31x', '2026-00-10', '2026-04-31', '2100-02-29', '0000-01-01', '10000-01-01', '-2026-01-01', '2026-12-31T10:00:00Z', '\u0662026-01-01', 'today']
            .map((text) => /** @type {[string, string, unknown]} */ (['DATE', text, null])),
        ['TIME', '14:30', '14:30:00'], ['TIME', '14:30:05.250000', '14:30:05.25'], ['TIME', '00:00:00', '00:00:00'],
        ...['24:00', '14:60', '14:30:60', '1:30', '14:30:', '14:30:05.', '14:30 PM', '14:30:05Z', '2026-12-31 14:30'].map((text) => /** @type {[string, string, unknown]} */ (['TIME', text, null])),
        ['TIMESTAMP', '2026-12-31T14:30:05.123456', '2026-12-31 14:30:05.123456'], ['TIMESTAMP', '2026-12-31', '2026-12-31 00:00:00'],
        // Digits past the microseconds are read when they are zero, as .NET writes them. Any other digit would be lost.
        ['TIMESTAMP', '2026-12-31 14:30:05.1234560', '2026-12-31 14:30:05.123456'], ['TIMESTAMP', '2026-12-31 14:30:05.1234567', null],
        ['TIMESTAMP', '2026-12-31  14:30', null], ['TIMESTAMP', '2026-12-31t14:30', null], ['TIMESTAMP', '2026-12-31 14:30:05-05:00', null], ['TIMESTAMP', '2026-12-31 24:00:00', null],
        ['TIMESTAMP WITH TIME ZONE', '2026-12-31 14:30:05-05:00', '2026-12-31 19:30:05+00:00'], ['TIMESTAMP WITH TIME ZONE', '2026-12-31T14:30:05+0530', '2026-12-31 09:00:05+00:00'],
        ['TIMESTAMP WITH TIME ZONE', '2026-12-31 14:30:05 +01', '2026-12-31 13:30:05+00:00'], ['TIMESTAMP WITH TIME ZONE', '2026-12-31', '2026-12-31 00:00:00+00:00'],
        ...['2026-12-31Z', '2026-12-31 14:30+5', '2026-12-31 14:30+16:00', '2026-12-31 14:30+01:60', '2026-12-31 14:30+01:00:60', '2026-12-31 14:30+01:00:', '2026-12-31 14:30+0100:10', '2026-12-31 14:30 EST', '2026-12-31 14:30ZZ'].map((text) => /** @type {[string, string, unknown]} */ (['TIMESTAMP WITH TIME ZONE', text, null]))
    ];
    const database = new Database();
    for (const [type, text, expected] of cases) {
        assert.equal(database.querySync(`SELECT CAST(TRY_CAST(? AS ${type}) AS TEXT) AS v`, [text]).toRows()[0].v, expected, `${type} from ${JSON.stringify(text)}`);
    }
});

test('a timestamp that the engine cannot hold to the last digit is not read', () => {
    // A number holds every microsecond until 2255. After that it still holds whole seconds, so the last day of the calendar works.
    assert.equal(valueOf("CAST(TIMESTAMP '9999-12-31 23:59:59' AS TEXT)"), '9999-12-31 23:59:59');
    assert.equal(valueOf("TRY_CAST('2255-06-04 23:47:34.740991' AS TIMESTAMP)"), '2255-06-04 23:47:34.740991');
    // A value less than one day before that limit could pass it in another time zone, so it is not read either.
    assert.equal(valueOf("TRY_CAST('2255-06-05 23:47:34.740991' AS TIMESTAMP)"), null);
    assert.equal(valueOf("TRY_CAST('2255-06-05 23:47:34.740991-01' AS TIMESTAMP WITH TIME ZONE)"), null);
    assert.equal(valueOf("TRY_CAST('2255-06-04 23:47:34.740991-15:00' AS TIMESTAMP WITH TIME ZONE)"), null);
    // The last microsecond of a day belongs to that day, also where a number has no digit left to spare.
    for (const day of ['1700-02-28', '1969-12-31', '2199-12-31', '2255-06-03']) {
        assert.equal(valueOf(`CAST(CAST(TIMESTAMP '${day} 23:59:59.999999' AS DATE) AS TEXT) || ' ' || CAST(CAST(TIMESTAMP '${day} 23:59:59.999999' AS TIME) AS TEXT)`), `${day} 23:59:59.999999`);
    }
    assert.equal(valueOf("CAST(TIMESTAMP '9999-12-31 23:59:59' AS DATE)"), '9999-12-31');
    assert.equal(valueOf("TRY_CAST('2300-01-01 00:00:00.000001' AS TIMESTAMP)"), null);
    assert.equal(valueOf("TRY_CAST('1600-01-01 00:00:00.000001Z' AS TIMESTAMP WITH TIME ZONE)"), null);
});

test('no conversion between an instant and a local time loses a microsecond, wherever a number begins to round', () => {
    // The counts stand close to the powers of two at which a number holds one digit less. The expected text comes from exact whole numbers.
    const instants = [53, 54, 55, 56, 57].flatMap((power) => [-1, 1].flatMap((sign) => [-90000, -50000, -3600, -1, 0, 1, 3600, 50000, 90000].flatMap((seconds) =>
        [0n, 1n, 2n, 4n, 8n, 16n].map((micros) => BigInt(sign) * 2n ** BigInt(power) + BigInt(seconds) * 1000000n + micros))));
    const textOf = (/** @type {bigint} */ micros) => {
        const second = (micros - (((micros % 1000000n) + 1000000n) % 1000000n)) / 1000000n;
        const fraction = String(micros - second * 1000000n).padStart(6, '0').replace(/0+$/, '');
        return new Date(Number(second) * 1000).toISOString().slice(0, 19).replace('T', ' ') + (fraction === '' ? '' : `.${fraction}`);
    };
    const sql = 'SELECT TRY_CAST($1 AS TIMESTAMPTZ)::TIMESTAMP::TEXT AS there, TRY_CAST($1 AS TIMESTAMPTZ)::TIMESTAMP::TIMESTAMPTZ::TIMESTAMP::TEXT AS again, TRY_CAST($1 AS TIMESTAMPTZ) AS at';
    let read = 0;
    for (const timeZone of ['Asia/Tokyo', 'Etc/GMT+12', 'Pacific/Kiritimati']) {
        const database = new Database({ timeZone });
        const zone = createTimeZone(timeZone);
        for (const instant of instants.filter((micros) => micros > -62135596800000000n)) {
            const row = database.querySync(sql, [`${textOf(instant)}Z`]).toRows()[0];
            const local = instant + BigInt(zone.offsetAt(Number(instant))) * 1000000n;
            if (row.there !== null) {
                read += 1;
                assert.deepEqual(row, { there: textOf(local), again: textOf(local), at: new Date(Number((instant - (((instant % 1000n) + 1000n) % 1000n)) / 1000n)) }, `${timeZone} ${instant}`);
            }
        }
    }
    assert.ok(read > 300, `Only ${read} instants were read.`);
});

test('a text that names no date is an error with a position and a next step, and the message never repeats the text', () => {
    const secret = 'participant-0001';
    const database = new Database();
    database.register('visits', [{ day: secret, at: new Date(0) }]);
    /** @type {Array<[string, RegExp, boolean]>} */
    const cases = [
        [`SELECT DATE '${secret}' AS v`, /as the type DATE/, true],
        [`SELECT TIMESTAMP WITH TIME ZONE '${secret}' AS v`, /as the type TIMESTAMP WITH TIME ZONE/, true],
        [`SELECT at FROM visits WHERE at > '${secret}'`, /as the type TIMESTAMP WITH TIME ZONE/, true],
        [`SELECT COALESCE(CAST(at AS DATE), '${secret}') AS v FROM visits`, /as the type DATE/, true],
        ['SELECT CAST(day AS DATE) AS v FROM visits', /as the type DATE/, false],
        [`SELECT '${secret}'::TIME AS v`, /as the type TIME/, false]
    ];
    for (const [sql, pattern, hasPosition] of cases) {
        const error = failure(() => database.querySync(sql), ERROR_CODES.INVALID_CAST, pattern);
        assert.ok(!error.message.includes(secret) && !String(error.suggestion).includes(secret));
        assert.match(String(error.suggestion), /^Write a [A-Z ]+ in the form \d/);
        assert.equal(error.position !== undefined, hasPosition, sql);
    }
    // A date that is written with a time would lose the time in silence, so only CAST drops it.
    failure(() => database.querySync("SELECT CAST(at AS DATE) = '1970-01-01 10:00' AS v FROM visits"), ERROR_CODES.INVALID_CAST, /as the type DATE/);
});

/* ### Values of the host ### */

test('a JavaScript Date in a registered object is an instant, and it comes back as an equal Date', () => {
    const at = new Date(Date.UTC(2026, 11, 28, 3, 0, 0, 7));
    const database = new Database({ timeZone: DETROIT });
    const { schema } = database.register('visits', [{ id: 1, at }, { id: 2, at: null }, { id: 3 }]);
    assert.deepEqual(schema[1], { name: 'at', type: { name: 'TIMESTAMP WITH TIME ZONE' }, nullable: true });
    const result = database.querySync('SELECT id, at, CAST(at AS DATE) AS day FROM visits ORDER BY id');
    assert.deepEqual(result.columns[1].type, { name: 'TIMESTAMP WITH TIME ZONE', timeZone: DETROIT });
    // The evening of December 27 in Detroit is already December 28 in UTC.
    assert.deepEqual(result.toRows(), [{ id: 1, at, day: '2026-12-27' }, { id: 2, at: null, day: null }, { id: 3, at: null, day: null }]);
    assert.deepEqual(result.toColumns(), { id: Int32Array.of(1, 2, 3), at: [at, null, null], day: ['2026-12-27', null, null] });
    // Each call gives new Date objects, so that a host that changes one changes nothing else.
    /** @type {Date} */ (result.toRows()[0].at).setTime(0);
    assert.deepEqual(result.toRows()[0].at, at);
});

test('a Date of another script context works, no method of the object runs, and a changed value is noticed', () => {
    const database = new Database();
    const at = new Date(5000);
    at.getTime = () => { throw new Error('This method must not run.'); };
    const rows = [{ at: runInNewContext('new Date(1000)') }, { at }];
    database.register('t', rows);
    assert.deepEqual(database.querySync('SELECT MAX(at) AS last FROM t').toRows(), [{ last: new Date(5000) }]);
    database.replace('t', rows);
    rows[1].at = 'participant-0001';
    failure(() => database.querySync('SELECT at FROM t'), ERROR_CODES.SOURCE_CHANGED, /changed after the table was registered/);
    // A Proxy around a Date is no Date for the platform, so it is a nested value.
    failure(() => database.register('p', [{ at: new Proxy(new Date(0), {}) }]), ERROR_CODES.NOT_IMPLEMENTED, /a nested value/);
});

test('a Date that is not valid is an error that names the column', () => {
    const database = new Database();
    for (const at of [new Date(NaN), new Date('north'), new Date(8.64e15), new Date(Date.UTC(0, 0, 1) - 1e14), new Date('9999-01-01T00:00:00.002Z')]) {
        const error = failure(() => database.register('visits', [{ at: new Date(0) }, { at }]), ERROR_CODES.SOURCE_FAILED,
            /^The column "at" of the table "visits" holds a JavaScript Date that is not valid, lies outside the years 1 to 9999, or lies after the year 4253/);
        assert.match(String(error.suggestion), /Use null/);
    }
    assert.equal(database.unregister('visits'), false);
    // The microseconds of a result are cut off and never rounded up.
    assert.deepEqual(database.querySync("SELECT TIMESTAMPTZ '9999-01-01 00:00:00.000992Z' AS at").toRows(), [{ at: new Date('9999-01-01T00:00:00.000Z') }]);
    // Whole seconds are exact for every year, and milliseconds until the year 4253.
    for (const text of ['9999-12-31T23:59:59.000Z', '4252-12-31T23:59:59.999Z', '0001-01-01T00:00:00.001Z']) {
        assert.deepEqual(database.querySync('SELECT ? AS at', [new Date(text)]).toRows(), [{ at: new Date(text) }]);
    }
});

test('a Date is accepted as a parameter, and a text parameter next to a date is read as a date', () => {
    const database = new Database({ timeZone: DETROIT });
    database.register('visits', [{ id: 1, at: new Date(Date.UTC(2026, 11, 27, 4)) }, { id: 2, at: new Date(Date.UTC(2026, 11, 27, 6)) }]);
    const idsOf = (/** @type {string} */ sql, /** @type {Array<unknown>} */ params) => database.querySync(sql, params).toRows().map((row) => row.id);
    assert.deepEqual(idsOf('SELECT id FROM visits WHERE at > ?', [new Date(Date.UTC(2026, 11, 27, 5))]), [2]);
    // Midnight in Detroit is five o'clock in UTC.
    assert.deepEqual(idsOf('SELECT id FROM visits WHERE at >= $1', ['2026-12-27']), [2]);
    assert.deepEqual(idsOf('SELECT id FROM visits WHERE CAST(at AS DATE) IN (?, ?)', ['2026-12-26', '2026-01-01']), [1]);
    failure(() => database.querySync('SELECT id FROM visits WHERE at >= ?', ['participant-0001']), ERROR_CODES.INVALID_CAST, /^A text value cannot be read as the type TIMESTAMP WITH TIME ZONE\.$/);
    // One parameter can stand for a text in one place and for two types in others. Each use is an expression of its own.
    assert.deepEqual(database.querySync('SELECT $1 AS a, CAST($1 AS DATE) AS b, CAST($1 AS TIMESTAMP) AS c, COUNT(*) AS n FROM visits GROUP BY CAST($1 AS DATE)', ['2026-12-27']).toRows(),
        [{ a: '2026-12-27', b: '2026-12-27', c: '2026-12-27 00:00:00', n: 2 }]);
    // The rows are grouped by the text, and the second column needs the date.
    assert.deepEqual(database.querySync("SELECT $1 AS a, CASE WHEN COUNT(*) > 5 THEN DATE '2026-01-01' ELSE $1 END AS b FROM visits GROUP BY a", ['2026-12-27']).toRows(),
        [{ a: '2026-12-27', b: '2026-12-27' }]);
});

/* ### The clock ### */

test('every function that reads the clock sees one instant in a statement, and the day is the day of the session', () => {
    let readings = 0;
    const clock = { now: () => { readings += 1; return Date.UTC(2026, 11, 28, 3) + readings; } };
    const database = new Database({ timeZone: DETROIT, clock });
    const row = database.querySync('SELECT CURRENT_TIMESTAMP AS a, NOW() AS b, CURRENT_DATE AS c, today() AS d, CAST(NOW() AS DATE) = TODAY() AS e').toRows()[0];
    assert.deepEqual(row, { a: new Date(Date.UTC(2026, 11, 28, 3) + 1), b: row.a, c: '2026-12-27', d: '2026-12-27', e: true });
    assert.equal(readings, 1);
    // A statement that does not ask for the time does not read the clock, and the next statement reads it again.
    database.querySync('SELECT 1 AS one');
    assert.deepEqual(database.querySync('SELECT NOW() AS a').toRows()[0].a, new Date(Date.UTC(2026, 11, 28, 3) + 2));
    failure(() => database.querySync('SELECT NOW(1) AS a'), ERROR_CODES.TYPE_MISMATCH, /NOW takes no value/);
    // A column with the name of such a function is read when its name is in quotes.
    database.register('t', [{ current_date: 5 }]);
    assert.deepEqual(database.querySync('SELECT "current_date" AS a, t.current_date AS b, CURRENT_DATE AS c FROM t').toRows(), [{ a: 5, b: 5, c: '2026-12-27' }]);
});

test('a clock that gives no time ends the statement with an error that is safe to show', () => {
    const thrown = new Error('participant-0001');
    for (const now of [() => NaN, () => 'x', () => 1e20, () => { throw thrown; }]) {
        const database = new Database({ clock: { now: /** @type {any} */ (now) } });
        const error = failure(() => database.querySync('SELECT NOW() AS a'), ERROR_CODES.INVALID_ARGUMENT, /^The clock of the Database gave no time in the years 1 to 9999\.$/);
        assert.ok(error.cause === undefined || error.cause === thrown);
        assert.equal(database.querySync('SELECT 1 AS one').rowCount, 1);
    }
});

/* ### Types that do not fit ### */

test('types that do not fit are errors, and a text column next to a date gets advice', () => {
    const database = new Database();
    database.register('t', [{ day: '2026-12-31', at: new Date(0), n: 1 }]);
    const { NOT_IMPLEMENTED, TYPE_MISMATCH } = ERROR_CODES;
    /** @type {Array<[string, {code: string}, RegExp, RegExp?]>} */
    const cases = [
        ['SELECT day > at AS v FROM t', TYPE_MISMATCH, /cannot compare values of the types TEXT and TIMESTAMP WITH TIME ZONE/, /CAST\(column_name AS TIMESTAMP WITH TIME ZONE\)/],
        ['SELECT at IN (day) AS v FROM t', TYPE_MISMATCH, /IN cannot compare/, /Convert the text first/],
        ['SELECT COALESCE(at, day) AS v FROM t', TYPE_MISMATCH, /one common type/, /Convert the text first/],
        ['SELECT at > n AS v FROM t', TYPE_MISMATCH, /types TIMESTAMP WITH TIME ZONE and INTEGER/],
        ["SELECT at = TIME '10:00' AS v FROM t", TYPE_MISMATCH, /types TIMESTAMP WITH TIME ZONE and TIME/],
        ["SELECT at || 'x' AS v FROM t", TYPE_MISMATCH, /joins two text values/, /CAST\(column_name AS TEXT\)/],
        ["SELECT NULLIF(DATE '2026-12-31', at) AS v FROM t", TYPE_MISMATCH, /NULLIF needs two values of one type/],
        ['SELECT NULLIF(at) AS v FROM t', TYPE_MISMATCH, /NULLIF needs two values of one type/],
        ['SELECT SUM(at) AS v FROM t', TYPE_MISMATCH, /SUM does not take/],
        ['SELECT -at AS v FROM t', TYPE_MISMATCH, /needs a number/],
        ["SELECT YEAR(TIME '10:00') AS v", TYPE_MISMATCH, /YEAR does not take \(TIME\)/],
        ["SELECT CAST(TIME '10:00' AS DATE) AS v", TYPE_MISMATCH, /type TIME cannot be converted to the type DATE/],
        ["SELECT CAST(DATE '2026-12-31' AS TIME) AS v", TYPE_MISMATCH, /type DATE cannot be converted to the type TIME/],
        ['SELECT CAST(n AS DATE) AS v FROM t', TYPE_MISMATCH, /type INTEGER cannot be converted to the type DATE/],
        ['SELECT CAST(n AS TEXT) AS v FROM t', NOT_IMPLEMENTED, /convert a value of the type INTEGER to the type TEXT/],
        ['SELECT CAST(n AS DECIMAL) AS v FROM t', NOT_IMPLEMENTED, /use the type DECIMAL without its number of digits/],
        ['SELECT at + 1 AS v FROM t', TYPE_MISMATCH, /cannot combine values of the types/, /DATEADD/],
        ['SELECT at - at AS v FROM t', NOT_IMPLEMENTED, /subtract two values when one of them is a TIMESTAMP WITH TIME ZONE/],
        ['SELECT CAST(day AS DAY) AS v FROM t', ERROR_CODES.PARSE_ERROR, /expected the name of a type/]
    ];
    for (const [sql, definition, pattern, suggestion] of cases) {
        const error = failure(() => database.querySync(sql), definition, pattern);
        if (suggestion !== undefined) {
            assert.match(String(error.suggestion), suggestion);
        }
    }
    // A conversion to the type that a value has already changes nothing.
    assert.deepEqual(database.querySync("SELECT CAST(n AS INTEGER) AS a, day::VARCHAR AS b, CAST(at AS TIMESTAMPTZ) AS c, NULLIF(at, DATE '1970-01-01') AS d FROM t").toRows(),
        [{ a: 1, b: '2026-12-31', c: new Date(0), d: null }]);
});

test('the words of dates stay usable as names, and EXTRACT means the same as the function of the part', () => {
    const database = new Database();
    database.register('t', [{ date: '2026-12-31', time: 1, timestamp: 2, year: 3 }]);
    assert.deepEqual(database.querySync('SELECT date, time, timestamp, year FROM t').toRows(), [{ date: '2026-12-31', time: 1, timestamp: 2, year: 3 }]);
    assert.deepEqual(database.querySync('SELECT date::DATE AS date, EXTRACT(year FROM date::DATE) AS y, COUNT(*) AS n FROM t GROUP BY date::DATE, YEAR(date::DATE)').toRows(), [{ date: '2026-12-31', y: 2026, n: 1 }]);
    failure(() => database.querySync(`SELECT date${'::DATE'.repeat(300)} FROM t`), ERROR_CODES.PARSE_ERROR, /nests or chains more than 200 parts/);
});

test('DESCRIBE names the types, and TRY_CAST of a text can be NULL', () => {
    assert.deepEqual(new Database().querySync("DESCRIBE SELECT DATE '2026-12-31' AS a, CAST('2026-12-31' AS DATE) AS b, TRY_CAST('x' AS DATE) AS c, TRY_CAST(DATE '2026-12-31' AS TIMESTAMP) AS d, NOW() AS e").toRows()
        .map((row) => `${row.name} ${row.type}${row.nullable ? '' : ' NOT NULL'}`),
    ['a DATE NOT NULL', 'b DATE NOT NULL', 'c DATE', 'd TIMESTAMP NOT NULL', 'e TIMESTAMP WITH TIME ZONE NOT NULL']);
});

/* ### Time zones ### */

test('a time zone turns instants into local times as the platform does, and back again', () => {
    // The expected local time is what the platform writes for the instant. The names have half-hour offsets, a clock
    // change of 30 minutes, a skipped day, and a change on the same day for two years.
    for (const name of [DETROIT, 'Australia/Lord_Howe', 'Asia/Kathmandu', 'Pacific/Apia', 'America/St_Johns', 'Europe/London', 'Asia/Kolkata', 'UTC']) {
        const zone = createTimeZone(name);
        const format = new Intl.DateTimeFormat('sv-SE', { timeZone: name, dateStyle: 'short', timeStyle: 'medium' });
        const start = Date.UTC(1950, 0, 1);
        for (let step = 0; step < 4000; step += 1) {
            // Steps of 7 days and an odd number of seconds reach every hour of the day.
            const milliseconds = start + step * 604861000;
            const local = zone.toLocal(milliseconds * 1000);
            assert.equal(new Date(local / 1000).toISOString().slice(0, 19).replace('T', ' '), format.format(milliseconds), `${name} at ${milliseconds}`);
            const back = zone.toInstant(local);
            // A local time that the clocks show twice means the later instant, which then has the same local time.
            assert.ok(back === milliseconds * 1000 || (back > milliseconds * 1000 && zone.toLocal(back) === local), `${name} at ${milliseconds}`);
        }
    }
});

test('the text of an instant names the same instant when it is read again', () => {
    for (const timeZone of [DETROIT, 'Europe/Amsterdam', 'Africa/Monrovia', 'Asia/Kathmandu', 'Pacific/Kiritimati', 'UTC']) {
        const database = new Database({ timeZone });
        for (const at of ['0001-01-01T00:00:00Z', '9999-12-31T23:59:59Z', '0001-01-02T12:00:00Z', '1800-01-01T12:00:00Z', '1925-06-01T00:00:00.5Z', '1971-06-01T00:00:00Z', '2026-03-08T07:00:00Z', '2026-11-01T05:30:00Z', '2026-11-01T06:30:00Z', '9999-12-30T00:00:00Z'].map((text) => new Date(text))) {
            assert.deepEqual(database.querySync('SELECT ?::TEXT::TIMESTAMPTZ AS at', [at]).toRows(), [{ at }], `${timeZone} ${at.toISOString()}`);
        }
    }
    assert.equal(valueOf("TIMESTAMPTZ '1800-01-01 12:00:00Z'::TEXT", { timeZone: DETROIT }), '1800-01-01 06:27:49-05:32:11');
    // The local date of this instant lies in the year 0, which no text can name.
    assert.equal(valueOf("TIMESTAMPTZ '0001-01-01 00:00:00Z'::TEXT", { timeZone: DETROIT }), '0001-01-01 00:00:00+00:00');
});

test('a day has 23 or 25 hours when the clocks change, and a skipped day is stepped over', () => {
    const detroit = createTimeZone(DETROIT);
    const micros = (/** @type {number} */ milliseconds) => milliseconds * 1000;
    const hoursOf = (/** @type {number} */ month, /** @type {number} */ day) =>
        (detroit.toInstant(micros(Date.UTC(2026, month, day + 1))) - detroit.toInstant(micros(Date.UTC(2026, month, day)))) / 3600000000;
    assert.deepEqual([hoursOf(2, 7), hoursOf(2, 8), hoursOf(10, 1), hoursOf(10, 2)], [24, 23, 25, 24]);
    // The first day of the calendar in UTC is still the year before in Detroit, which then kept its local mean time.
    assert.equal(detroit.offsetAt(-62135596800000000), -(5 * 3600 + 32 * 60 + 11));
    // Samoa had no December 30 in 2011.
    const apia = createTimeZone('Pacific/Apia');
    assert.equal(new Date(apia.toLocal(apia.toInstant(micros(Date.UTC(2011, 11, 30, 12)))) / 1000).toISOString(), '2011-12-31T12:00:00.000Z');
});

test('the text that a conversion creates counts in full toward the memory limit', () => {
    const database = new Database({ limits: { memoryBytes: 60000 } });
    // Grain: one row for each hour from 1970-01-01.
    database.register('t', Array.from({ length: 2000 }, (_, hour) => ({ at: new Date(hour * 3600000) })));
    assert.deepEqual(database.querySync('SELECT COUNT(CAST(at AS TIMESTAMP)) AS n FROM t').toRows(), [{ n: 2000 }]);
    failure(() => database.querySync('SELECT COUNT(CAST(at AS TEXT)) AS n FROM t'), ERROR_CODES.RESOURCE_LIMIT, /more memory than its limit of 60000 bytes/);
});

test('dates, times, and timestamps go through GROUP BY, ORDER BY, and an import', async () => {
    const database = new Database();
    // Two timestamps far from zero differ only in their last microsecond.
    database.register('t', [{ v: '2026-12-31 00:00:00.000001' }, { v: '2026-12-31 00:00:00.000002' }, { v: '2026-12-31 00:00:00.000001' }, { v: null }]);
    assert.deepEqual(database.querySync('SELECT CAST(v AS TIMESTAMP) AS at, COUNT(*) AS n FROM t GROUP BY CAST(v AS TIMESTAMP) ORDER BY at DESC').toRows(),
        [{ at: '2026-12-31 00:00:00.000002', n: 1 }, { at: '2026-12-31 00:00:00.000001', n: 2 }, { at: null, n: 1 }]);
    const day = { name: 'DATE' };
    const batches = async function* give() {
        yield { length: 2, columns: [{ type: day, storage: 'int32', length: 2, values: Int32Array.of(0, -1), validity: null }] };
    };
    const source = /** @type {any} */ ({
        describe: async () => ({ schema: [{ name: 'day', type: day, nullable: false }] }),
        scan: async () => ({ applied: { filters: [], order: false, limit: false }, batches: batches() })
    });
    database.use({ name: 'days', version: '1', apiVersion: ADDIN_INTERFACE_VERSION, needs: [], install: (registry) => registry.importer({ name: 'days', open: () => source }) });
    await database.import('days', '', { format: 'days' });
    assert.deepEqual(database.querySync('SELECT day FROM days ORDER BY day').toRows(), [{ day: '1969-12-31' }, { day: '1970-01-01' }]);
});
