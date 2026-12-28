// This file is part of Tallykeet
// src/exec/operators/project.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: The plan operator that computes the expressions of a list for every row.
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


import { NOT_READY } from '../../core/operators.js';

/**
 * Creates a projection. Each output column is one expression over the input's columns.
 * @param {import('../../core/operators.js').Operator} input The operator that supplies the rows.
 * @param {Array<import('../expressions.js').CompiledExpression>} expressions One expression for each output column.
 * @param {Array<import('../../core/columns.js').ColumnSchema>} schema The name and type of each output column.
 * @returns {import('../../core/operators.js').Operator}
 */
export function projectOperator(input, expressions, schema) {
    /** @type {import('../../core/operators.js').ExecutionContext|null} */
    let context = null;
    return {
        name: 'project',
        schema,
        open(executionContext) {
            context = executionContext;
            input.open(executionContext);
        },
        next() {
            const batch = input.next();
            if (batch === null || batch === NOT_READY || context === null) {
                return batch;
            }
            const executionContext = context;
            return { length: batch.length, columns: expressions.map((expression) => expression.evaluate(batch, executionContext)) };
        },
        close() {
            input.close();
        }
    };
}
