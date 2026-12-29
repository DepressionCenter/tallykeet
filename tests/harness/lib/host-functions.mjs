// This file is part of Tallykeet
// tests/harness/lib/host-functions.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Defines functions of a host for the tests, and gives them to a Database and to the slow interpreter.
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

import { FUNCTION_KINDS } from '../../../src/index.js';
import { createHostCode, createHostFunction } from '../../../src/functions/host-functions.js';

/**
 * A function as a host defines it.
 * @typedef {object} HostFunction
 * @property {string} kind One of FUNCTION_KINDS.
 * @property {string} name
 * @property {import('../../../src/core/functions.js').FunctionSignature} signature
 * @property {(...values: Array<any>) => unknown} implementation
 */

// Every function gives the same answer whatever the order of the rows, because the order is not fixed and the two paths of a comparison can differ in it.
/** @type {ReadonlyArray<HostFunction>} */
export const TEST_FUNCTIONS = Object.freeze([
    { kind: FUNCTION_KINDS.SCALAR, name: 'HOST_HALF', signature: { args: ['DOUBLE'], returns: 'DOUBLE', deterministic: true }, implementation: (x) => x / 2 },
    // It asks for NULL and returns NULL for some values.
    {
        kind: FUNCTION_KINDS.SCALAR, name: 'HOST_LABEL', signature: { args: ['TEXT', 'TEXT'], returns: 'TEXT', onNull: 'call', deterministic: true },
        implementation: (first, second) => (first === '' ? undefined : `${first ?? 'none'}/${second ?? 'none'}`)
    },
    { kind: FUNCTION_KINDS.SCALAR, name: 'HOST_MONTH_START', signature: { args: ['DATE'], returns: 'DATE', deterministic: true }, implementation: (day) => `${day.slice(0, 8)}01` },
    {
        kind: FUNCTION_KINDS.AGGREGATE, name: 'HOST_SPREAD', signature: { args: ['DOUBLE'], returns: 'DOUBLE', deterministic: true },
        implementation: (/** @type {Float64Array} */ values) => values.reduce((high, value) => Math.max(high, value), -Infinity) - values.reduce((low, value) => Math.min(low, value), Infinity)
    },
    { kind: FUNCTION_KINDS.AGGREGATE, name: 'HOST_LIST', signature: { args: ['TEXT'], returns: 'TEXT' }, implementation: (/** @type {Array<string>} */ values) => values.sort().join(',') },
    { kind: FUNCTION_KINDS.AGGREGATE, name: 'HOST_LAST_DAY', signature: { args: ['DATE'], returns: 'DATE', deterministic: true }, implementation: (/** @type {Array<string>} */ values) => values.sort()[values.length - 1] },
    {
        kind: FUNCTION_KINDS.TABLE, name: 'HOST_DAYS',
        signature: { args: ['DATE', 'INTEGER'], columns: [{ name: 'day', type: 'DATE', nullable: false }, { name: 'weekend', type: 'BOOLEAN' }, { name: '__proto__', type: 'TEXT' }] },
        * implementation(first, count) {
            for (let index = 0; index < count; index += 1) {
                const date = new Date(Date.parse(`${first}T00:00:00Z`) + index * 86400000);
                const day = date.toISOString().slice(0, 10);
                yield index % 3 === 2 ? { day } : JSON.parse(`{"weekend": ${date.getUTCDay() % 6 === 0}, "day": "${day}", "__proto__": "p${index}"}`);
            }
        }
    }
]);

/**
 * Registers functions with a Database, as a host does.
 * @param {import('../../../src/index.js').Database} database
 * @param {ReadonlyArray<HostFunction>} [functions]
 * @returns {import('../../../src/index.js').Database} The same Database.
 */
export function registerFunctions(database, functions = TEST_FUNCTIONS) {
    for (const { kind, name, signature, implementation } of functions) {
        if (kind === FUNCTION_KINDS.SCALAR) {
            database.registerFunction(name, signature, implementation);
        } else if (kind === FUNCTION_KINDS.AGGREGATE) {
            database.registerAggregate(name, signature, /** @type {any} */ (implementation));
        } else {
            database.registerTableFunction(name, signature, implementation);
        }
    }
    return database;
}

/**
 * Creates the registry entries of functions, for the slow interpreter.
 * @param {ReadonlyArray<HostFunction>} [functions]
 * @returns {Array<import('../../../src/core/functions.js').FunctionEntry>}
 */
export function entriesOf(functions = TEST_FUNCTIONS) {
    const hostCode = createHostCode();
    return functions.map(({ kind, name, signature, implementation }) => createHostFunction(kind, name, signature, implementation, hostCode));
}
