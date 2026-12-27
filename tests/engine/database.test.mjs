// This file is part of Tallykeet
// tests/engine/database.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Tests the parts of the Database class that have behavior: its options, its close method, and the errors of the methods that are not built yet.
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Database, DEFAULT_CALENDARS, DEFAULT_LIMITS, ERROR_CATEGORIES, ERROR_CODES, TallykeetError } from '../../src/index.js';

test('a Database without options uses the defaults, and never the time zone of the machine', () => {
    const database = new Database();
    assert.equal(database.options.profile, 'native');
    assert.equal(database.options.timeZone, 'UTC');
    assert.deepEqual({ ...database.options.calendars }, { ...DEFAULT_CALENDARS });
    assert.deepEqual({ ...database.options.limits }, { ...DEFAULT_LIMITS });
});

test('given options replace the defaults one by one', () => {
    const database = new Database({ timeZone: 'America/Detroit', calendars: { fiscalYearStart: '10-01' }, limits: { timeMs: 500 } });
    assert.equal(database.options.timeZone, 'America/Detroit');
    assert.equal(database.options.calendars.fiscalYearStart, '10-01');
    assert.equal(database.options.calendars.academicYearStart, DEFAULT_CALENDARS.academicYearStart);
    assert.equal(database.options.limits.timeMs, 500);
    assert.equal(database.options.limits.memoryBytes, DEFAULT_LIMITS.memoryBytes);
});

test('the options of a Database cannot be changed afterwards', () => {
    const database = new Database();
    assert.throws(() => { /** @type {any} */ (database.options).timeZone = 'Asia/Tokyo'; }, TypeError);
    assert.throws(() => { /** @type {any} */ (database.options.limits).timeMs = 1; }, TypeError);
});

test('an option with a value the engine does not accept is rejected with a message that names it', () => {
    const rejected = [
        [null, /must be an object/],
        [[], /must be an object/],
        [{ timeZone: 'Mars/Phobos' }, /timeZone/],
        [{ timeZone: '' }, /timeZone/],
        [{ profile: 5 }, /profile/],
        [{ calendars: { fiscalYearStart: '13-01' } }, /calendars\.fiscalYearStart/],
        [{ calendars: { fiscalYearStart: '02-30' } }, /calendars\.fiscalYearStart/],
        [{ calendars: { academicYearStart: '02-29' } }, /calendars\.academicYearStart/],
        [{ calendars: { academicYearStart: '8-1' } }, /calendars\.academicYearStart/],
        [{ calendars: { weekStart: 'Sunday' } }, /calendars\.weekStart/],
        [{ limits: { memoryBytes: 0 } }, /limits\.memoryBytes/],
        [{ limits: { timeMs: 1.5 } }, /limits\.timeMs/],
        [{ limits: { timeMs: '30' } }, /limits\.timeMs/]
    ];
    for (const [options, pattern] of rejected) {
        assert.throws(() => new Database(/** @type {any} */ (options)), (error) => {
            assert.ok(error instanceof TallykeetError);
            assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT.code);
            assert.equal(error.category, ERROR_CATEGORIES.USAGE);
            assert.match(error.message, pattern);
            return true;
        }, JSON.stringify(options));
    }
});

test('close can be called twice', () => {
    const database = new Database();
    assert.equal(database.closed, false);
    database.close();
    database.close();
    assert.equal(database.closed, true);
});

test('every method that is not built yet throws an error with the code NOT_IMPLEMENTED and a message safe to show', async () => {
    const database = new Database();
    const secret = 'participant-0001';
    const calls = [
        () => database.register(secret, [{ id: secret }]),
        () => database.replace(secret, []),
        () => database.unregister(secret),
        () => database.touch(secret),
        () => database.querySync(`SELECT '${secret}'`),
        () => database.describe(secret),
        () => database.explain(secret),
        () => database.lineage(secret),
        () => database.registerFunction(secret, { args: [] }, () => 1),
        () => database.registerAggregate(secret, { args: [] }, () => 1),
        () => database.registerTableFunction(secret, { args: [] }, () => []),
        () => database.use({ name: secret, version: '1', apiVersion: 1, needs: [], install() {} })
    ];
    const check = (/** @type {unknown} */ error) => {
        assert.ok(error instanceof TallykeetError);
        assert.equal(error.code, ERROR_CODES.NOT_IMPLEMENTED.code);
        assert.equal(error.category, ERROR_CATEGORIES.UNSUPPORTED);
        assert.ok(!error.message.includes(secret), 'The message repeats a value that the caller passed.');
        return true;
    };
    for (const call of calls) {
        assert.throws(call, check);
    }
    await assert.rejects(database.query(`SELECT '${secret}'`), check);
});
