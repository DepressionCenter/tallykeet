// This file is part of Tallykeet
// src/statement.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Takes one SQL statement through the parser, the binder, and the planner.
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


import { ERROR_CODES, TallykeetError } from './core/errors.js';
import { bindSelect } from './plan/binder.js';
import { planSelect } from './plan/planner.js';
import { parseStatement } from './sql/parser.js';

/**
 * A statement that is ready to run.
 * @typedef {object} PreparedStatement
 * @property {import('./core/operators.js').Operator} root The top operator of the plan.
 * @property {Array<import('./database.js').ResultColumn>} columns The columns of the result, with their lineage.
 * @property {Array<import('./core/diagnostics.js').Diagnostic>} diagnostics Notes that were found without reading data.
 */

/**
 * Parses, binds, and plans one statement. It reads no data.
 * @param {unknown} sql One SQL statement.
 * @param {import('./plan/binder.js').BindEnvironment} environment The catalog and the functions of the session.
 * @returns {PreparedStatement}
 * @throws {TallykeetError} For text that is not a statement, for an unknown name, for a type
 *     mismatch, and for a part of SQL that the engine cannot run yet.
 */
export function prepareStatement(sql, environment) {
    if (typeof sql !== 'string') {
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'A statement must be text, such as "SELECT 1 AS one".');
    }
    const bound = bindSelect(parseStatement(sql), environment);
    const plan = planSelect(bound);
    const columns = bound.outputs.map((output, index) => ({
        position: index + 1,
        name: output.name,
        type: output.type,
        nullable: output.nullable,
        lineage: output.lineage
    }));
    return { root: plan.root, columns, diagnostics: bound.diagnostics };
}
