// This file is part of Tallykeet
// src/functions/windows.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Defines the built-in window functions that are no aggregates.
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


// To add a window function, copy one entry of the list below and change its name, its types,
// and the one function that computes it. ROW_NUMBER is the example of a function that needs only the place of the
// row, such as RANK. LAG is the example of a function that reads another row, such as LEAD.
// The parser, the binder, and the window operator read the entry and need no change.
// An aggregate is not listed here. It can be used with OVER once it has the part
// overFrame, as SUM in aggregates.js has.

import { FUNCTION_KINDS, FUNCTION_LANGUAGES } from '../core/functions.js';
import { SQL_TYPES } from '../core/types.js';

/**
 * Creates the registry entry of a built-in window function.
 * @param {string} name The name in upper case.
 * @param {Pick<import('../core/functions.js').FunctionSignature, 'args'|'returns'|'neverNull'|'lineageArguments'>} signature
 * @param {import('../core/functions.js').RankingFunction|import('../core/functions.js').OffsetFunction} implementation
 * @returns {import('../core/functions.js').FunctionEntry}
 */
export function windowFunction(name, signature, implementation) {
    return {
        name,
        aliases: [],
        kind: FUNCTION_KINDS.WINDOW,
        signature: { ...signature, deterministic: true },
        language: FUNCTION_LANGUAGES.BUILT_IN,
        profiles: [],
        implementation
    };
}

/**
 * Creates the three entries of a function that reads another row: with a value alone, with an offset, and with a default.
 * @param {string} name The name in upper case.
 * @param {import('../core/functions.js').OffsetFunction['position']} position
 * @returns {Array<import('../core/functions.js').FunctionEntry>}
 */
export function offsetFunction(name, position) {
    const { ANY, BIGINT } = SQL_TYPES;
    // The offset decides which row is read, and its own value never reaches the result.
    return [[ANY], [ANY, BIGINT], [ANY, BIGINT, ANY]].map((args) =>
        windowFunction(name, { args, returns: ANY, lineageArguments: [0, 2] }, { form: 'offset', countsRows: true, position }));
}

/** @type {ReadonlyArray<import('../core/functions.js').FunctionEntry>} */
export const windowFunctions = Object.freeze([
    windowFunction('ROW_NUMBER', { args: [], returns: SQL_TYPES.BIGINT, neverNull: true },
        { form: 'ranking', countsRows: true, value: (place) => place.row - place.partitionStart + 1 }),
    ...offsetFunction('LAG', (place, offset) => place.row - offset)
]);
