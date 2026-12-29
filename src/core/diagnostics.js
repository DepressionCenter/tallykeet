// This file is part of Tallykeet
// src/core/diagnostics.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Describes a diagnostic, which is a note that a successful query returns about its own result.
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

/**
 * How serious a diagnostic is. A diagnostic is never an error: the query succeeded.
 * A host can choose to treat any diagnostic as an error.
 * @readonly
 */
export const DIAGNOSTIC_SEVERITIES = Object.freeze({
    INFORMATION: 'information',
    WARNING: 'warning'
});

/**
 * Stable diagnostic codes. Add a code here before a part of the engine reports a new
 * kind of diagnostic. Never reuse or rename a code.
 * @readonly
 */
export const DIAGNOSTIC_CODES = Object.freeze({
    // A division by zero gave NULL under the native profile.
    DIVISION_BY_ZERO: 'division_by_zero',
    // The result used a statistical function that no statistician has reviewed.
    EXPERIMENTAL_FUNCTION: 'experimental_function',
    // A window function counted rows, as ROW_NUMBER and LAG do, in a window whose sort keys tie. Its result then depends on the order of those rows.
    UNSTABLE_FRAME_ORDER: 'unstable_frame_order',
    // Values were rounded when data was imported.
    IMPORT_VALUES_ROUNDED: 'import_values_rounded',
    // The statement used a SELECT alias in WHERE, GROUP BY, HAVING, or a later SELECT item, which SQL Server rejects.
    ALIAS_REUSE: 'alias_reuse'
});

/**
 * A note about a result. It never contains a data value.
 * @typedef {object} Diagnostic
 * @property {string} code One of DIAGNOSTIC_CODES.
 * @property {string} severity One of DIAGNOSTIC_SEVERITIES.
 * @property {number} count How many rows or values the note concerns.
 * @property {string} message A full sentence that is safe to show to a person.
 * @property {string} [operator] The stable name of the plan operator that reported it.
 * @property {string} [function] The name of the function that the note is about, for a note about one function.
 */
