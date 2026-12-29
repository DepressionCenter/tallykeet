// This file is part of Tallykeet
// src/functions/series.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Defines the built-in table functions that produce a series of values.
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


// To add a table function, copy one entry of the list below and change its name, its types,
// its columns, and its implementation. The implementation takes one value for each argument, as a
// scalar function does, and gives one list of values for each row. A generator does not
// compute a row before the statement needs it, and the engine checks the limits of the
// statement between the rows, so a long series needs no check of its own.

import { ERROR_CODES, TallykeetError } from '../core/errors.js';
import { FUNCTION_KINDS, FUNCTION_LANGUAGES } from '../core/functions.js';
import { SQL_TYPES } from '../core/types.js';

/**
 * Creates the registry entry of a built-in table function.
 * @param {string} name The name in upper case.
 * @param {Array<string>} args SQL type names of the arguments.
 * @param {Array<{name: string, type: string, nullable: boolean}>} columns The columns of its rows.
 * @param {import('../core/functions.js').TableFunction} implementation
 * @returns {import('../core/functions.js').FunctionEntry}
 */
export function tableFunction(name, args, columns, implementation) {
    return {
        name,
        aliases: [],
        kind: FUNCTION_KINDS.TABLE,
        signature: { args, columns, deterministic: true },
        language: FUNCTION_LANGUAGES.BUILT_IN,
        profiles: [],
        implementation
    };
}

/**
 * Counts from a start to a stop. Both ends belong to the series when the steps reach them.
 * @param {number} start A whole number.
 * @param {number} stop A whole number. A stop that lies on the other side of the start than the step gives no row.
 * @param {number} [step] A whole number other than zero. A step below zero counts down.
 * @returns {Generator<[number]>}
 * @throws {TallykeetError} With the code INVALID_ARGUMENT for a step of zero, which would never reach the stop.
 */
function* wholeNumbers(start, stop, step = 1) {
    if (step === 0) {
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'The step of GENERATE_SERIES cannot be zero.', { suggestion: 'Leave the step out to count up by one.' });
    }
    // The sum of two whole numbers can pass the range in which every one is exact. It is then
    // past the stop as well, so a rounded number never becomes a row.
    for (let value = start; step > 0 ? value <= stop : value >= stop; value += step) {
        yield [value];
    }
}

/** @type {ReadonlyArray<import('../core/functions.js').FunctionEntry>} */
export const seriesFunctions = Object.freeze([SQL_TYPES.INTEGER, SQL_TYPES.BIGINT].flatMap((type) => [
    tableFunction('GENERATE_SERIES', [type, type], [{ name: 'value', type, nullable: false }], wholeNumbers),
    tableFunction('GENERATE_SERIES', [type, type, type], [{ name: 'value', type, nullable: false }], wholeNumbers)
]));
