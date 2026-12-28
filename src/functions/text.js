// This file is part of Tallykeet
// src/functions/text.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Defines the built-in scalar functions on text.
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


// To add a scalar function, copy one entry of the list below and change its name, its
// types, and its implementation. No other file changes: the parser, the binder, and the
// executor read the entry. The engine calls the implementation once for each row in
// which no argument is NULL, and it returns NULL for every other row.

import { FUNCTION_KINDS, FUNCTION_LANGUAGES } from '../core/functions.js';
import { isBlankCharacter } from '../core/missing-values.js';
import { SQL_TYPES } from '../core/types.js';

/**
 * Creates the registry entry of a built-in scalar function.
 * @param {string} name The name in upper case.
 * @param {Array<string>} args SQL type names of the arguments.
 * @param {string} returns SQL type name of the result.
 * @param {Function} implementation Takes one value for each argument and returns one value.
 * @param {Array<string>} [aliases] Other names for the function, in upper case.
 * @returns {import('../core/functions.js').FunctionEntry}
 */
export function scalarFunction(name, args, returns, implementation, aliases = []) {
    return {
        name,
        aliases,
        kind: FUNCTION_KINDS.SCALAR,
        signature: { args, returns, deterministic: true },
        language: FUNCTION_LANGUAGES.BUILT_IN,
        profiles: [],
        implementation
    };
}

/** @type {ReadonlyArray<import('../core/functions.js').FunctionEntry>} */
export const textFunctions = Object.freeze([
    // The case mapping is the one of Unicode and never depends on the language of the machine.
    scalarFunction('UPPER', [SQL_TYPES.TEXT], SQL_TYPES.TEXT, (/** @type {string} */ value) => value.toUpperCase()),
    scalarFunction('LOWER', [SQL_TYPES.TEXT], SQL_TYPES.TEXT, (/** @type {string} */ value) => value.toLowerCase()),

    // The comparison is by code unit, as in every comparison of text. An empty text is at the start and the end of every text.
    scalarFunction('STARTSWITH', [SQL_TYPES.TEXT, SQL_TYPES.TEXT], SQL_TYPES.BOOLEAN,
        (/** @type {string} */ value, /** @type {string} */ start) => value.startsWith(start), ['STARTS_WITH']),
    scalarFunction('ENDSWITH', [SQL_TYPES.TEXT, SQL_TYPES.TEXT], SQL_TYPES.BOOLEAN,
        (/** @type {string} */ value, /** @type {string} */ end) => value.endsWith(end), ['ENDS_WITH']),

    // An empty text has no first and no last character, so the answer for it is FALSE.
    scalarFunction('STARTSWITH_BLANK', [SQL_TYPES.TEXT], SQL_TYPES.BOOLEAN,
        (/** @type {string} */ value) => value.length > 0 && isBlankCharacter(value.charCodeAt(0))),
    scalarFunction('ENDSWITH_BLANK', [SQL_TYPES.TEXT], SQL_TYPES.BOOLEAN,
        (/** @type {string} */ value) => value.length > 0 && isBlankCharacter(value.charCodeAt(value.length - 1)))
]);
