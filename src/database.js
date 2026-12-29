// This file is part of Tallykeet
// src/database.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Defines the Database class, which is the interface an application uses to register data and run SQL.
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

import { openRemoteRelation } from './addins/connector.js';
import { runExporter } from './addins/export.js';
import { runImporter } from './addins/import.js';
import { jsonLinesAddin } from './addins/json-lines.js';
import { createAddinStore } from './addins/registry.js';
import { createCatalog } from './catalog/memory-catalog.js';
import { microsOfMilliseconds } from './core/calendar.js';
import { DEFAULT_SCHEMA, RELATION_KINDS } from './core/catalog.js';
import { ERROR_CODES, notImplemented, TallykeetError } from './core/errors.js';
import { FUNCTION_KINDS } from './core/functions.js';
import { matchKey } from './core/names.js';
import { PROFILES } from './core/profiles.js';
import { createTimeZone } from './core/time-zones.js';
import { asAsyncOperator, createExecutionContext, runPlan, runPlanAsync } from './exec/driver.js';
import { createResultCollector } from './exec/result.js';
import { createResultHandle } from './exec/result-handle.js';
import { createChangeCollector } from './exec/stored-rows.js';
import { BUILT_IN_FUNCTIONS } from './functions/builtins.js';
import { createHostCode, createHostFunction } from './functions/host-functions.js';
import { createFunctionRegistry } from './functions/registry.js';
import { createColumnBatchSource } from './sources/column-batches.js';
import { openHostSource } from './sources/host-source.js';
import { createObjectRowsSource } from './sources/object-rows.js';
import { planLines, prepareStatement, RESERVED_FUNCTION_NAMES } from './statement.js';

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

// A statement may use an experimental function unless the host turns that off. The result then carries a diagnostic that names the function.
export const DEFAULT_ALLOW_EXPERIMENTAL = true;

// The profiles that the specification plans and that the engine cannot run yet.
const PLANNED_PROFILES = Object.freeze(['sqlserver', 'oracle', 'postgresql', 'legacy']);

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
 * @property {boolean} [allowExperimental] False to refuse every statement that uses an experimental function, which is one whose
 *     method no statistician has reviewed. Defaults to DEFAULT_ALLOW_EXPERIMENTAL.
 */

/**
 * @typedef {object} ResolvedOptions
 * @property {string} profile
 * @property {string} timeZone
 * @property {Readonly<CalendarSettings>} calendars
 * @property {Readonly<{memoryBytes: number, timeMs: number}>} limits
 * @property {boolean} allowExperimental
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
 * @property {import('./core/types.js').SqlType} type The SQL type. For a TIMESTAMP WITH TIME ZONE it also names the time zone of the session.
 * @property {boolean} nullable False only when no row can be NULL.
 * @property {Array<import('./core/lineage.js').LineageEdge>} lineage The source columns behind this column.
 */

/**
 * The result of one statement. The schema is present even when there are no rows. A statement that changes the session, such as
 * CREATE TABLE, gives a result without columns and rows, and its property change says what it did.
 * @typedef {object} QueryResult
 * @property {Array<ResultColumn>} columns The columns in order.
 * @property {number} rowCount Number of rows.
 * @property {Array<import('./core/diagnostics.js').Diagnostic>} diagnostics Notes about the result.
 * @property {import('./catalog/changes.js').StatementChange|null} change What the statement changed in the session, or null for a statement that returns rows.
 * @property {() => Array<Record<string, unknown>>} toRows Returns the rows as objects keyed by column label. NULL is always null.
 *     A TIMESTAMP WITH TIME ZONE is a JavaScript Date, and a DATE, a TIME, or a TIMESTAMP is text such as "2026-12-31 14:30:00".
 * @property {() => Record<string, unknown>} toColumns Returns the columns as arrays keyed by column label. A column of numbers
 *     with no NULL is a typed array. Every other column is a plain array in which each NULL is null. The arrays belong to the result.
 * @property {(format: string, options?: Record<string, unknown>, settings?: ExportSettings) => Promise<string|Uint8Array>} export Writes the
 *     rows in a format that an exporter knows, such as "jsonl", and returns text or bytes. The options are those of the exporter.
 *     The limits of the Database apply. It throws a TallykeetError for an unknown format and for a value that the format cannot hold.
 */

/**
 * A result that stays in the engine. It suits a table on a page that shows a few rows at a time. The handle keeps the rows in memory until
 * it is closed, or until the Database is closed.
 * @typedef {object} ResultHandle
 * @property {Array<ResultColumn>} columns The columns in order.
 * @property {number} rowCount Number of rows of the whole result.
 * @property {Array<import('./core/diagnostics.js').Diagnostic>} diagnostics Notes about the result.
 * @property {(offset: number, count: number) => Promise<Array<Record<string, unknown>>>} page Returns up to count rows after the first offset rows, in the
 *     form that toRows gives. A page behind the end is empty. It throws an error with the code INVALID_ARGUMENT for a closed result.
 * @property {QueryResult['export']} export Writes all rows of the result, as export of a QueryResult does.
 * @property {() => Promise<void>} close Gives the memory back. Closing twice is harmless.
 */

/**
 * @typedef {object} ExportSettings
 * @property {import('./core/platform.js').CancelSignal} [signal] Stops the export early.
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
 * Creates a function that reads a clock on its first call and returns that reading on every later call, so
 * that every part of one statement sees the same instant.
 * @param {import('./core/platform.js').Clock} clock
 * @returns {() => number} Returns microseconds since 1970-01-01 UTC.
 */
function oneReading(clock) {
    /** @type {number|null} */
    let reading = null;
    return () => {
        if (reading === null) {
            /** @type {unknown} */
            let given;
            /** @type {unknown} */
            let cause;
            try {
                given = clock.now();
            } catch (error) {
                cause = error;
            }
            reading = typeof given === 'number' ? microsOfMilliseconds(given) : null;
            if (reading === null) {
                throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'The clock of the Database gave no time in the years 1 to 9999.',
                    { suggestion: 'The now function of the option clock has to return milliseconds since 1970-01-01 UTC, as Date.now does.', cause });
            }
        }
        return reading;
    };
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
    const allowExperimental = options.allowExperimental ?? DEFAULT_ALLOW_EXPERIMENTAL;
    if (typeof allowExperimental !== 'boolean') {
        throw invalidOption('The option allowExperimental must be true or false.');
    }
    return Object.freeze({
        profile,
        allowExperimental,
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

/**
 * Records the active profile on an error of the engine, so that a host can show which rules were in force.
 * @param {unknown} error The error that stopped a statement.
 * @param {string} profile The profile the statement ran under.
 * @returns {unknown} The same error.
 */
function withProfile(error, profile) {
    if (error instanceof TallykeetError && error.profile === undefined) {
        error.profile = profile;
    }
    return error;
}

/**
 * Closes the asynchronous source of a relation that leaves the catalog. A running statement can finish first.
 * @param {import('./core/catalog.js').RelationEntry} [entry]
 */
function retire(entry) {
    if (entry?.source !== undefined && 'asynchronous' in entry.source) {
        entry.source.retire();
    }
}

/**
 * Reads the name of a connector from what registerSource was given.
 * @param {unknown} source
 * @returns {string|undefined} Undefined for a source of the host.
 * @throws {TallykeetError} With the code SOURCE_FAILED when the object throws an error while it is read.
 */
function connectorNamed(source) {
    try {
        const name = source !== null && typeof source === 'object' ? /** @type {{connector?: unknown}} */ (source).connector : undefined;
        return typeof name === 'string' ? name : undefined;
    } catch (error) {
        throw new TallykeetError(ERROR_CODES.SOURCE_FAILED, 'The source that registerSource was given failed while the engine read it.', { cause: error });
    }
}

/* ### Database ### */

/**
 * One session of the engine: a catalog of registered data, and the means to query it.
 *
 * A Database makes no network request, reads no file, and touches no document. It
 * reads only the data that the host registers. Every method that takes SQL text binds
 * values as parameters and never joins them into the text.
 *
 * A Database registers arrays of plain objects as tables, imports text or bytes through an
 * importer, reads rows from an asynchronous source, exports a result through an exporter, and
 * takes functions of the host. It runs queries over tables and views, SHOW, DESCRIBE, and
 * EXPLAIN, and the statements that create and drop tables and views. The method lineage has no
 * behavior yet, and it throws a TallykeetError with the code NOT_IMPLEMENTED.
 */
export class Database {
    /** @type {Readonly<ResolvedOptions>} */
    #options;

    /** @type {boolean} */
    #closed = false;

    /** @type {import('./core/catalog.js').Catalog} */
    #catalog = createCatalog();

    // The data of each registered table, by table name, so that touch can read it again.
    /** @type {Map<string, ReadonlyArray<unknown>>} */
    #registeredData = new Map();

    /** @type {import('./functions/registry.js').FunctionRegistry} */
    #functions = createFunctionRegistry(BUILT_IN_FUNCTIONS, RESERVED_FUNCTION_NAMES);

    /** @type {Set<ResultHandle>} */
    #openResults = new Set();

    /** @type {import('./functions/host-functions.js').HostCode} */
    #hostCode = createHostCode();

    /** @type {import('./core/platform.js').Clock} */
    #clock;

    /** @type {import('./core/time-zones.js').TimeZone} */
    #timeZone;

    /** @type {import('./addins/registry.js').AddinStore} */
    #addins = createAddinStore(this.#functions, this.#hostCode);

    /**
     * @param {DatabaseOptions} [options] Settings for the session.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when an option has a value the engine does not accept.
     */
    constructor(options = {}) {
        this.#options = resolveOptions(options);
        if (options.clock !== undefined && (options.clock === null || typeof options.clock.now !== 'function')) {
            throw invalidOption('The option clock must be an object with a now function that returns milliseconds since 1970-01-01 UTC.');
        }
        this.#clock = options.clock ?? { now: () => Date.now() };
        this.#timeZone = createTimeZone(this.#options.timeZone);
        // The importers that ship with the engine use the same interface as an add-in of the host.
        this.#addins.install(jsonLinesAddin(), [], true);
        if (options.addins !== undefined || options.grants !== undefined) {
            if (!Array.isArray(options.addins ?? []) || !Array.isArray(options.grants ?? [])) {
                throw invalidOption('The options addins and grants must each be a list.');
            }
            for (const addin of options.addins ?? []) {
                this.#addins.install(addin, options.grants ?? []);
            }
        }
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
     * Makes data available to queries under a name. An array of plain objects is read in
     * place and is not copied: each object is a row, and each key is a column. The engine
     * inspects every row once to learn the columns and their types.
     * @param {string} name The table name. Names are matched without regard to letter case.
     * @param {unknown} data An array of plain objects. Other kinds of value are not accepted yet.
     * @param {{schema?: Record<string, string>, copy?: boolean}} [options] A declared schema and whether to copy the data. Neither is built yet.
     * @returns {{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number}} The schema and the revision of the new table.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT for a name that is already taken, and
     *     NOT_IMPLEMENTED for data that the engine cannot store yet.
     */
    register(name, data, options) {
        this.#checkOpen();
        this.#checkTableName(name);
        if (options !== undefined && options !== null && (options.schema !== undefined || options.copy !== undefined)) {
            throw notImplemented('apply a declared schema or copy registered data');
        }
        this.#checkNameIsFree(name, 'Call replace to give the table new data, or call unregister first.');
        return this.#store(name, data, 1);
    }

    /**
     * Makes rows available that the engine reads asynchronously, each time a statement needs them. The rows come from
     * a source that the host wrote, or from a relation of an installed connector. The source states the columns, and
     * the engine checks every batch against them. Only query can read such a table, and querySync refuses it.
     *
     * The engine closes a source of the host after unregister, replace, or close, as soon as no statement reads it, and also when
     * the registration fails after the source was asked for its columns. A second call for a relation of a
     * connector asks for its columns again and publishes a new revision.
     * @param {string} name The table name. For a connector it is the name of the relation, and a statement reads it as "connector.name".
     * @param {import('./core/sources.js').AsyncSource|{connector: string}} source The source, or the name of the connector that has the relation.
     * @param {{signal?: import('./core/platform.js').CancelSignal}} [options] A signal that stops the registration early.
     * @returns {Promise<{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number}>} The columns and the revision of the table.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT for a name that is taken, an unknown connector, or a value that is no source,
     *     CAPABILITY_NOT_GRANTED for a connector without the grant "network", SOURCE_FAILED for a source that fails, RESOURCE_LIMIT, and CANCELLED.
     */
    async registerSource(name, source, options) {
        this.#checkOpen();
        this.#checkTableName(name);
        const { context } = createExecutionContext({ signal: options?.signal, clock: this.#clock, limits: this.#options.limits });
        const connectorName = connectorNamed(source);
        const connector = connectorName === undefined ? undefined : this.#addins.connector(connectorName);
        if (connectorName !== undefined && connector === undefined) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'No installed add-in supplies a connector with the name that registerSource was given.',
                { suggestion: 'Install the add-in with use, and pass the name of its connector, such as { connector: "warehouse" }.' });
        }
        if (connector === undefined) {
            this.#checkNameIsFree(name, 'Call unregister first, or use another name.');
        }
        const opened = await (connector === undefined ? openHostSource(name, source, context) : openRemoteRelation(connector, name, context));
        try {
            // The source took its time, so the session is checked again before the table is added.
            this.#checkOpen();
            if (connector === undefined) {
                this.#checkNameIsFree(name, 'Call unregister first, or use another name.');
            }
        } catch (error) {
            opened.retire();
            throw error;
        }
        const { schema } = opened.describe();
        const schemaName = connector === undefined ? DEFAULT_SCHEMA : connector.name;
        const revision = (this.#catalog.get(name, schemaName)?.revision ?? 0) + 1;
        this.#catalog.put({
            schema: schemaName,
            name,
            kind: connector === undefined ? RELATION_KINDS.TABLE : RELATION_KINDS.REMOTE,
            columns: schema.map((column) => ({ ...column })),
            revision,
            hidden: false,
            source: opened
        });
        return { schema, revision };
    }

    /**
     * Replaces the data of a registered table in one step, as a new revision.
     * A query that is running keeps the revision it started with.
     * @param {string} name The table name.
     * @param {unknown} data The new data, in any form that register accepts.
     * @returns {{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number}} The schema and the new revision.
     * @throws {TallykeetError} With the code UNKNOWN_RELATION when no table has the name.
     */
    replace(name, data) {
        this.#checkOpen();
        const existing = this.#existingTable(name);
        const stored = this.#store(existing.name, data, existing.revision + 1);
        retire(existing);
        return stored;
    }

    /**
     * Removes a table, also one that a view reads. The view then cannot be read until a table with the name exists again.
     * @param {string} name The table name.
     * @returns {boolean} False when there was no such table.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when the Database is closed or the name belongs to a view.
     */
    unregister(name) {
        this.#checkOpen();
        this.#checkTableName(name);
        this.#checkIsNoView(this.#catalog.get(name));
        this.#registeredData.delete(matchKey(name));
        retire(this.#catalog.get(name));
        return this.#catalog.remove(name);
    }

    /**
     * Publishes a new revision of a table whose data the host changed in place. The engine
     * inspects the data again, so the columns and their types can differ afterward.
     * @param {string} name The table name.
     * @returns {number} The new revision.
     * @throws {TallykeetError} With the code UNKNOWN_RELATION when no table has the name.
     */
    touch(name) {
        this.#checkOpen();
        const existing = this.#existingTable(name);
        const data = this.#registeredData.get(matchKey(existing.name));
        if (data === undefined) {
            // The engine holds the rows of an imported table itself, and an asynchronous source is asked for its rows by every statement.
            this.#catalog.put({ ...existing, revision: existing.revision + 1 });
            return existing.revision + 1;
        }
        return this.#store(existing.name, data, existing.revision + 1).revision;
    }

    /**
     * Runs one statement and collects its result. The engine pauses at regular intervals,
     * so that other work can run and a request to cancel can arrive.
     * @param {string} sql One SQL statement.
     * @param {Array<unknown>|Record<string, unknown>} [params] Values for the statement's parameters: an array for ? and $1, and an
     *     object for :name and @name. A value can never stand for a name or for SQL syntax.
     * @param {QueryOptions} [options] Profile, cancellation, and result limits for this statement.
     * @returns {Promise<QueryResult>} The result.
     * @throws {TallykeetError} For a statement that is wrong or not built, for cancellation, and for a limit that was passed.
     */
    async query(sql, params, options) {
        const profile = this.#profileOf(options);
        try {
            const statement = this.#prepare(sql, params, options, profile);
            await this.#runAsync(statement);
            return statement.collector.finish([...statement.prepared.diagnostics, ...statement.run.diagnostics]);
        } catch (error) {
            throw withProfile(error, profile);
        }
    }

    /**
     * Runs one statement as query does, and keeps its rows in the engine. The host reads them one page at a time.
     * @param {string} sql One SQL statement that returns rows.
     * @param {Array<unknown>|Record<string, unknown>} [params] Values for the statement's parameters, as for query.
     * @param {QueryOptions} [options] Profile, cancellation, and result limits for this statement.
     * @returns {Promise<ResultHandle>} The handle of the result. Close it when you no longer need it.
     * @throws {TallykeetError} As query does, and with the code INVALID_ARGUMENT for a statement that returns no rows, such as CREATE TABLE.
     */
    async openResult(sql, params, options) {
        const profile = this.#profileOf(options);
        try {
            const { prepared, run, collector, exportRows } = this.#prepare(sql, params, options, profile);
            if (!('finishTable' in collector)) {
                throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'openResult needs a statement that returns rows, and this one changes the session.', { suggestion: 'Run the statement with query.' });
            }
            await this.#runAsync({ prepared, run, collector });
            // The statement took its time, and a handle of a closed Database would never be closed.
            this.#checkOpen();
            const { vectors, rowCount } = collector.finishTable();
            const handle = createResultHandle({ schema: prepared.columns, vectors, rowCount }, [...prepared.diagnostics, ...run.diagnostics], exportRows, (closed) => this.#openResults.delete(closed));
            this.#openResults.add(handle);
            return handle;
        } catch (error) {
            throw withProfile(error, profile);
        }
    }

    /**
     * Runs one statement on the calling thread, without pauses. It accepts only sources
     * that answer on the calling thread, and it refuses a plan that needs any other kind.
     * @param {string} sql One SQL statement.
     * @param {Array<unknown>|Record<string, unknown>} [params] Values for the statement's parameters, as for query.
     * @param {QueryOptions} [options] Profile, cancellation, and result limits for this statement.
     * @returns {QueryResult} The result.
     * @throws {TallykeetError} For a statement that is wrong or not built, for cancellation, and for a limit that was passed.
     */
    querySync(sql, params, options) {
        const profile = this.#profileOf(options);
        try {
            const statement = this.#prepare(sql, params, options, profile);
            if (statement.prepared.asynchronous.length > 0) {
                throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT,
                    `querySync cannot read the table "${statement.prepared.asynchronous[0]}", because its source answers asynchronously.`,
                    { suggestion: 'Run the statement with query, which waits for the source.' });
            }
            runPlan(statement.prepared.root, statement.run.context, (batch) => statement.collector.add(batch));
            return statement.collector.finish([...statement.prepared.diagnostics, ...statement.run.diagnostics]);
        } catch (error) {
            throw withProfile(error, profile);
        }
    }

    /**
     * Reports the output columns of a statement, their types, and their lineage, and the
     * relations the statement reads. It runs nothing and reads no data.
     * @param {string} sql One SQL statement.
     * @param {{profile?: string, params?: Array<unknown>|Record<string, unknown>}} [options] The profile to read the statement
     *     under, and the values of its parameters. The type of a value decides the types of the columns that use it.
     * @returns {{columns: Array<ResultColumn>, relations: Array<string>, baseSources: Array<string>}} The description. The base
     *     sources are the tables among the relations, also those that only a view reads. A statement that changes the session has no columns.
     * @throws {TallykeetError} For everything that would also stop the statement before it reads data.
     */
    describe(sql, options) {
        const { columns, relations, baseSources } = this.#inspect(sql, options);
        return { columns, relations, baseSources };
    }

    /**
     * Returns the plan of a statement as text and as a tree. It runs nothing and reads no data.
     * The plan holds the names of tables, columns, and functions, and no value.
     * @param {string} sql One SQL statement, without the word EXPLAIN.
     * @param {{profile?: string, params?: Array<unknown>|Record<string, unknown>}} [options] The profile to read the statement
     *     under, and the values of its parameters.
     * @returns {{text: string, tree: import('./plan/planner.js').PlanNode}} The plan. In the text, a step stands above the step whose rows it reads.
     * @throws {TallykeetError} For everything that would also stop the statement before it reads data.
     */
    explain(sql, options) {
        const { tree } = this.#inspect(sql, options);
        return { text: planLines(tree).join('\n'), tree };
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
     * Registers a scalar function written in JavaScript. Only the host can do this. A name can be registered once, and the
     * name of a function of the engine is refused.
     * @param {string} name The function name, in letters, digits, and underscores. Statements find it without regard to letter case.
     * @param {import('./core/functions.js').FunctionSignature} signature The keys args and returns, and if needed deterministic and onNull.
     * @param {Function} implementation Takes one value for each argument, in the form that a result has, and returns one value.
     *     The engine calls it once for each row, not for a row with a NULL unless onNull is "call", and checks what it returns.
     * @returns {void}
     * @throws {TallykeetError} With the code INVALID_ARGUMENT for a name that is taken or a signature that is wrong, and
     *     NOT_IMPLEMENTED for a part of a signature that is not built. A statement that calls a function which fails ends with FUNCTION_FAILED.
     */
    registerFunction(name, signature, implementation) {
        this.#registerFunction(FUNCTION_KINDS.SCALAR, name, signature, implementation);
    }

    /**
     * Registers an aggregate written in JavaScript. Only the host can do this.
     * @param {string} name The function name.
     * @param {import('./core/functions.js').FunctionSignature} signature Argument and result types.
     * @param {import('./core/functions.js').ReducerAggregate|import('./core/functions.js').IncrementalAggregate<unknown>} implementation
     *     One function from the values of a group, without its NULLs, to a result. A group without a value gives NULL, and the function is
     *     not called for it. An object with init, step, merge, and final is not accepted yet.
     * @returns {void}
     * @throws {TallykeetError} As registerFunction does.
     */
    registerAggregate(name, signature, implementation) {
        this.#registerFunction(FUNCTION_KINDS.AGGREGATE, name, signature, implementation);
    }

    /**
     * Registers a table function written in JavaScript. Only the host can do this.
     * @param {string} name The function name.
     * @param {import('./core/functions.js').FunctionSignature} signature The keys args and columns, and if needed deterministic and onNull.
     * @param {Function} implementation Returns an array of plain objects or a generator of them, with one object for each row and
     *     one key for each column. Columns, batches, and sources are not accepted yet.
     * @returns {void}
     * @throws {TallykeetError} As registerFunction does.
     */
    registerTableFunction(name, signature, implementation) {
        this.#registerFunction(FUNCTION_KINDS.TABLE, name, signature, implementation);
    }

    /**
     * @param {string} kind One of FUNCTION_KINDS.
     * @param {unknown} name
     * @param {unknown} signature
     * @param {unknown} implementation
     */
    #registerFunction(kind, name, signature, implementation) {
        this.#checkOpen();
        this.#functions.add(createHostFunction(kind, name, signature, implementation, this.#hostCode));
    }

    /**
     * Installs an add-in and grants it the capabilities it needs. Only the host can do this.
     * @param {import('./core/addins.js').Addin} addin The add-in.
     * @param {{grants?: Array<string>}} [options] The capabilities to grant, from CAPABILITIES.
     * @returns {void}
     * @throws {TallykeetError}
     */
    use(addin, options) {
        this.#checkOpen();
        const grants = options !== undefined && options !== null && options.grants !== undefined ? options.grants : [];
        if (!Array.isArray(grants)) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'The option grants must be a list of capabilities, such as ["network"].');
        }
        this.#addins.install(addin, grants);
    }

    /**
     * Reads text or bytes in a format that an importer knows and keeps the rows as a table.
     * The engine checks every column that the importer returns and stores its own copy, so
     * the input can be dropped afterward. The limits of the Database apply to the import.
     * @param {string} name The name of the new table. Names are matched without regard to letter case.
     * @param {string|Uint8Array|AsyncIterable<Uint8Array>} input The content of a file as text, as bytes, or as a stream of bytes.
     *     The host fetches or opens the file. The engine never does.
     * @param {{format: string, options?: Record<string, unknown>, signal?: import('./core/platform.js').CancelSignal}} settings
     *     The name of the format, such as "jsonl", the options of its importer, and a signal that stops the import early.
     * @returns {Promise<{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number, rowCount: number}>}
     *     The columns of the new table, its revision, and the number of rows.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT for a name that is taken or a format that no importer has,
     *     SOURCE_FAILED for an input or an importer that fails, RESOURCE_LIMIT, and CANCELLED. No message holds a value from the input.
     */
    async import(name, input, settings) {
        this.#checkOpen();
        this.#checkTableName(name);
        const format = settings !== undefined && settings !== null ? settings.format : undefined;
        const installed = typeof format === 'string' ? this.#addins.importer(format) : undefined;
        if (installed === undefined) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'An import needs the option format with the name of a format that an importer reads.',
                { suggestion: `The formats are: ${this.#addins.formats().join(', ')}. For example, pass { format: 'jsonl' }.` });
        }
        const importerOptions = settings.options ?? {};
        if (importerOptions === null || typeof importerOptions !== 'object' || Array.isArray(importerOptions)) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'The option options of an import must be an object with the options of the importer.');
        }
        const checkName = () => this.#checkNameIsFree(name, 'Call unregister first, or import under another name.');
        checkName();
        const { context } = createExecutionContext({ signal: settings.signal, clock: this.#clock, limits: this.#options.limits });
        // An importer gets its own copy of the options, so that it cannot change the object of the host.
        const table = await runImporter(installed, input, { ...importerOptions }, context);
        // The import paused, so the name is checked again before the table is added.
        this.#checkOpen();
        checkName();
        this.#catalog.put({
            schema: DEFAULT_SCHEMA,
            name,
            kind: RELATION_KINDS.TABLE,
            columns: table.schema.map((column) => ({ name: column.name, type: column.type, nullable: column.nullable })),
            revision: 1,
            hidden: false,
            source: createColumnBatchSource(table.schema, table.batches, table.rowCount)
        });
        return { schema: table.schema, revision: 1, rowCount: table.rowCount };
    }

    /**
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when close has been called, or when a function of the host
     *     makes the call while a statement runs the function.
     */
    #checkOpen() {
        this.#checkIsNoCallback();
        if (this.#closed) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'This Database is closed.',
                { suggestion: 'Create a new Database to register data or run statements.' });
        }
    }

    /**
     * Refuses a call from a function of the host that a statement is running.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT.
     */
    #checkIsNoCallback() {
        const running = this.#hostCode.running();
        if (running !== null) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `The function ${running} called the Database while a statement was running the function.`,
                { suggestion: 'Pass the function what it needs through its arguments, or read the data before you run the statement.' });
        }
    }

    /**
     * @param {unknown} name The table name the caller gave.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when the name is not text or is blank.
     */
    #checkTableName(name) {
        if (typeof name !== 'string' || name.trim() === '') {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'A table name must be text with at least one character that is not a space.');
        }
    }

    /**
     * Writes the rows of a result in the format of an exporter.
     * @param {import('./addins/export.js').ResultTable} table
     * @param {string} format The name of the format.
     * @param {Record<string, unknown>} [options] The options of the exporter.
     * @param {ExportSettings} [settings]
     * @returns {Promise<string|Uint8Array>}
     * @throws {TallykeetError}
     */
    async #export(table, format, options, settings) {
        const installed = typeof format === 'string' ? this.#addins.exporter(format) : undefined;
        if (installed === undefined) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'An export needs the name of a format that an exporter writes.',
                { suggestion: `The formats are: ${this.#addins.exportFormats().join(', ')}. For example, call result.export('jsonl').` });
        }
        const exporterOptions = options ?? {};
        if (typeof exporterOptions !== 'object' || Array.isArray(exporterOptions)) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'The options of an export must be an object with the options of the exporter.');
        }
        const { context } = createExecutionContext({ signal: settings?.signal, clock: this.#clock, limits: this.#options.limits });
        // An exporter gets its own copy of the options, so that it cannot change the object of the host.
        return runExporter(installed, table, { ...exporterOptions }, context);
    }

    /**
     * @param {string} name The table name the caller gave.
     * @returns {import('./core/catalog.js').RelationEntry} The table.
     * @throws {TallykeetError} With the code UNKNOWN_RELATION when no table has the name.
     */
    #existingTable(name) {
        this.#checkTableName(name);
        const existing = this.#catalog.get(name);
        if (existing === undefined) {
            throw new TallykeetError(ERROR_CODES.UNKNOWN_RELATION, `There is no table named "${name}".`,
                { suggestion: 'Call register to add the table first.' });
        }
        this.#checkIsNoView(existing);
        return existing;
    }

    /**
     * @param {string} name The name of a new table.
     * @param {string} suggestion What the caller can do when a table has the name.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when the name is taken.
     */
    #checkNameIsFree(name, suggestion) {
        const existing = this.#catalog.get(name);
        this.#checkIsNoView(existing);
        if (existing !== undefined) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `A table named "${name}" already exists.`, { suggestion });
        }
    }

    /**
     * @param {import('./core/catalog.js').RelationEntry|undefined} entry What the catalog holds under the name that the caller gave.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT for a view, because a method that takes the name of a table never changes one.
     */
    #checkIsNoView(entry) {
        if (entry !== undefined && entry.kind === RELATION_KINDS.VIEW) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `The name "${entry.name}" belongs to a view.`,
                { suggestion: 'Use another name, or remove the view with the statement DROP VIEW.' });
        }
    }

    /**
     * Inspects data and puts it into the catalog as one revision of a table.
     * @param {string} name The table name as it is shown.
     * @param {unknown} data The data the caller gave.
     * @param {number} revision The revision this data becomes.
     * @returns {{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number}}
     * @throws {TallykeetError} With the code NOT_IMPLEMENTED for data that the engine cannot store yet.
     */
    #store(name, data, revision) {
        if (!Array.isArray(data)) {
            throw notImplemented('register this kind of value as a table', { suggestion: 'Register an array of plain objects, with one object for each row.' });
        }
        const source = createObjectRowsSource(name, data);
        const schema = source.describe().schema;
        this.#catalog.put({
            schema: DEFAULT_SCHEMA,
            name,
            kind: RELATION_KINDS.TABLE,
            columns: schema.map((column) => ({ name: column.name, type: column.type, nullable: column.nullable })),
            revision,
            hidden: false,
            source
        });
        this.#registeredData.set(matchKey(name), data);
        return { schema, revision };
    }

    /**
     * @param {QueryOptions} [options] The options of one statement.
     * @returns {string} The profile the statement runs under.
     */
    #profileOf(options) {
        return options !== undefined && options !== null && options.profile !== undefined ? options.profile : this.#options.profile;
    }

    /**
     * Checks the arguments of a statement, plans it, and creates what running it needs.
     * @param {string} sql One SQL statement.
     * @param {Array<unknown>|Record<string, unknown>|undefined} params The parameters the caller gave.
     * @param {QueryOptions|undefined} options The options the caller gave.
     * @param {string} profile The profile the statement runs under.
     * @returns {{prepared: import('./statement.js').PreparedStatement, run: ReturnType<typeof createExecutionContext>, collector: ReturnType<typeof createResultCollector>|ReturnType<typeof createChangeCollector>, exportRows: import('./exec/result.js').ExportTable}}
     * @throws {TallykeetError}
     */
    #prepare(sql, params, options, profile) {
        this.#checkOpen();
        this.#checkProfile(profile);
        const maxRows = options !== undefined && options !== null ? options.maxRows : undefined;
        if (maxRows !== undefined && (typeof maxRows !== 'number' || !Number.isInteger(maxRows) || maxRows < 0)) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'The option maxRows must be a whole number that is not negative.');
        }
        // The context is created first, so that the time limit also covers parsing, binding, and planning.
        const run = createExecutionContext({
            signal: options !== undefined && options !== null ? options.signal : undefined,
            clock: this.#clock,
            limits: this.#options.limits
        });
        const prepared = prepareStatement(sql, params, this.#environment(profile));
        /** @type {import('./exec/result.js').ExportTable} */
        const exportRows = (...args) => this.#export(...args);
        const collector = prepared.change === null
            ? createResultCollector(prepared.columns, run.context, maxRows, exportRows)
            : createChangeCollector(prepared.change, run.context, () => this.#checkOpen(), exportRows);
        return { prepared, run, collector, exportRows };
    }

    /**
     * Runs a prepared statement with pauses. A source stays open until the statement has ended, also when its table is removed before the
     * statement reads it.
     * @param {{prepared: import('./statement.js').PreparedStatement, run: ReturnType<typeof createExecutionContext>, collector: {add: (batch: import('./core/columns.js').Batch) => void}}} statement
     * @returns {Promise<void>}
     */
    async #runAsync({ prepared, run, collector }) {
        // Nothing pauses between the lookup of the sources and this line, so no source can be closed in between.
        const releases = prepared.sources.map((source) => source.hold());
        try {
            await runPlanAsync(asAsyncOperator(prepared.root), run.context, (batch) => collector.add(batch));
        } finally {
            releases.forEach((release) => release());
        }
    }

    /**
     * Prepares a statement to look at it and not to run it.
     * @param {string} sql
     * @param {{profile?: string, params?: Array<unknown>|Record<string, unknown>}|undefined} options
     * @returns {import('./statement.js').PreparedStatement}
     * @throws {TallykeetError}
     */
    #inspect(sql, options) {
        const profile = this.#profileOf(options);
        try {
            this.#checkOpen();
            this.#checkProfile(profile);
            return prepareStatement(sql, options !== undefined && options !== null ? options.params : undefined, this.#environment(profile));
        } catch (error) {
            throw withProfile(error, profile);
        }
    }

    /**
     * @param {string} profile The profile that the statement runs under.
     * @returns {import('./plan/binder.js').BindEnvironment} What the binder reads besides the statement.
     */
    #environment(profile) {
        return {
            profile: /** @type {import('./core/profiles.js').Profile} */ (PROFILES.get(profile)),
            profiles: PROFILES,
            catalog: this.#catalog,
            functions: this.#functions,
            timeZone: this.#timeZone,
            weekStart: WEEK_DAYS.indexOf(this.#options.calendars.weekStart),
            now: oneReading(this.#clock),
            allowExperimental: this.#options.allowExperimental
        };
    }

    /**
     * @param {string} profile The profile that a statement asks for.
     * @throws {TallykeetError} With the code NOT_IMPLEMENTED for a planned profile, and INVALID_ARGUMENT for any other name.
     */
    #checkProfile(profile) {
        if (PROFILES.has(profile)) {
            return;
        }
        if (PLANNED_PROFILES.includes(profile)) {
            throw notImplemented(`run a statement under the profile "${profile}"`, { suggestion: `Use the profile "${DEFAULT_PROFILE}".` });
        }
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'The option profile does not name a dialect profile.', { suggestion: `Use the profile "${DEFAULT_PROFILE}".` });
    }

    /**
     * Ends the session and releases everything it holds. Calling it again is harmless.
     * @returns {void}
     */
    close() {
        this.#checkIsNoCallback();
        this.#closed = true;
        this.#catalog.list({ includeHidden: true }).forEach(retire);
        this.#catalog = createCatalog();
        this.#functions = createFunctionRegistry(BUILT_IN_FUNCTIONS, RESERVED_FUNCTION_NAMES);
        this.#addins.close();
        this.#registeredData.clear();
        [...this.#openResults].forEach((handle) => handle.close());
    }
}
