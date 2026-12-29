// This file is part of Tallykeet
// src/sources/object-rows.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Reads an array of plain objects as a table, and builds each typed column the first time a statement reads it.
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


import { microsOfDate, UNSTORABLE_DATE } from '../core/calendar.js';
import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { BIGINT, BOOLEAN, DOUBLE, INTEGER, MAX_EXACT_BIGINT, MAX_INTEGER, MIN_INTEGER, NULL_TYPE, TEXT, TIMESTAMP_WITH_TIME_ZONE } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { allocateValues, BATCH_ROWS, createValidity, makeVector, setNull, sliceVector, slotBytes } from '../exec/vectors.js';

/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/types.js').SqlType} SqlType */

/**
 * What the source learned about one key of the objects when the table was registered.
 * @typedef {object} ColumnProfile
 * @property {string} name The key as written in the objects.
 * @property {number} booleans Rows that hold true or false.
 * @property {number} integers Rows that hold a whole number that fits an INTEGER.
 * @property {number} wholeNumbers Rows that hold a larger whole number that a BIGINT holds exactly.
 * @property {number} fractions Rows that hold any other number, including NaN, the infinities, and negative zero.
 * @property {number} texts Rows that hold a text value.
 * @property {number} instants Rows that hold a JavaScript Date.
 * @property {number} badDates Rows that hold a Date that the engine cannot store, as UNSTORABLE_DATE describes them.
 * @property {string} unsupported A kind of value in this column that the engine cannot store yet, or an empty string.
 */

const hasOwnProperty = Object.prototype.hasOwnProperty;

/**
 * Counts one value toward the profile of its column.
 * @param {ColumnProfile} profile
 * @param {unknown} value
 */
function countValue(profile, value) {
    switch (typeof value) {
        case 'undefined':
            return;
        case 'boolean':
            profile.booleans += 1;
            return;
        case 'number':
            // Negative zero is equal to zero and is still a different value, so it counts as a fraction.
            if ((value | 0) === value && (value !== 0 || 1 / value > 0)) {
                profile.integers += 1;
            } else if (Number.isSafeInteger(value) && value !== 0) {
                profile.wholeNumbers += 1;
            } else {
                profile.fractions += 1;
            }
            return;
        case 'bigint':
            if (value >= MIN_INTEGER && value <= MAX_INTEGER) {
                profile.integers += 1;
            } else if (value >= -MAX_EXACT_BIGINT && value <= MAX_EXACT_BIGINT) {
                profile.wholeNumbers += 1;
            } else {
                profile.unsupported = 'a whole number above 9007199254740991';
            }
            return;
        case 'string':
            profile.texts += 1;
            return;
        case 'object':
            // One nested value is enough to refuse the column, so the later ones are not looked at.
            if (value !== null && profile.unsupported === '') {
                const instant = microsOfDate(value);
                if (instant === undefined) {
                    profile.unsupported = 'a nested value';
                } else if (instant === null) {
                    profile.badDates += 1;
                } else {
                    profile.instants += 1;
                }
            }
            return;
        default:
            profile.unsupported = 'a function or a symbol';
    }
}

/**
 * Decides the SQL type of a column from its profile. A text value that looks like a
 * number stays text, so that identifiers keep their leading zeros.
 * @param {ColumnProfile} profile
 * @param {string} tableName The table name, for the error message.
 * @returns {SqlType}
 * @throws {TallykeetError} With the code NOT_IMPLEMENTED for a column that holds a kind of
 *     value without storage, or values of more than one kind, and with the code SOURCE_FAILED for
 *     a column with a JavaScript Date that the engine cannot store.
 */
function typeOfProfile(profile, tableName) {
    if (profile.unsupported !== '') {
        throw notImplemented(`store ${profile.unsupported}`, {
            suggestion: `The column "${profile.name}" of the table "${tableName}" holds such a value. Leave the column out, or turn its values into text or numbers.`
        });
    }
    if (profile.badDates > 0) {
        throw new TallykeetError(ERROR_CODES.SOURCE_FAILED,
            `The column "${profile.name}" of the table "${tableName}" holds a JavaScript Date ${UNSTORABLE_DATE}.`,
            { suggestion: 'Use null in a row that has no date, and correct the code that creates the dates.' });
    }
    const numbers = profile.integers + profile.wholeNumbers + profile.fractions;
    const values = profile.booleans + numbers + profile.texts + profile.instants;
    if (values === 0) {
        return NULL_TYPE;
    }
    if (profile.booleans === values) {
        return BOOLEAN;
    }
    if (profile.texts === values) {
        return TEXT;
    }
    if (profile.instants === values) {
        return TIMESTAMP_WITH_TIME_ZONE;
    }
    if (numbers === values) {
        return profile.fractions > 0 ? DOUBLE : profile.wholeNumbers > 0 ? BIGINT : INTEGER;
    }
    throw notImplemented('store a column that holds values of more than one kind', {
        suggestion: `The column "${profile.name}" of the table "${tableName}" mixes kinds of value, such as numbers and text. Give every row a value of the same kind.`
    });
}

/**
 * Creates the error for data of the host that threw an error while the engine read it. The original
 * error can hold a value from the data, whatever its class, so it is kept only as the cause.
 * @param {string} tableName
 * @param {string|undefined} column The column that was read, when one was.
 * @param {unknown} cause What the data threw.
 * @returns {TallykeetError}
 */
function readingFailed(tableName, column, cause) {
    const place = column === undefined ? 'a row' : `the column "${column}"`;
    return new TallykeetError(ERROR_CODES.SOURCE_FAILED, `The data of the table "${tableName}" threw an error while the engine read ${place}.`, {
        suggestion: 'A property of the registered objects runs code when it is read, and that code failed. Correct that code, or register objects that hold plain values.',
        cause
    });
}

/**
 * Creates a source over an array of plain objects. Each object is a row, and each key is a column.
 *
 * The array is read in place and is not copied. Registering inspects every row once to
 * learn the columns and their types. A typed column is built the first time a statement
 * reads it, and it is then kept for later statements. Every scan counts the typed columns
 * that it reads toward the memory limit of its statement, before it builds any of them.
 * The source reads only the own keys
 * of each object, so a key such as "__proto__" is a column like any other. An object from
 * another frame or another script context is a plain object too.
 *
 * Reading a key can run code of the host, because the key can be a getter or the object can be a
 * Proxy. Each value is read once when the table is registered and once when its column is built.
 * An error of that code never leaves the engine as it is, because its message can hold a data value.
 *
 * Grain: one row for each element of the array, in the order of the array.
 * @param {string} tableName The table name, for error messages.
 * @param {ReadonlyArray<unknown>} rows The objects. A key that an object lacks is NULL in that row,
 *     and so is a value of null or undefined.
 * @returns {import('../core/sources.js').Source}
 * @throws {TallykeetError} With the code NOT_IMPLEMENTED when a row is not a plain object or a
 *     column holds values that the engine cannot store yet, and with the code SOURCE_FAILED when
 *     the data throws an error while the engine reads it.
 */
export function createObjectRowsSource(tableName, rows) {
    const rowCount = rows.length;

    /* ### Inspect the rows ### */
    /** @type {Map<string, ColumnProfile>} */
    const profiles = new Map();
    // True when a row has a prototype other than the Object.prototype of this script context.
    let hasForeignRows = false;
    // The column that is being read, and the error that this function itself throws from the loop.
    /** @type {string|undefined} */
    let column;
    /** @type {TallykeetError|undefined} */
    let refusal;
    try {
        for (let row = 0; row < rowCount; row += 1) {
            const record = /** @type {Record<string, unknown>} */ (rows[row]);
            const prototype = record === null || typeof record !== 'object' ? undefined : Object.getPrototypeOf(record);
            if (prototype !== Object.prototype && prototype !== null) {
                // A plain object from another frame has the Object.prototype of that frame, which itself has no prototype.
                if (prototype === undefined || Array.isArray(record) || Object.getPrototypeOf(prototype) !== null) {
                    refusal = notImplemented('read rows that are not plain objects', {
                        suggestion: `The table "${tableName}" has such a row. Register an array of objects that have one key for each column.`
                    });
                    throw refusal;
                }
                hasForeignRows = true;
            }
            const keys = Object.keys(record);
            for (let index = 0; index < keys.length; index += 1) {
                column = keys[index];
                let profile = profiles.get(keys[index]);
                if (profile === undefined) {
                    profile = { name: keys[index], booleans: 0, integers: 0, wholeNumbers: 0, fractions: 0, texts: 0, instants: 0, badDates: 0, unsupported: '' };
                    profiles.set(keys[index], profile);
                }
                countValue(profile, record[keys[index]]);
            }
            column = undefined;
        }
    } catch (error) {
        if (error === refusal && refusal !== undefined) {
            throw refusal;
        }
        throw readingFailed(tableName, column, error);
    }

    /** @type {Array<import('../core/columns.js').ColumnSchema>} */
    const schema = [];
    /** @type {Map<string, SqlType>} */
    const types = new Map();
    for (const profile of profiles.values()) {
        const type = typeOfProfile(profile, tableName);
        const values = profile.booleans + profile.integers + profile.wholeNumbers + profile.fractions + profile.texts + profile.instants;
        types.set(profile.name, type);
        schema.push({ name: profile.name, type, nullable: values < rowCount });
    }

    /* ### Build columns on demand ### */
    /** @type {Map<string, ColumnVector>} */
    const builtColumns = new Map();

    const changedError = () => new TallykeetError(ERROR_CODES.SOURCE_CHANGED,
        `The data of the table "${tableName}" changed after the table was registered.`,
        { suggestion: 'Call touch with the name of the table after you change its data, and then run the statement again.' });

    /**
     * Builds the typed column of one key by reading every row once.
     * @param {string} name The key.
     * @param {SqlType} type The type that registering found.
     * @param {TallykeetError} changed The error to throw when a value no longer fits the type.
     * @returns {ColumnVector}
     * @throws {unknown} The given error, or whatever the data throws while it is read.
     */
    const readColumn = (name, type, changed) => {
        const values = allocateValues(type, rowCount);
        const numbers = /** @type {Uint8Array|Int32Array|Float64Array} */ (values);
        const texts = /** @type {Array<string>} */ (values);
        /** @type {Uint8Array|null} */
        let validity = null;
        // A name that an object can inherit, such as "constructor", is read only when the object has a key of its own.
        const inherited = hasForeignRows || name in Object.prototype;
        for (let row = 0; row < rowCount; row += 1) {
            const record = /** @type {Record<string, unknown>} */ (rows[row]);
            if (record === null || typeof record !== 'object') {
                throw changed;
            }
            let value = inherited && !hasOwnProperty.call(record, name) ? undefined : record[name];
            if (value === undefined || value === null) {
                if (validity === null) {
                    validity = createValidity(rowCount, true);
                }
                setNull(validity, row);
                continue;
            }
            if (typeof value === 'bigint') {
                value = Number(value);
            }
            switch (type.name) {
                case SQL_TYPES.BOOLEAN:
                    if (typeof value !== 'boolean') {
                        throw changed;
                    }
                    numbers[row] = value ? 1 : 0;
                    break;
                case SQL_TYPES.INTEGER:
                    if (typeof value !== 'number' || (value | 0) !== value) {
                        throw changed;
                    }
                    numbers[row] = value;
                    break;
                case SQL_TYPES.BIGINT:
                    if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
                        throw changed;
                    }
                    numbers[row] = value;
                    break;
                case SQL_TYPES.DOUBLE:
                    if (typeof value !== 'number') {
                        throw changed;
                    }
                    numbers[row] = value;
                    break;
                case SQL_TYPES.TEXT:
                    if (typeof value !== 'string') {
                        throw changed;
                    }
                    texts[row] = value;
                    break;
                case SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE: {
                    const instant = typeof value === 'object' ? microsOfDate(/** @type {object} */ (value)) : undefined;
                    if (instant === undefined || instant === null) {
                        throw changed;
                    }
                    numbers[row] = instant;
                    break;
                }
                default:
                    // The column held no value when it was registered, and it holds one now.
                    throw changed;
            }
        }
        return makeVector(type, values, validity, rowCount);
    };

    /**
     * Builds the typed column of one key, and replaces an error of the data by a safe one.
     * @param {string} name The key.
     * @param {SqlType} type The type that registering found.
     * @returns {ColumnVector}
     * @throws {TallykeetError} With the code SOURCE_CHANGED when a value no longer fits the type, and
     *     with the code SOURCE_FAILED when the data throws an error.
     */
    const buildColumn = (name, type) => {
        const changed = changedError();
        try {
            return readColumn(name, type, changed);
        } catch (error) {
            throw error === changed ? changed : readingFailed(tableName, name, error);
        }
    };

    /**
     * @param {string} name A name from a scan request.
     * @returns {SqlType} The type of the column.
     * @throws {TallykeetError} With the code SOURCE_FAILED when the table has no such column.
     */
    const typeOfColumn = (name) => {
        const type = types.get(name);
        if (type === undefined) {
            throw new TallykeetError(ERROR_CODES.SOURCE_FAILED, `The table "${tableName}" has no column named "${name}".`);
        }
        return type;
    };

    /**
     * Says how much memory the typed column of one key takes. The size is known before the column is built.
     * The text of a text column stays in the objects of the host, so such a column costs one slot for each row.
     * @param {SqlType} type
     * @returns {number} Bytes. A validity bitmap counts whether or not the column holds a NULL,
     *     because only reading the rows shows whether the column needs one.
     */
    const columnBytes = (type) => rowCount * slotBytes(type) + ((rowCount + 7) >> 3);

    /**
     * @param {string} name A column of the schema.
     * @returns {ColumnVector} The whole column.
     */
    const columnNamed = (name) => {
        let column = builtColumns.get(name);
        if (column === undefined) {
            column = buildColumn(name, typeOfColumn(name));
            builtColumns.set(name, column);
        }
        return column;
    };

    /**
     * Yields the rows in batches. Number values are shared with the stored columns and not copied.
     * @param {Array<ColumnVector>} columns The whole columns that the statement reads.
     * @returns {Generator<import('../core/columns.js').Batch>}
     */
    function* batchesOf(columns) {
        for (let start = 0; start < rowCount; start += BATCH_ROWS) {
            const end = Math.min(start + BATCH_ROWS, rowCount);
            yield { length: end - start, columns: columns.map((column) => sliceVector(column, start, end)) };
        }
    }

    return {
        describe: () => ({ schema, estimatedRows: rowCount }),
        scan(request) {
            if (rows.length !== rowCount) {
                throw changedError();
            }
            if (request.reserve !== undefined) {
                // The whole request is counted before any column is built, so a statement that
                // may not hold its columns leaves no column behind.
                let bytes = 0;
                for (const name of new Set(request.columns)) {
                    bytes += columnBytes(typeOfColumn(name));
                }
                request.reserve(bytes);
            }
            const columns = request.columns.map(columnNamed);
            // This source applies no filter, order, or limit. The engine applies all three.
            return { applied: { filters: [], order: false, limit: false }, batches: batchesOf(columns) };
        }
    };
}
