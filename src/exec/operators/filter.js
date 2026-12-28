// This file is part of Tallykeet
// src/exec/operators/filter.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: The plan operator that keeps the rows for which a condition is true.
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


// This file is the pattern for an operator that works one batch at a time: it keeps the
// context that open receives, passes null and NOT_READY from its input straight on, and
// does a bounded amount of work in each call of next.

import { NOT_READY } from '../../core/operators.js';
import { splitByTruth } from '../kernels.js';
import { copyBytes, gatherBatch } from '../vectors.js';

/**
 * Creates a filter. A row passes only when the condition is true. A row for which the
 * condition is false or NULL does not pass, which is the rule of WHERE and HAVING.
 * @param {import('../../core/operators.js').Operator} input The operator that supplies the rows.
 * @param {import('../expressions.js').CompiledExpression} condition A BOOLEAN expression over the input's columns.
 * @returns {import('../../core/operators.js').Operator}
 */
export function filterOperator(input, condition) {
    /** @type {import('../../core/operators.js').ExecutionContext|null} */
    let context = null;
    return {
        name: 'filter',
        schema: input.schema,
        open(executionContext) {
            context = executionContext;
            input.open(executionContext);
        },
        next() {
            const batch = input.next();
            if (batch === null || batch === NOT_READY || context === null) {
                return batch;
            }
            const split = splitByTruth(condition.evaluate(batch, context));
            if (split.trueCount === batch.length) {
                return batch;
            }
            // A batch with no passing row is not handed on. The driver calls next again.
            if (split.trueCount === 0) {
                return NOT_READY;
            }
            // The passing rows are copied. The copy counts toward the memory limit until the driver has handed it on.
            context.reserveTemporary(copyBytes(batch.columns, split.trueCount));
            return gatherBatch(batch, split.trueRows, split.trueCount);
        },
        close() {
            input.close();
        }
    };
}
