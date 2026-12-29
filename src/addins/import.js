// This file is part of Tallykeet
// src/addins/import.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Runs an importer and checks everything that it returns before the engine keeps it as a table.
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


// An importer is code that the engine did not write, and its input is a file that
// nobody has checked. Nothing that an importer returns is trusted: the schema, every
// batch, and every value are checked here, and the engine keeps its own copy.

import { END_DAY, FIRST_DAY, MICROS_PER_DAY, staysExact } from '../core/calendar.js';
import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { MAX_EXACT_BIGINT, storageOf, typeNamed } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { describeStorage } from '../exec/storage.js';
import { allocateValues, BATCH_ROWS, createValidity, isValid, makeVector, sliceVector, vectorBytes } from '../exec/vectors.js';

/** @typedef {import('../core/columns.js').Batch} Batch */
/** @typedef {import('../core/columns.js').ColumnSchema} ColumnSchema */
/** @typedef {import('./registry.js').InstalledImporter} InstalledImporter */

/**
 * What an import produced.
 * @typedef {object} ImportedTable
 * @property {Array<ColumnSchema>} schema The columns.
 * @property {Array<Batch>} batches The rows, in batches of at most BATCH_ROWS rows. The engine owns every array in them.
 * @property {number} rowCount The number of rows.
 */

const platform = /** @type {import('../core/platform.js').PlatformGlobals} */ (/** @type {unknown} */ (globalThis));

// How long an import works before it lets other work of the page run, in milliseconds.
const PAUSE_INTERVAL_MS = 16;

// The longest single wait of the timer that watches the time limit, in milliseconds.
const MAX_TIMER_WAIT_MS = 3600000;

// The most columns that an imported table may have.
const MAX_COLUMNS = 10000;

// The most rows that an importer may give in one batch. The engine cuts a larger batch into its own size.
const MAX_IMPORTED_BATCH_ROWS = 1048576;

// Rough cost of one stored batch beyond its values, in bytes. It keeps batches without columns from being free.
const BATCH_OVERHEAD_BYTES = 64;

/**
 * Runs an importer over an input and returns the checked rows.
 * @param {InstalledImporter} installed The importer and the add-in that supplied it.
 * @param {unknown} input The input that the host gave: text, bytes, or a stream of bytes.
 * @param {Record<string, unknown>} options The options of the importer.
 * @param {import('../core/operators.js').ExecutionContext} context Supplies the limits, the signal, and the elapsed time of the import.
 * @returns {Promise<ImportedTable>}
 * @throws {TallykeetError} With the code SOURCE_FAILED when the importer fails or returns something
 *     that does not fit its own schema, RESOURCE_LIMIT when a limit is passed, and CANCELLED.
 */
export async function runImporter(installed, input, options, context) {
    const label = `The importer "${installed.name}" of the add-in "${installed.addinName}"`;
    // The errors that this function creates itself. Each one may pass through the code of the importer unchanged.
    /** @type {WeakSet<object>} */
    const ownErrors = new WeakSet();
    const failed = (/** @type {string} */ what, /** @type {unknown} */ cause) => {
        const error = new TallykeetError(ERROR_CODES.SOURCE_FAILED, `${label} ${what}`, { cause });
        ownErrors.add(error);
        return error;
    };
    const own = (/** @type {{code: string, category: string}} */ definition, /** @type {string} */ message, /** @type {string|undefined} */ suggestion = undefined, /** @type {unknown} */ cause = undefined) => {
        const error = new TallykeetError(definition, message, { suggestion, cause });
        ownErrors.add(error);
        return error;
    };
    let heldBytes = 0;
    const hold = (/** @type {number} */ bytes) => {
        heldBytes += bytes;
        if (heldBytes > context.limits.memoryBytes) {
            throw own(ERROR_CODES.RESOURCE_LIMIT, `The import needs more memory than the limit of ${context.limits.memoryBytes} bytes.`,
                'Import a smaller input, or raise limits.memoryBytes in the options of the Database.');
        }
    };
    const check = () => {
        if (context.signal !== undefined && context.signal.aborted) {
            throw own(ERROR_CODES.CANCELLED, 'The import was cancelled before it finished.');
        }
        if (context.elapsedMs() > context.limits.timeMs) {
            throw own(ERROR_CODES.RESOURCE_LIMIT, `The import ran longer than the time limit of ${context.limits.timeMs} milliseconds.`,
                'Import a smaller input, or raise limits.timeMs in the options of the Database.');
        }
    };

    /**
     * Runs a step of the importer. An error that this function created passes, and so does an error of a
     * built-in importer, because its message is written for a person. Any other error can hold a value from
     * the input in its message, so it is kept as the cause and a safe message is shown. The class of an
     * error proves nothing here, because the code of a host can create a TallykeetError too. An error of
     * the host's stream never reaches a built-in importer as it is: countInput replaces it first.
     * @template T
     * @param {string} step What the importer was doing, for the message.
     * @param {() => T|Promise<T>} work
     * @returns {Promise<T>}
     */
    const guarded = async (step, work) => {
        try {
            return await work();
        } catch (error) {
            if (error instanceof TallykeetError && (installed.builtIn || ownErrors.has(error))) {
                throw error;
            }
            throw failed(`failed while it ${step}.`, error);
        }
    };

    // The importer works for a while and then lets other work of the page run, as the driver of a statement does.
    let lastPause = context.elapsedMs();
    const pause = async () => {
        const setTimer = platform.setTimeout;
        if (setTimer !== undefined && context.elapsedMs() - lastPause >= PAUSE_INTERVAL_MS) {
            await new Promise((resolve) => { setTimer(() => resolve(undefined), 0); });
            lastPause = context.elapsedMs();
        }
        check();
    };

    // The source that the importer opened, and whether its close function was called. The import calls close once,
    // also when it ends while the importer still waits for something.
    /** @type {{close?: () => Promise<void>}|null} */
    let opened = null;
    let closing = false;
    const closeSource = () => {
        if (opened === null || closing) {
            return Promise.resolve();
        }
        closing = true;
        const source = opened;
        // A failure to close must not hide the outcome of the import.
        return Promise.resolve().then(() => (typeof source.close === 'function' ? source.close() : undefined)).then(() => undefined, () => undefined);
    };

    // Tells a stream of the host that nobody reads on. It does nothing for text and bytes.
    let releaseInput = () => {};

    const work = async () => {
        check();
        const { value: counted, release } = countInput(input, hold, pause, own);
        releaseInput = release;
        // An importer can count what it holds in between and can ask whether to go on. A count that is not a number of bytes is refused.
        /** @type {import('../core/addins.js').ImportContext} */
        const importContext = Object.freeze({
            reserve(bytes) {
                if (typeof bytes !== 'number' || !(bytes >= 0) || bytes === Infinity) {
                    throw failed('counted an amount of memory that is not a number of bytes.', undefined);
                }
                hold(bytes);
            },
            check,
            pause
        });
        const source = await guarded('opened its input', () => installed.open.call(installed.importer, /** @type {any} */ (counted), options, importContext));
        if (source === null || typeof source !== 'object' || typeof source.describe !== 'function' || typeof source.scan !== 'function') {
            throw failed('returned no source. Its open function must return an object with the functions describe and scan.', undefined);
        }
        opened = source;
        try {
            const description = await guarded('described its columns', () => source.describe());
            const schema = checkSchema(description, failed);
            check();
            const scan = await guarded('started to read', () => source.scan({ columns: schema.map((column) => column.name), signal: context.signal, reserve: importContext.reserve }));
            if (scan === null || typeof scan !== 'object' || scan.batches === null || typeof scan.batches !== 'object') {
                throw failed('returned no batches from its scan function.', undefined);
            }
            /** @type {Array<Batch>} */
            const batches = [];
            let rowCount = 0;
            await guarded('read its input', async () => {
                for await (const batch of scan.batches) {
                    await pause();
                    const copy = copyBatch(batch, schema, failed, hold);
                    hold(BATCH_OVERHEAD_BYTES * Math.ceil(copy.length / BATCH_ROWS));
                    for (let start = 0; start < copy.length; start += BATCH_ROWS) {
                        const end = Math.min(start + BATCH_ROWS, copy.length);
                        batches.push(copy.length <= BATCH_ROWS ? copy : { length: end - start, columns: copy.columns.map((column) => sliceVector(column, start, end)) });
                    }
                    rowCount += copy.length;
                }
            });
            check();
            return { schema, batches, rowCount };
        } finally {
            await closeSource();
        }
    };
    // A stream or an importer can wait without end. The import then still ends when it is cancelled or when
    // its time is up, because the work races against this promise, which only ever fails.
    /** @type {(error: TallykeetError) => void} */
    let interrupt = () => undefined;
    const interrupted = new Promise((_, reject) => { interrupt = reject; });
    interrupted.catch(() => undefined);
    const onAbort = () => interrupt(own(ERROR_CODES.CANCELLED, 'The import was cancelled before it finished.'));
    // A platform timer cannot wait longer than about 24 days, so a long time limit is watched in shorter waits.
    /** @type {unknown} */
    let timer;
    const watchTime = () => {
        const remaining = context.limits.timeMs - context.elapsedMs();
        if (remaining < 0) {
            interrupt(own(ERROR_CODES.RESOURCE_LIMIT, `The import ran longer than the time limit of ${context.limits.timeMs} milliseconds.`,
                'Import a smaller input, or raise limits.timeMs in the options of the Database.'));
        } else if (platform.setTimeout !== undefined) {
            timer = platform.setTimeout(watchTime, Math.min(remaining + 1, MAX_TIMER_WAIT_MS));
        }
    };
    watchTime();
    if (context.signal !== undefined) {
        context.signal.addEventListener('abort', onAbort);
    }
    try {
        // Every reading of an object of the importer happens inside this boundary. A property of such an object can
        // be a getter that throws, so a check outside a guarded step can fail with a foreign error as well.
        return await guarded('worked', () => Promise.race([work(), /** @type {Promise<never>} */ (interrupted)]));
    } finally {
        if (context.signal !== undefined) {
            context.signal.removeEventListener('abort', onAbort);
        }
        if (timer !== undefined && platform.clearTimeout !== undefined) {
            platform.clearTimeout(timer);
        }
        // When the import ended while the importer still waited, the work never reached its own call of close.
        // The import does not wait for the answer, which may never come. A stream whose next piece never came is
        // told the same way that nobody reads on.
        closeSource();
        releaseInput();
    }
}

/**
 * Counts the size of an input toward the memory limit of the import. Text and bytes are counted
 * at once. A stream is counted piece by piece as the importer reads it.
 * @param {unknown} input
 * @param {(bytes: number) => void} hold Counts bytes and throws when the limit is passed.
 * @param {() => Promise<void>} pause Lets other work run when the import has worked for a while, and throws when the import was cancelled or ran too long.
 * @param {(definition: {code: string, category: string}, message: string, suggestion?: string, cause?: unknown) => TallykeetError} own Creates an error that passes through the importer unchanged.
 * @returns {{value: unknown, release: () => void}} The input to give to the importer, and a function that tells a stream that nobody reads on. The function can be called more than once.
 */
function countInput(input, hold, pause, own) {
    if (typeof input === 'string') {
        hold(2 * input.length);
        return { value: input, release: () => {} };
    }
    if (input instanceof Uint8Array) {
        hold(input.byteLength);
        return { value: input, release: () => {} };
    }
    // The stream is code of the host. Whatever it throws can hold a value from the file, whatever the class of
    // the error, so the importer gets a safe error in its place and the original is kept as the cause.
    const streamFailed = (/** @type {unknown} */ cause) => own(ERROR_CODES.SOURCE_FAILED, 'The stream that the host gave for the import failed while it was read.', undefined, cause);
    let isStream = false;
    try {
        isStream = input !== null && typeof input === 'object' && typeof /** @type {{[Symbol.asyncIterator]?: unknown}} */ (input)[Symbol.asyncIterator] === 'function';
    } catch (error) {
        throw streamFailed(error);
    }
    if (!isStream) {
        throw own(ERROR_CODES.INVALID_ARGUMENT, 'The input of an import must be text, a Uint8Array of bytes, or a stream that gives Uint8Array pieces.');
    }
    /** @type {AsyncIterator<unknown> | undefined} */
    let opened;
    let released = false;
    const release = () => {
        const pieces = opened;
        if (pieces === undefined || released) {
            return;
        }
        released = true;
        // The import does not wait for the answer, which may never come. Reading the function and calling it
        // both happen inside the promise, so a failure of either changes nothing about the import.
        Promise.resolve().then(() => {
            const end = pieces.return;
            return typeof end === 'function' ? end.call(pieces) : undefined;
        }).catch(() => undefined);
    };
    const value = (async function* countedPieces() {
        /** @type {AsyncIterator<unknown>} */
        let pieces;
        try {
            pieces = /** @type {AsyncIterable<unknown>} */ (input)[Symbol.asyncIterator]();
        } catch (error) {
            throw streamFailed(error);
        }
        opened = pieces;
        try {
            for (;;) {
                let done;
                let isBytes = false;
                /** @type {unknown} */
                let piece;
                // The answer of the stream is an object of the host as well, so its properties are read in here.
                try {
                    const step = await pieces.next();
                    done = step === null || typeof step !== 'object' || step.done === true;
                    piece = done ? undefined : step.value;
                    isBytes = piece instanceof Uint8Array;
                } catch (error) {
                    throw streamFailed(error);
                }
                if (done) {
                    return;
                }
                // A stream whose pieces are ready at once would otherwise never let a request to cancel arrive.
                await pause();
                if (!isBytes) {
                    throw own(ERROR_CODES.INVALID_ARGUMENT, 'A stream for an import must give Uint8Array pieces, and it gave something else.');
                }
                const bytes = /** @type {Uint8Array} */ (piece);
                hold(bytes.byteLength);
                yield bytes;
            }
        } finally {
            release();
        }
    })();
    return { value, release };
}

/**
 * Checks the schema that an importer states and returns a copy of it.
 * @param {unknown} description What describe returned.
 * @param {(what: string, cause: unknown) => TallykeetError} failed Creates the error that names the importer.
 * @returns {Array<ColumnSchema>}
 */
function checkSchema(description, failed) {
    const stated = description !== null && typeof description === 'object' ? /** @type {{schema?: unknown}} */ (description).schema : undefined;
    if (!Array.isArray(stated) || stated.length > MAX_COLUMNS) {
        throw failed(`stated no list of columns, or more than ${MAX_COLUMNS} columns.`, undefined);
    }
    const names = new Set();
    return stated.map((column) => {
        const name = column !== null && typeof column === 'object' ? column.name : undefined;
        const typeName = column !== null && typeof column === 'object' && column.type !== null && typeof column.type === 'object' ? column.type.name : undefined;
        if (typeof name !== 'string' || name === '' || names.has(name) || typeof column.nullable !== 'boolean') {
            throw failed('stated a column without a name, two columns with one name, or a column that does not say whether it can be NULL.', undefined);
        }
        names.add(name);
        try {
            const type = typeNamed(typeof typeName === 'string' ? typeName : '');
            if (describeStorage(type).parts !== null) {
                throw notImplemented(`import a column of the type ${type.name}`);
            }
            // A column of the type NULL holds no value in any row, whatever the importer says about it.
            return { name, type, nullable: column.nullable || type.name === SQL_TYPES.NULL };
        } catch (error) {
            throw failed(`stated a type for the column "${name}" that the engine cannot store yet.`, undefined);
        }
    });
}

/**
 * Checks one batch against the schema and copies it, so that the importer cannot change it afterward.
 * @param {unknown} batch What the importer gave.
 * @param {ReadonlyArray<ColumnSchema>} schema
 * @param {(what: string, cause: unknown) => TallykeetError} failed Creates the error that names the importer.
 * @param {(bytes: number) => void} hold Counts the memory of the copy and throws when the limit is passed.
 * @returns {Batch}
 */
function copyBatch(batch, schema, failed, hold) {
    const given = /** @type {{length?: unknown, columns?: unknown}} */ (batch !== null && typeof batch === 'object' ? batch : {});
    const length = given.length;
    if (typeof length !== 'number' || !Number.isInteger(length) || length < 0 || !Array.isArray(given.columns) || given.columns.length !== schema.length) {
        throw failed(`returned a batch that does not have a row count and exactly the ${schema.length} columns of its schema.`, undefined);
    }
    if (length > MAX_IMPORTED_BATCH_ROWS) {
        throw failed(`returned a batch with more than ${MAX_IMPORTED_BATCH_ROWS} rows. It has to give its rows in smaller batches.`, undefined);
    }
    const givenColumns = /** @type {Array<unknown>} */ (given.columns);
    const columns = schema.map((column, index) => {
        const vector = /** @type {import('../core/columns.js').ColumnVector} */ (givenColumns[index]);
        const wrong = (/** @type {string} */ what) => failed(`returned a column "${column.name}" ${what}`, undefined);
        if (vector === null || typeof vector !== 'object' || vector.type === null || typeof vector.type !== 'object' || vector.type.name !== column.type.name) {
            throw wrong(`that does not have the type ${column.type.name} of its schema.`);
        }
        const storage = storageOf(column.type);
        const values = vector.values;
        const rightArray = storage === 'strings' ? Array.isArray(values)
            : storage === 'float64' ? values instanceof Float64Array
                : storage === 'int32' ? values instanceof Int32Array : values instanceof Uint8Array;
        if (!rightArray) {
            throw wrong(`whose values are not in the kind of array that the type ${column.type.name} needs.`);
        }
        if (vector.length !== length || values.length < length) {
            throw wrong(`with another number of rows than its batch, which has ${length}.`);
        }
        if (vector.validity !== null && !(vector.validity instanceof Uint8Array && vector.validity.byteLength >= (length + 7) >> 3)) {
            throw wrong('whose list of NULL rows is not a Uint8Array with one bit for each row.');
        }
        // The slots of the copy are counted before the copy exists, so that one large batch cannot pass the memory limit unseen.
        const slotBytes = Array.isArray(values) ? 8 * length : /** @type {Uint8Array|Int32Array|Float64Array} */ (values).BYTES_PER_ELEMENT * length;
        hold(slotBytes);
        if (column.type.name === SQL_TYPES.NULL) {
            // Inside the engine, a column of the type NULL marks every row as NULL. The importer's own marks are not used.
            return makeVector(column.type, new Uint8Array(length), createValidity(length, false), length);
        }
        // The copy is taken first and checked afterward, so that no later change of the importer's arrays can pass unchecked.
        // Each slot is read by its position into an array that the engine created. A method of the importer's array is
        // never called for the copy, because a subclass can change it: slice of a Node.js Buffer shares its memory.
        /** @type {Uint8Array|null} */
        let copiedValidity = null;
        if (vector.validity !== null) {
            copiedValidity = new Uint8Array((length + 7) >> 3);
            for (let index = 0; index < copiedValidity.length; index += 1) {
                copiedValidity[index] = vector.validity[index];
            }
        }
        // The slot of a NULL row may hold anything in the importer's array. The copy keeps the empty value of
        // its type there, so that nothing of such a slot stays in the engine and every text slot is text.
        const copiedValues = allocateValues(column.type, length);
        for (let row = 0; row < length; row += 1) {
            if (isValid(copiedValidity, row)) {
                copiedValues[row] = /** @type {any} */ (values)[row];
            }
        }
        const copy = makeVector(column.type, copiedValues, copiedValidity, length);
        checkValues(copy, column, wrong);
        hold(Math.max(0, vectorBytes(copy) - slotBytes));
        return copy;
    });
    return { length, columns };
}

/**
 * Says whether a number is the stored form of a date or a time.
 * @param {string} typeName The name of a type for dates or times.
 * @param {number} value
 * @returns {boolean}
 */
function isStoredTime(typeName, value) {
    if (typeName === SQL_TYPES.TIME) {
        return Number.isInteger(value) && value >= 0 && value < MICROS_PER_DAY;
    }
    const unit = typeName === SQL_TYPES.DATE ? 1 : MICROS_PER_DAY;
    return Number.isInteger(value) && value >= FIRST_DAY * unit && value < END_DAY * unit && staysExact(value);
}

/**
 * Checks the values of a copied column.
 * @param {import('../core/columns.js').ColumnVector} vector
 * @param {ColumnSchema} column
 * @param {(what: string) => TallykeetError} wrong Creates the error that names the importer and the column.
 * @returns {void}
 */
function checkValues(vector, column, wrong) {
    const values = /** @type {ArrayLike<unknown>} */ (vector.values);
    for (let row = 0; row < vector.length; row += 1) {
        if (!isValid(vector.validity, row)) {
            if (!column.nullable) {
                throw wrong('with a NULL, although its schema says that the column has none.');
            }
            continue;
        }
        const value = values[row];
        switch (column.type.name) {
            case SQL_TYPES.TEXT:
                if (typeof value !== 'string') {
                    throw wrong('of the type TEXT with a value that is not text.');
                }
                break;
            case SQL_TYPES.BOOLEAN:
                if (value !== 0 && value !== 1) {
                    throw wrong('of the type BOOLEAN with a value other than 0 and 1.');
                }
                break;
            case SQL_TYPES.BIGINT:
                if (!Number.isInteger(value) || Math.abs(/** @type {number} */ (value)) > MAX_EXACT_BIGINT) {
                    throw wrong('of the type BIGINT with a value that is not a whole number the engine can keep exact.');
                }
                break;
            case SQL_TYPES.DATE:
            case SQL_TYPES.TIME:
            case SQL_TYPES.TIMESTAMP:
            case SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE:
                if (!isStoredTime(column.type.name, /** @type {number} */ (value))) {
                    throw wrong(`of the type ${column.type.name} with a value that names no date or time in the years 1 to 9999, or one that the engine cannot keep exactly.`);
                }
                break;
            default:
                // An Int32Array holds only INTEGER values here, and every Float64Array value is a DOUBLE.
                break;
        }
    }
}
