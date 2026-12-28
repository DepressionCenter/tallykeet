// This file is part of Tallykeet
// src/exec/operators/limit.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: The plan operator that skips a number of rows and then returns at most a number of rows.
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
import { sliceBatch } from '../vectors.js';

/**
 * Creates the operator for LIMIT and OFFSET. Once it has returned enough rows it asks its input for no more.
 * @param {import('../../core/operators.js').Operator} input The operator that supplies the rows.
 * @param {number|null} limit The most rows to return, or null for no limit.
 * @param {number} offset Rows to skip first.
 * @returns {import('../../core/operators.js').Operator}
 */
export function limitOperator(input, limit, offset) {
    let skipped = 0;
    let returned = 0;
    return {
        name: 'limit',
        schema: input.schema,
        open(context) {
            skipped = 0;
            returned = 0;
            input.open(context);
        },
        next() {
            if (limit !== null && returned >= limit) {
                return null;
            }
            const batch = input.next();
            if (batch === null || batch === NOT_READY) {
                return batch;
            }
            const start = Math.min(offset - skipped, batch.length);
            skipped += start;
            if (start === batch.length) {
                return NOT_READY;
            }
            const end = limit === null ? batch.length : Math.min(batch.length, start + limit - returned);
            returned += end - start;
            return start === 0 && end === batch.length ? batch : sliceBatch(batch, start, end);
        },
        close() {
            input.close();
        }
    };
}
