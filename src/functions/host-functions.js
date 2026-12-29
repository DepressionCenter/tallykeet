// This file is part of Tallykeet
// src/functions/host-functions.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Checks a function that the host registers and brings it into the form of the function registry.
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


// The host is trusted to run code, and it is not trusted to return what it declared. Every
// call of its code goes through the call function of createHostCode, which replaces an error of that code by a
// safe one, and every returned value is checked against the signature. The functions here
// return ordinary entries of the registry, so the binder, the executor, and the slow
// interpreter treat a function of the host like a built-in one.

import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { FUNCTION_KINDS, FUNCTION_LANGUAGES, NULL_HANDLING } from '../core/functions.js';
import { isNumeric, typeNamed } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { createReducerAggregate } from './host-reducer.js';
import { HOST_FORMS, hostArgumentOf, resultReaderOf } from './host-values.js';

/** @typedef {import('../core/functions.js').FunctionEntry} FunctionEntry */
/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {import('./host-values.js').EngineValue} EngineValue */

// The names that a function can have. A statement can write each of them without quotes.
const FUNCTION_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

// The keys of a signature that each kind of function has.
/** @type {Readonly<Record<string, ReadonlyArray<string>>>} */
const SIGNATURE_KEYS = Object.freeze({
    [FUNCTION_KINDS.SCALAR]: ['args', 'returns', 'deterministic', 'onNull'],
    [FUNCTION_KINDS.AGGREGATE]: ['args', 'returns', 'deterministic', 'onNull'],
    [FUNCTION_KINDS.TABLE]: ['args', 'columns', 'deterministic', 'onNull']
});

// The keys of a signature that the design has and that no function of the host can use yet.
const UNBUILT_SIGNATURE_KEYS = Object.freeze(['params', 'vectorized', 'neverNull', 'readsLocalTime', 'lineageArguments']);

/* ### Calls of code of the host ### */

/**
 * The way into the code of the host for one session.
 * @typedef {object} HostCode
 * @property {() => string|null} running Returns the name of the function whose code runs at this moment, or null.
 * @property {<Result>(name: string, code: (...values: Array<any>) => Result, values?: ReadonlyArray<unknown>) => Result} call Runs code of a
 *     function. An error of that code becomes one with the code FUNCTION_FAILED. The message names the function, and the
 *     original error is only the cause, because its message can hold a data value.
 */

/**
 * Creates the way into the code of the host. A session needs one, because its Database refuses calls while such code runs.
 * @returns {HostCode}
 */
export function createHostCode() {
    /** @type {string|null} */
    let running = null;
    return {
        running: () => running,
        call(name, code, values = []) {
            const outer = running;
            running = name;
            try {
                return code(...values);
            } catch (error) {
                throw failed(name, 'threw an error.', 'Read the property cause of this error in your own code. The original message is not shown here, because it can hold a data value.', error);
            } finally {
                running = outer;
            }
        }
    };
}

/**
 * Creates the error for a function of the host that failed or returned something that does not fit.
 * @param {string} name
 * @param {string} finding What the function did, as it should read after its name.
 * @param {string} [suggestion]
 * @param {unknown} [cause]
 * @returns {TallykeetError}
 */
function failed(name, finding, suggestion, cause) {
    return new TallykeetError(ERROR_CODES.FUNCTION_FAILED, `The function ${name} ${finding}`, { suggestion, cause });
}

/**
 * Says whether a value is a promise. The promise is not awaited, so its failure is caught here and never surfaces as an unhandled one.
 * @param {string} name The function that returned the value.
 * @param {unknown} value Reading it can run code of the host, so it is read through hostCode.
 * @param {HostCode} hostCode
 * @returns {boolean}
 */
function isPromise(name, value, hostCode) {
    try {
        return hostCode.call(name, () => {
            if (value === null || typeof value !== 'object' || typeof (/** @type {{then?: unknown}} */ (value)).then !== 'function') {
                return false;
            }
            /** @type {Promise<unknown>} */ (value).then(undefined, () => undefined);
            return true;
        });
    } catch (error) {
        // An object whose properties cannot be read is wrong for a reason of its own, which the caller reports.
        return false;
    }
}

/**
 * Creates the error for a value that does not fit its declared type. It never holds the value.
 * @param {string} name The function.
 * @param {SqlType} type
 * @param {unknown} value
 * @param {HostCode} hostCode
 * @param {string} [column] The column of a table function.
 * @returns {TallykeetError}
 */
function wrongValue(name, type, value, hostCode, column) {
    if (isPromise(name, value, hostCode)) {
        return failed(name, 'returned a promise in place of a value.', 'The engine calls a function on the calling thread and does not wait for an answer. Load the data before you run the statement.');
    }
    const place = column === undefined ? '' : ` in the column "${column}"`;
    return failed(name, `returned a value${place} that does not fit its declared type ${type.name}.`, `Return ${HOST_FORMS.get(type.name)}, or null for NULL.`);
}

/* ### Signatures ### */

/**
 * @param {string} message A full sentence that holds no text of the host.
 * @param {string} [suggestion]
 * @param {unknown} [cause]
 * @returns {TallykeetError}
 */
function invalid(message, suggestion, cause) {
    return new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, message, { suggestion, cause });
}

/**
 * Checks a type name of a signature.
 * @param {unknown} typeName
 * @param {string} place What has the type, at the start of a sentence.
 * @returns {SqlType}
 */
function checkType(typeName, place) {
    if (typeName === SQL_TYPES.ANY) {
        throw notImplemented('register a function that takes or returns a value of any type', { suggestion: 'Name one type for each argument and for the result.' });
    }
    if (typeof typeName !== 'string' || typeName === SQL_TYPES.NULL || !(/** @type {Array<string>} */ (Object.values(SQL_TYPES))).includes(typeName)) {
        throw invalid(`${place} needs the name of an SQL type.`, `The types are ${[...HOST_FORMS.keys()].join(', ')}.`);
    }
    if (!HOST_FORMS.has(typeName)) {
        throw notImplemented(`register a function that takes or returns values of the type ${typeName}`, { suggestion: `The types are ${[...HOST_FORMS.keys()].join(', ')}.` });
    }
    return typeNamed(typeName);
}

/**
 * A checked signature. It shares no object with the one that the host gave.
 * @typedef {object} CheckedSignature
 * @property {Array<SqlType>} args
 * @property {SqlType|null} returns Null for a table function.
 * @property {Array<{name: string, type: SqlType, nullable: boolean}>} columns Empty for a function that is no table function.
 * @property {boolean} deterministic
 * @property {string} onNull One of NULL_HANDLING.
 */

/**
 * Copies a signature. The object can run code of the host when it is read, so each part is read once and only here.
 * @param {any} given
 * @returns {{keys: Array<string>, args: unknown, returns: unknown, columns: unknown, deterministic: unknown, onNull: unknown, unbuilt: string|undefined}|null} Null when it is no object.
 * @throws {TallykeetError} With the code INVALID_ARGUMENT when reading it throws an error.
 */
function copySignature(given) {
    try {
        if (given === null || typeof given !== 'object') {
            return null;
        }
        const { args, returns, columns, deterministic, onNull } = given;
        return {
            keys: Object.keys(given).filter((key) => given[key] !== undefined),
            args: Array.isArray(args) ? [...args] : args,
            returns,
            columns: Array.isArray(columns)
                ? columns.map((column) => (column === null || typeof column !== 'object' ? null : { name: column.name, type: column.type, nullable: column.nullable }))
                : columns,
            deterministic,
            onNull,
            // A setting that is off changes nothing, so it is no reason to refuse the signature.
            unbuilt: UNBUILT_SIGNATURE_KEYS.find((key) => given[key] !== undefined && given[key] !== false && !(Array.isArray(given[key]) && given[key].length === 0))
        };
    } catch (error) {
        throw invalid('The signature of a function threw an error while the engine read it.', 'Pass an object that holds plain values.', error);
    }
}

/**
 * @param {string} kind One of FUNCTION_KINDS.
 * @param {unknown} given
 * @returns {CheckedSignature}
 */
function checkSignature(kind, given) {
    const copy = copySignature(given);
    if (copy === null) {
        throw invalid('A function needs a signature, which is an object.', kind === FUNCTION_KINDS.TABLE
            ? 'For example, pass { args: [\'INTEGER\'], columns: [{ name: \'id\', type: \'INTEGER\' }] }.'
            : 'For example, pass { args: [\'TEXT\'], returns: \'BOOLEAN\' }.');
    }
    const { args, deterministic, onNull, unbuilt } = copy;
    if (unbuilt !== undefined) {
        throw notImplemented(`use "${unbuilt}" in the signature of a function of the host`);
    }
    const known = SIGNATURE_KEYS[kind];
    if (copy.keys.some((key) => !known.includes(key) && !UNBUILT_SIGNATURE_KEYS.includes(key))) {
        throw invalid(`The signature has a key that a function of the kind "${kind}" does not have.`, `The keys are ${known.join(', ')}.`);
    }
    if (!Array.isArray(args)) {
        throw invalid('The signature of a function needs the list args with the type of each argument.', 'Pass args: [] for a function without arguments.');
    }
    if (deterministic !== undefined && typeof deterministic !== 'boolean') {
        throw invalid('The key deterministic of a signature must be true or false.');
    }
    if (onNull !== undefined && onNull !== NULL_HANDLING.RETURN_NULL && onNull !== NULL_HANDLING.CALL) {
        throw invalid(`The key onNull of a signature must be "${NULL_HANDLING.RETURN_NULL}" or "${NULL_HANDLING.CALL}".`);
    }
    return {
        args: args.map((typeName, index) => checkType(typeName, `Argument ${index + 1} in the signature of a function`)),
        returns: kind === FUNCTION_KINDS.TABLE ? null : checkType(copy.returns, 'The key returns in the signature of a function'),
        columns: kind === FUNCTION_KINDS.TABLE ? checkColumns(copy.columns) : [],
        deterministic: deterministic === true,
        onNull: onNull === NULL_HANDLING.CALL ? NULL_HANDLING.CALL : NULL_HANDLING.RETURN_NULL
    };
}

/**
 * @param {unknown} given The columns of a table function, copied from its signature.
 * @returns {CheckedSignature['columns']}
 */
function checkColumns(given) {
    if (!Array.isArray(given) || given.length === 0) {
        throw invalid('The signature of a table function needs the list columns with at least one column.', 'For example, pass columns: [{ name: \'id\', type: \'INTEGER\' }].');
    }
    const names = new Set();
    return given.map((column, index) => {
        const { name, type, nullable } = column ?? {};
        if (typeof name !== 'string' || name === '' || names.has(name)) {
            throw invalid(`Column ${index + 1} in the signature of a table function needs a name that no other column has.`);
        }
        if (nullable !== undefined && typeof nullable !== 'boolean') {
            throw invalid(`The key nullable of column ${index + 1} in the signature of a table function must be true or false.`);
        }
        names.add(name);
        return { name, type: checkType(type, `Column ${index + 1} in the signature of a table function`), nullable: nullable !== false };
    });
}

/* ### Implementations ### */

/**
 * Turns the values of the arguments into the form that the code of the host gets.
 * @param {ReadonlyArray<SqlType>} types
 * @returns {(values: ReadonlyArray<EngineValue>) => Array<unknown>}
 */
function argumentWriter(types) {
    const converters = types.map(hostArgumentOf);
    return (values) => values.map((value, index) => {
        const convert = converters[index];
        return value === null || convert === null ? value : convert(value);
    });
}

/**
 * Joins code of the host with the reading of what it returns. Reading an object of the host can run its code too, so both
 * belong into one call of hostCode.
 * @param {(...values: Array<any>) => unknown} code
 * @param {(value: unknown) => EngineValue|undefined} read Returns undefined for a value that does not fit.
 * @returns {{call: (...values: Array<any>) => EngineValue|undefined, returned: () => unknown}} call runs the code and reads its result, and
 *     returned gives the last thing that the code returned, for an error.
 */
function readingCode(code, read) {
    /** @type {unknown} */
    let returned;
    return {
        call(...values) {
            returned = undefined;
            const result = code(...values);
            const value = read(result);
            // Only an error needs the result again, so the engine does not keep it alive otherwise.
            returned = value === undefined ? result : undefined;
            return value;
        },
        returned: () => returned
    };
}

/**
 * Wraps a scalar function of the host as one that takes and returns values of the engine.
 * @param {string} name
 * @param {CheckedSignature} signature
 * @param {(...values: Array<unknown>) => unknown} code
 * @param {HostCode} hostCode
 * @returns {(...values: Array<EngineValue>) => EngineValue}
 */
function scalarImplementation(name, signature, code, hostCode) {
    const type = /** @type {SqlType} */ (signature.returns);
    const write = argumentWriter(signature.args);
    const run = readingCode(code, resultReaderOf(type));
    return (...values) => {
        const value = hostCode.call(name, run.call, write(values));
        if (value === undefined) {
            throw wrongValue(name, type, run.returned(), hostCode);
        }
        return value;
    };
}

/**
 * Wraps a function of the host that turns the values of a group into one result.
 * @param {string} name
 * @param {CheckedSignature} signature
 * @param {(values: Float64Array|Array<unknown>) => unknown} code
 * @param {HostCode} hostCode
 * @returns {import('./host-reducer.js').ReducerGroupedAggregate}
 */
function aggregateImplementation(name, signature, code, hostCode) {
    if (signature.args.length !== 1) {
        throw notImplemented('register an aggregate that does not take exactly one value');
    }
    if (signature.onNull === NULL_HANDLING.CALL) {
        throw notImplemented('give NULL values to an aggregate of the host');
    }
    const [argument] = signature.args;
    const type = /** @type {SqlType} */ (signature.returns);
    const convert = hostArgumentOf(argument);
    const run = readingCode(code, resultReaderOf(type));
    return createReducerAggregate(argument, type, (values) => {
        // Each group gets an array of its own, so nothing that the code does to it reaches another group.
        const given = isNumeric(argument) ? Float64Array.from(/** @type {Array<number>} */ (values)) : convert === null ? values : values.map(convert);
        const value = hostCode.call(name, run.call, [given]);
        if (value === undefined) {
            throw wrongValue(name, type, run.returned(), hostCode);
        }
        return value;
    });
}

/**
 * Says whether a value is a plain object, which is also what a registered table accepts as a row.
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return false;
    }
    const prototype = Object.getPrototypeOf(value);
    // A plain object from another frame has the Object.prototype of that frame, which itself has no prototype.
    return prototype === null || Object.getPrototypeOf(prototype) === null;
}

/**
 * Wraps a table function of the host as one that gives checked rows.
 * @param {string} name
 * @param {CheckedSignature} signature
 * @param {(...values: Array<unknown>) => unknown} code
 * @param {HostCode} hostCode
 * @returns {import('../core/functions.js').TableFunction}
 */
function tableImplementation(name, signature, code, hostCode) {
    const { columns } = signature;
    const write = argumentWriter(signature.args);
    const readers = columns.map((column) => resultReaderOf(column.type));
    const positions = new Map(columns.map((column, index) => [column.name, index]));

    /**
     * Checks one row and puts its values in the order of the columns.
     * @param {Array<string>} keys The own keys of the row.
     * @param {Array<unknown>} given The value of each key.
     * @param {Array<EngineValue|undefined>} read The same values in the form of the engine, and undefined for a value that does not fit.
     * @returns {Array<EngineValue>}
     */
    const checkedRow = (keys, given, read) => {
        /** @type {Array<EngineValue>} */
        const row = new Array(columns.length).fill(null);
        keys.forEach((key, index) => {
            const position = positions.get(key);
            if (position === undefined) {
                // The key is not in the message, because a key can come from data.
                throw failed(name, 'returned a row with a key that is not one of its declared columns.', `The declared columns are ${columns.map((column) => `"${column.name}"`).join(', ')}.`);
            }
            const value = read[index];
            if (value === undefined) {
                throw wrongValue(name, columns[position].type, given[index], hostCode, columns[position].name);
            }
            row[position] = value;
        });
        const missing = columns.find((column, index) => !column.nullable && row[index] === null);
        if (missing !== undefined) {
            throw failed(name, `returned a row without a value in the column "${missing.name}", although its signature says that the column has no NULL.`);
        }
        return row;
    };

    return function* checkedRows(...values) {
        /** @type {{iterator: Iterator<unknown>|null, isObject: boolean, promised: unknown}} */
        const opened = hostCode.call(name, () => {
            const given = code(...write(values));
            const isObject = given !== null && typeof given === 'object';
            const open = isObject ? /** @type {Partial<Iterable<unknown>>} */ (given)[Symbol.iterator] : undefined;
            return { iterator: typeof open === 'function' ? open.call(given) : null, isObject, promised: given };
        });
        const { iterator } = opened;
        if (iterator === null) {
            const suggestion = 'Return an array of objects, or a generator that yields one object for each row.';
            isPromise(name, opened.promised, hostCode);
            throw opened.isObject ? notImplemented(`read the rows of the function ${name} from anything but an array or an iterator on the calling thread`, { suggestion })
                : failed(name, 'returned no rows.', suggestion);
        }
        let ended = false;
        try {
            for (;;) {
                // An iterator that throws an error in next has ended, and nobody has to close it.
                ended = true;
                const step = hostCode.call(name, () => {
                    const { done, value } = iterator.next();
                    if (done === true) {
                        return null;
                    }
                    // From here on the iterator waits, so an error while the row is read has to close it.
                    ended = false;
                    const keys = isPlainObject(value) ? Object.keys(value) : null;
                    const given = keys === null ? [] : keys.map((key) => /** @type {Record<string, unknown>} */ (value)[key]);
                    const read = keys === null ? [] : keys.map((key, index) => {
                        const position = positions.get(key);
                        return position === undefined ? undefined : readers[position](given[index]);
                    });
                    return { keys, given, read };
                });
                if (step === null) {
                    return;
                }
                if (step.keys === null) {
                    throw failed(name, 'returned a row that is not a plain object.', 'Give one object for each row, with one key for each column.');
                }
                yield checkedRow(step.keys, step.given, step.read);
            }
        } finally {
            if (!ended) {
                closeIterator(name, iterator, hostCode);
            }
        }
    };
}

/**
 * Tells an iterator of the host that nobody reads on. A failure to close changes nothing about the statement.
 * @param {string} name
 * @param {Iterator<unknown>} iterator
 * @param {HostCode} hostCode
 * @returns {void}
 */
function closeIterator(name, iterator, hostCode) {
    try {
        isPromise(name, hostCode.call(name, () => (typeof iterator.return === 'function' ? iterator.return() : undefined)), hostCode);
    } catch (error) {
        // The rows that the statement needed were read, or another error ended it. That outcome stays.
    }
}

/* ### Registry entries ### */

/**
 * Checks a function of the host and creates its entry for the function registry.
 * @param {string} kind One of FUNCTION_KINDS.
 * @param {unknown} name The function name. Statements find it without regard to letter case.
 * @param {unknown} signature The types of the arguments and of the result, as FunctionSignature describes them.
 * @param {unknown} implementation The code: a function of the values of one row for a scalar function, a function of all
 *     values of a group for an aggregate, and a function that returns an iterable of plain objects for a table function.
 * @param {HostCode} hostCode The way into the code of the host for the session.
 * @returns {FunctionEntry} The entry, with the name in upper case. The registry still has to check whether the name is free.
 * @throws {TallykeetError} With the code INVALID_ARGUMENT for a name, a signature, or an implementation that is wrong, and
 *     NOT_IMPLEMENTED for a part of the design that is not built. Every error that leaves this function is created here.
 */
export function createHostFunction(kind, name, signature, implementation, hostCode) {
    if (typeof name !== 'string' || !FUNCTION_NAME.test(name)) {
        throw invalid('The name of a function must have 1 to 100 letters, digits, and underscores, and it cannot start with a digit.');
    }
    const upperName = name.toUpperCase();
    const checked = checkSignature(kind, signature);
    if (typeof implementation !== 'function') {
        throw kind === FUNCTION_KINDS.AGGREGATE && implementation !== null && typeof implementation === 'object'
            ? notImplemented('register an aggregate with the functions init, step, merge, and final', { suggestion: 'Pass one function that takes all values of a group and returns the result.' })
            : invalid('The implementation of a function must be a JavaScript function.');
    }
    const code = /** @type {(...values: Array<unknown>) => unknown} */ (implementation);
    return {
        name: upperName,
        aliases: [],
        kind,
        signature: {
            args: checked.args.map((type) => type.name),
            deterministic: checked.deterministic,
            onNull: checked.onNull,
            ...(checked.returns === null ? { columns: checked.columns.map((column) => ({ ...column, type: column.type.name })) } : { returns: checked.returns.name })
        },
        language: FUNCTION_LANGUAGES.JAVASCRIPT,
        profiles: [],
        implementation: kind === FUNCTION_KINDS.SCALAR ? scalarImplementation(upperName, checked, code, hostCode)
            : kind === FUNCTION_KINDS.AGGREGATE ? aggregateImplementation(upperName, checked, code, hostCode)
                : tableImplementation(upperName, checked, code, hostCode)
    };
}
