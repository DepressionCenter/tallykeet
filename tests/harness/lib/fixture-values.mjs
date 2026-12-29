// This file is part of Tallykeet
// tests/harness/lib/fixture-values.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Reads the values of a fixture file, including the numbers that JSON cannot hold.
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


// The numbers that JSON cannot hold. A fixture file writes each one as an object with the key "number".
/** @type {ReadonlyMap<string, number>} */
const SPECIAL_NUMBERS = new Map([['NaN', NaN], ['Infinity', Infinity], ['-Infinity', -Infinity]]);

/**
 * Turns one value of a fixture file into the JavaScript value that it stands for.
 * @param {unknown} value A value of a table row or of an expected row.
 * @param {string} place Where the value stands, for an error message.
 * @returns {number|string|boolean|null|Date}
 * @throws {Error} When the value is an object that names neither one of the special numbers nor an instant.
 */
export function decodeValue(value, place) {
    if (value === null || typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
        return value;
    }
    const instant = typeof value === 'object' && Object.keys(value).join() === 'instant' ? /** @type {{instant: unknown}} */ (value).instant : undefined;
    if (typeof instant === 'string' && !Number.isNaN(Date.parse(instant)) && new Date(instant).toISOString() === instant) {
        return new Date(instant);
    }
    const text = typeof value === 'object' && Object.keys(value).join() === 'number' ? /** @type {{number: unknown}} */ (value).number : undefined;
    const number = typeof text === 'string' ? SPECIAL_NUMBERS.get(text) : undefined;
    if (number === undefined) {
        throw new Error(`${place} holds a value that is neither a number, a text, true, false, null, nor one of {"number": "NaN"}, {"number": "Infinity"}, {"number": "-Infinity"}, and {"instant": "2026-12-31T14:30:00.000Z"}.`);
    }
    return number;
}
