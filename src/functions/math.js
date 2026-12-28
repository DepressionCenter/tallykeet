// This file is part of Tallykeet
// src/functions/math.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Defines the built-in mathematical functions that wait for a statistician's review.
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


// To add a mathematical function, follow docs/how-to/add-a-mathematical-function.md.
// The fixture file and the method sheet come first, and the entry in the list below
// comes last. No other file of the engine changes.
//
// Every function here starts with the review status "experimental". A result that
// used one returns a diagnostic that names it. Only a statistician's recorded sign-off
// on the method sheet changes a status, as section 11.7 of the specification says.

import { REVIEW_STATUSES } from '../core/functions.js';
import { SQL_TYPES } from '../core/types.js';
import { scalarFunction } from './text.js';

/**
 * Creates the registry entry of a scalar function whose method no statistician has reviewed yet.
 * @param {string} name The name in upper case.
 * @param {Array<string>} args SQL type names of the arguments.
 * @param {string} returns SQL type name of the result.
 * @param {Function} implementation Takes one value for each argument and returns one value.
 * @returns {import('../core/functions.js').FunctionEntry}
 */
function experimentalFunction(name, args, returns, implementation) {
    return { ...scalarFunction(name, args, returns, implementation), status: REVIEW_STATUSES.EXPERIMENTAL };
}

/**
 * Computes the inverse logit, 1 / (1 + e^-x). See docs/methods/inv-logit.md.
 * @param {number} x Any number. NaN gives NaN.
 * @returns {number} A number from 0 to 1.
 */
function invLogit(x) {
    if (x >= 0) {
        return 1 / (1 + Math.exp(-x));
    }
    // For a negative x, e^-x can be larger than any DOUBLE. This form of the same
    // fraction uses e^x, which is below 1, so no step overflows.
    const power = Math.exp(x);
    return power / (1 + power);
}

/** @type {ReadonlyArray<import('../core/functions.js').FunctionEntry>} */
export const mathFunctions = Object.freeze([
    experimentalFunction('INV_LOGIT', [SQL_TYPES.DOUBLE], SQL_TYPES.DOUBLE, invLogit)
]);
