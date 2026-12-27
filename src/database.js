// This file is part of Tallykeet
// src/database.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Defines the Database class, which is the interface an application uses to register data and run SQL. The methods exist and have no behavior yet.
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

import { ERROR_CODES, notImplemented, TallykeetError } from './core/errors.js';

/* ### Defaults ### */

// The profile a statement runs under when the caller names none.
export const DEFAULT_PROFILE = 'native';

// The engine never reads the time zone of the machine it runs on. A host that wants
// local time names the zone.
export const DEFAULT_TIME_ZONE = 'UTC';

// Start of the fiscal and academic years as month and day, and the first day of the week.
export const DEFAULT_CALENDARS = Object.freeze({
    fiscalYearStart: '07-01',
    academicYearStart: '08-01',
    weekStart: 'sunday'
});

// The most memory and time one statement may use unless the host sets other limits.
export const DEFAULT_LIMITS = Object.freeze({
    memoryBytes: 512 * 1024 * 1024,
    timeMs: 30000
});

const WEEK_DAYS = Object.freeze(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']);
// February has 28 days here, because a year that starts on February 29 would not exist in most years.
const DAYS_IN_MONTH = Object.freeze([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);

/**
 * @typedef {object} CalendarSettings
 * @property {string} fiscalYearStart Month and day on which a fiscal year starts, as "MM-DD".
 * @property {string} academicYearStart Month and day on which an academic year starts, as "MM-DD".
 * @property {string} weekStart The first day of a week, as an English day name in lower case.
 */

/**
 * @typedef {object} DatabaseOptions
 * @property {string} [profile] Dialect profile for statements that name none. Defaults to DEFAULT_PROFILE.
 * @property {string} [timeZone] IANA time zone for dates and times, such as "America/Detroit". Defaults to DEFAULT_TIME_ZONE.
 * @property {Partial<CalendarSettings>} [calendars] Fiscal year, academic year, and week settings. Defaults to DEFAULT_CALENDARS.
 * @property {{memoryBytes?: number, timeMs?: number}} [limits] The most memory and time one statement may use. Defaults to DEFAULT_LIMITS.
 * @property {Array<import('./core/addins.js').Addin>} [addins] Add-ins to install. Only the host can install one.
 * @property {Array<string>} [grants] The capabilities the host grants to add-ins, from CAPABILITIES.
 * @property {import('./core/platform.js').Clock} [clock] A clock to use in place of the platform's, to make results repeatable.
 */

/**
 * @typedef {object} ResolvedOptions
 * @property {string} profile
 * @property {string} timeZone
 * @property {Readonly<CalendarSettings>} calendars
 * @property {Readonly<{memoryBytes: number, timeMs: number}>} limits
 */

/**
 * @typedef {object} QueryOptions
 * @property {string} [profile] Dialect profile for this one statement.
 * @property {import('./core/platform.js').CancelSignal} [signal] Stops the statement early.
 * @property {number} [maxRows] The most rows the result may hold. Passing it is an error, and the result is never cut short silently.
 */

/**
 * One column of a result.
 * @typedef {object} ResultColumn
 * @property {number} position Position in the result, starting at 1.
 * @property {string} name The column label.
 * @property {import('./core/types.js').SqlType} type The SQL type.
 * @property {boolean} nullable False only when no row can be NULL.
 * @property {Array<import('./core/lineage.js').LineageEdge>} lineage The source columns behind this column.
 */

/**
 * The result of one statement. The schema is present even when there are no rows.
 * @typedef {object} QueryResult
 * @property {Array<ResultColumn>} columns The columns in order.
 * @property {number} rowCount Number of rows.
 * @property {Array<import('./core/diagnostics.js').Diagnostic>} diagnostics Notes about the result.
 * @property {() => Array<Record<string, unknown>>} toRows Returns the rows as objects keyed by column label. NULL is always null.
 * @property {() => Record<string, unknown>} toColumns Returns the columns as arrays keyed by column label.
 */

/* ### Option checks ### */

/**
 * Creates the error for an option the caller set to a value the engine does not accept.
 * @param {string} message A full sentence that names the option and says what it accepts.
 * @returns {TallykeetError} An error with the code INVALID_ARGUMENT.
 */
function invalidOption(message) {
    return new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, message);
}

/**
 * Checks a month and day written as "MM-DD".
 * @param {unknown} value The value the caller gave.
 * @param {string} optionName The option's name, for the error message.
 * @returns {string} The value, when it names a real day of the year.
 * @throws {TallykeetError} When the value is not text of that form or names no real day.
 */
function checkMonthAndDay(value, optionName) {
    const match = typeof value === 'string' ? /^(\d{2})-(\d{2})$/.exec(value) : null;
    const month = match ? Number(match[1]) : 0;
    const day = match ? Number(match[2]) : 0;
    if (month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH[month - 1]) {
        throw invalidOption(`The option ${optionName} must be a month and day written as "MM-DD", such as "07-01".`);
    }
    return /** @type {string} */ (value);
}

/**
 * Checks a limit.
 * @param {unknown} value The value the caller gave.
 * @param {string} optionName The option's name, for the error message.
 * @returns {number} The value, when it is a whole number above zero.
 * @throws {TallykeetError} When it is anything else.
 */
function checkPositiveInteger(value, optionName) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
        throw invalidOption(`The option ${optionName} must be a whole number above zero.`);
    }
    return value;
}

/**
 * Checks a time zone name with the platform's own list of zones.
 * @param {unknown} value The value the caller gave.
 * @returns {string} The value, when the platform knows the zone.
 * @throws {TallykeetError} When the platform does not know it.
 */
function checkTimeZone(value) {
    try {
        if (typeof value !== 'string' || value === '') {
            throw new RangeError('not a zone name');
        }
        new Intl.DateTimeFormat('en-US', { timeZone: value });
    } catch (error) {
        throw invalidOption('The option timeZone must be an IANA time zone name, such as "America/Detroit" or "UTC".');
    }
    return value;
}

/**
 * Fills in defaults and checks every option.
 * @param {DatabaseOptions} options The options the caller gave.
 * @returns {Readonly<ResolvedOptions>} The options with defaults applied.
 * @throws {TallykeetError} When an option has a value the engine does not accept.
 */
function resolveOptions(options) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
        throw invalidOption('The options of a Database must be an object, such as { timeZone: "UTC" }.');
    }
    const calendars = options.calendars ?? {};
    const limits = options.limits ?? {};
    const weekStart = calendars.weekStart ?? DEFAULT_CALENDARS.weekStart;
    if (!WEEK_DAYS.includes(weekStart)) {
        throw invalidOption(`The option calendars.weekStart must be one of these day names: ${WEEK_DAYS.join(', ')}.`);
    }
    const profile = options.profile ?? DEFAULT_PROFILE;
    if (typeof profile !== 'string' || profile === '') {
        throw invalidOption('The option profile must be the name of a dialect profile, such as "native".');
    }
    return Object.freeze({
        profile,
        timeZone: checkTimeZone(options.timeZone ?? DEFAULT_TIME_ZONE),
        calendars: Object.freeze({
            fiscalYearStart: checkMonthAndDay(calendars.fiscalYearStart ?? DEFAULT_CALENDARS.fiscalYearStart, 'calendars.fiscalYearStart'),
            academicYearStart: checkMonthAndDay(calendars.academicYearStart ?? DEFAULT_CALENDARS.academicYearStart, 'calendars.academicYearStart'),
            weekStart
        }),
        limits: Object.freeze({
            memoryBytes: checkPositiveInteger(limits.memoryBytes ?? DEFAULT_LIMITS.memoryBytes, 'limits.memoryBytes'),
            timeMs: checkPositiveInteger(limits.timeMs ?? DEFAULT_LIMITS.timeMs, 'limits.timeMs')
        })
    });
}

/* ### Database ### */

/**
 * One session of the engine: a catalog of registered data, and the means to query it.
 *
 * A Database makes no network request, reads no file, and touches no document. It
 * reads only the data that the host registers. Every method that takes SQL text binds
 * values as parameters and never joins them into the text.
 *
 * Only the constructor, the options, and close have behavior so far. Every other
 * method throws a TallykeetError with the code NOT_IMPLEMENTED.
 */
export class Database {
    /** @type {Readonly<ResolvedOptions>} */
    #options;

    /** @type {boolean} */
    #closed = false;

    /**
     * @param {DatabaseOptions} [options] Settings for the session.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when an option has a value the engine does not accept.
     */
    constructor(options = {}) {
        this.#options = resolveOptions(options);
    }

    /**
     * The settings of this session, with defaults filled in. The object cannot be changed.
     * @returns {Readonly<ResolvedOptions>}
     */
    get options() {
        return this.#options;
    }

    /**
     * Says whether close has been called.
     * @returns {boolean}
     */
    get closed() {
        return this.#closed;
    }

    /**
     * Makes data available to queries under a name. An array of objects is read in place
     * and is not copied.
     * @param {string} name The table name.
     * @param {unknown} data An array of objects, an object of column arrays, or another value that can be read as a table.
     * @param {{schema?: Record<string, string>, copy?: boolean}} [options] A declared schema, which wins over inference, and whether to copy the data.
     * @returns {{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number}} The schema and the revision of the new table.
     * @throws {TallykeetError}
     */
    register(name, data, options) {
        throw notImplemented('register a table');
    }

    /**
     * Replaces the data of a registered table in one step, as a new revision.
     * A query that is running keeps the revision it started with.
     * @param {string} name The table name.
     * @param {unknown} data The new data, in any form that register accepts.
     * @returns {{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number}} The schema and the new revision.
     * @throws {TallykeetError}
     */
    replace(name, data) {
        throw notImplemented('replace the data of a table');
    }

    /**
     * Removes a registered table.
     * @param {string} name The table name.
     * @returns {boolean} False when there was no such table.
     * @throws {TallykeetError}
     */
    unregister(name) {
        throw notImplemented('remove a table');
    }

    /**
     * Publishes a new revision of a table whose data the host changed in place.
     * @param {string} name The table name.
     * @returns {number} The new revision.
     * @throws {TallykeetError}
     */
    touch(name) {
        throw notImplemented('publish a new revision of a table');
    }

    /**
     * Runs one statement and collects its result. This form works with every kind of source.
     * @param {string} sql One SQL statement.
     * @param {Array<unknown>|Record<string, unknown>} [params] Values for the statement's parameters. A value can never stand for a name or for SQL syntax.
     * @param {QueryOptions} [options] Profile, cancellation, and result limits for this statement.
     * @returns {Promise<QueryResult>} The result.
     * @throws {TallykeetError}
     */
    async query(sql, params, options) {
        throw notImplemented('run a query');
    }

    /**
     * Runs one statement on the calling thread. It accepts only sources that answer on
     * the calling thread, and it refuses a plan that needs any other kind.
     * @param {string} sql One SQL statement.
     * @param {Array<unknown>|Record<string, unknown>} [params] Values for the statement's parameters.
     * @param {QueryOptions} [options] Profile, cancellation, and result limits for this statement.
     * @returns {QueryResult} The result.
     * @throws {TallykeetError}
     */
    querySync(sql, params, options) {
        throw notImplemented('run a query on the calling thread');
    }

    /**
     * Reports the output columns of a statement, their types, and their lineage, and the
     * relations the statement reads. It runs nothing and reads no data.
     * @param {string} sql One SQL statement.
     * @param {{profile?: string}} [options] The profile to read the statement under.
     * @returns {{columns: Array<ResultColumn>, relations: Array<string>, baseSources: Array<string>}} The description.
     * @throws {TallykeetError}
     */
    describe(sql, options) {
        throw notImplemented('describe a statement');
    }

    /**
     * Returns the plan of a statement as text and as a tree. It reads no data.
     * @param {string} sql One SQL statement.
     * @param {{profile?: string}} [options] The profile to read the statement under.
     * @returns {{text: string, tree: unknown}} The plan.
     * @throws {TallykeetError}
     */
    explain(sql, options) {
        throw notImplemented('explain a statement');
    }

    /**
     * Returns the lineage edges of a relation or of a statement. It reads no data.
     * @param {string} nameOrSql A relation name, a column written as "relation.column", or one SQL statement.
     * @param {{depth?: 'direct'|'base', direction?: 'upstream'|'downstream'}} [options] How far to follow sources, and in which direction.
     * @returns {Array<import('./core/lineage.js').LineageEdge>} The edges.
     * @throws {TallykeetError}
     */
    lineage(nameOrSql, options) {
        throw notImplemented('report lineage');
    }

    /**
     * Registers a scalar function written in JavaScript. Only the host can do this.
     * @param {string} name The function name.
     * @param {import('./core/functions.js').FunctionSignature} signature Argument and result types.
     * @param {Function} implementation The function. The engine handles NULL arguments and checks types.
     * @returns {void}
     * @throws {TallykeetError}
     */
    registerFunction(name, signature, implementation) {
        throw notImplemented('register a function');
    }

    /**
     * Registers an aggregate written in JavaScript. Only the host can do this.
     * @param {string} name The function name.
     * @param {import('./core/functions.js').FunctionSignature} signature Argument and result types.
     * @param {import('./core/functions.js').ReducerAggregate|import('./core/functions.js').IncrementalAggregate<unknown>} implementation
     *     One function from the values of a group to a result, or an object with init, step, merge, and final.
     * @returns {void}
     * @throws {TallykeetError}
     */
    registerAggregate(name, signature, implementation) {
        throw notImplemented('register an aggregate');
    }

    /**
     * Registers a table function written in JavaScript. Only the host can do this.
     * @param {string} name The function name.
     * @param {import('./core/functions.js').FunctionSignature} signature Argument types and output columns.
     * @param {Function} implementation Returns rows, columns, an iterator of batches, or a source.
     * @returns {void}
     * @throws {TallykeetError}
     */
    registerTableFunction(name, signature, implementation) {
        throw notImplemented('register a table function');
    }

    /**
     * Installs an add-in and grants it the capabilities it needs. Only the host can do this.
     * @param {import('./core/addins.js').Addin} addin The add-in.
     * @param {{grants?: Array<string>}} [options] The capabilities to grant, from CAPABILITIES.
     * @returns {void}
     * @throws {TallykeetError}
     */
    use(addin, options) {
        throw notImplemented('install an add-in');
    }

    /**
     * Ends the session and releases everything it holds. Calling it again is harmless.
     * @returns {void}
     */
    close() {
        this.#closed = true;
    }
}
