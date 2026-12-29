// This file is part of Tallykeet
// src/exec/operators/append.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Returns the rows of one input after those of another, for UNION ALL.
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
 * Creates the operator behind UNION ALL: every row of the first input, and then every row of the second one.
 *
 * The second input is opened when the first one has ended and is closed, so the two never hold memory at the same time.
 * @param {import('../../core/operators.js').Operator} first
 * @param {import('../../core/operators.js').Operator} second An input whose columns have the types of the first one.
 * @param {Array<import('../../core/columns.js').ColumnSchema>} schema The columns of the output.
 * @returns {import('../../core/operators.js').Operator}
 */
export function appendOperator(first, second, schema) {
    /** @type {import('../../core/operators.js').ExecutionContext|null} */
    let context = null;
    let current = first;
    return {
        name: 'append',
        schema,
        open(executionContext) {
            context = executionContext;
            current = first;
            first.open(executionContext);
        },
        next() {
            const batch = current.next();
            if (batch !== null || current === second || context === null) {
                return batch;
            }
            first.close();
            current = second;
            second.open(context);
            return NOT_READY;
        },
        close() {
            first.close();
            second.close();
            context = null;
        }
    };
}
