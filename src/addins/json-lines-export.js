// This file is part of Tallykeet
// src/addins/json-lines-export.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: The built-in exporter for JSON Lines, a text format with one JSON object for each line.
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

// This exporter is the example to copy for another format. It is the counterpart of the importer
// in json-lines.js: the importer reads back every value that this file writes, and a value that JSON
// cannot hold is an error. No error message here holds a value of the result.

import { writeDate, writeTime, writeTimestamp } from '../core/calendar.js';
import { writeInterval } from '../core/date-units.js';
import { writeDecimal } from '../core/decimals.js';
import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { SQL_TYPES } from '../core/types.js';
import { isValid, valueAt } from '../exec/vectors.js';

/** @typedef {import('../core/columns.js').ColumnSchema} ColumnSchema */

// JSON allows these line separators inside a text. Many programs that read a file line by line end a line at them.
const LINE_SEPARATORS = /[\u0085\u2028\u2029]/g;

/**
 * Writes a text as JSON.
 * @param {string} text
 * @returns {string} JSON on one line. Half of a surrogate pair is written as an escape, so that writing the file as UTF-8 cannot change it.
 */
function textAsJson(text) {
    return JSON.stringify(text).replace(LINE_SEPARATORS, (separator) => `\\u${separator.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/**
 * Finds the function that writes the values of a column.
 * @param {ColumnSchema} column
 * @returns {(value: any) => string} Takes a value that is not NULL, in the form that valueAt returns.
 * @throws {TallykeetError} With the code NOT_IMPLEMENTED for a type that this exporter does not write.
 */
function writerOf(column) {
    switch (column.type.name) {
        case SQL_TYPES.TEXT:
            return textAsJson;
        case SQL_TYPES.BOOLEAN:
            return String;
        case SQL_TYPES.INTEGER:
        case SQL_TYPES.BIGINT:
        case SQL_TYPES.DOUBLE:
            return (value) => {
                if (!Number.isFinite(value)) {
                    throw new TallykeetError(ERROR_CODES.UNSUPPORTED_FEATURE, `The column "${column.name}" holds NaN or an infinity, and JSON has no such number.`,
                        { suggestion: 'Replace the value in the statement, for example by NULL with CASE.' });
                }
                if (Object.is(value, -0)) {
                    return '-0';
                }
                // Above 2^53, a number without an exponent looks like an identifier that lost digits, and the importer refuses it.
                return Number.isSafeInteger(value) || Math.abs(value) < Number.MAX_SAFE_INTEGER ? String(value) : value.toExponential();
            };
        case SQL_TYPES.DATE:
            return (value) => `"${writeDate(value)}"`;
        case SQL_TYPES.TIME:
            return (value) => `"${writeTime(value)}"`;
        case SQL_TYPES.TIMESTAMP:
            return (value) => `"${writeTimestamp(value)}"`;
        case SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE:
            // The form in which JavaScript writes a Date as JSON, with up to six digits for the fraction of a second.
            return (value) => `"${writeTimestamp(value).replace(' ', 'T')}Z"`;
        case SQL_TYPES.DECIMAL:
            // A JSON number would lose the zeros at its end, and many programs would round it.
            return (value) => `"${writeDecimal(value, /** @type {number} */ (column.type.scale))}"`;
        case SQL_TYPES.INTERVAL:
            return (value) => `"${writeInterval(value)}"`;
        case SQL_TYPES.NULL:
            return () => 'null';
        default:
            throw notImplemented(`write a column of the type ${column.type.name} as JSON Lines`, { suggestion: `Leave out the column "${column.name}", or convert it with CAST.` });
    }
}

/** @type {import('../core/addins.js').Exporter} */
export const jsonLinesExporter = {
    name: 'jsonl',
    async write(result, options, context) {
        const optionNames = Object.keys(options);
        if (optionNames.length > 0) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `The exporter "jsonl" has no option named "${optionNames[0]}". It takes no options.`);
        }
        const { schema } = result;
        if (schema.some((column) => column.name === '')) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'A column of the result has an empty name, and the importer for JSON Lines refuses such a column.', { suggestion: 'Give the column a name with AS.' });
        }
        const writers = schema.map(writerOf);
        const keys = schema.map((column, index) => `${index === 0 ? '' : ','}${textAsJson(column.name)}:`);
        /** @type {Array<string>} */
        const parts = [];
        for await (const batch of result.batches) {
            let part = '';
            for (let row = 0; row < batch.length; row += 1) {
                part += '{';
                batch.columns.forEach((column, index) => {
                    part += keys[index] + (isValid(column.validity, row) ? writers[index](valueAt(column, row)) : 'null');
                });
                part += '}\n';
            }
            context.reserve(2 * part.length);
            parts.push(part);
        }
        return parts.join('');
    }
};
