// This file is part of Tallykeet
// src/plan/window-planner.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Plans the window step of a statement: one operator for each different window.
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


import { windowOperator } from '../exec/operators/window.js';

/** @typedef {import('./bound.js').BoundExpression} BoundExpression */

/**
 * What the planner of a SELECT gives to the plan of its windows.
 * @typedef {object} WindowPlanParts
 * @property {import('../core/operators.js').Operator} input The operator that supplies the rows.
 * @property {Map<number, number>} positions For a column of the rows that reach the step: its position in the batches of the
 *     input. The function adds the position of the result of every call.
 * @property {(expression: BoundExpression) => BoundExpression} overInput Rewrites an expression as one over those batches.
 * @property {import('./subquery-plans.js').SubqueryPlans} plans The subqueries in the expressions of the statement.
 * @property {(detail: string) => void} describe Receives a description of each window, in the order in which they run.
 */

/**
 * Plans the windows of a statement. Every operator adds the results of its calls behind the columns that it reads.
 * @param {import('./bound.js').BoundWindowStep} step
 * @param {WindowPlanParts} parts
 * @returns {import('../core/operators.js').Operator} The top operator.
 */
export function planWindows(step, { input, positions, overInput, plans, describe }) {
    let root = input;
    step.windows.forEach(({ partitionBy, orderBy }, index) => {
        const calls = step.calls.flatMap((call, position) => (call.window === index ? [{ call, column: step.offset + position }] : []));
        // The expressions read the columns of the step's own input, which every operator keeps in the same place.
        const compile = (/** @type {BoundExpression} */ expression) => plans.compile(overInput(expression));
        const width = root.schema.length;
        const window = {
            partitionBy: partitionBy.map(compile),
            orderBy: orderBy.map((key) => ({ expression: compile(key.expression), descending: key.descending, nullsFirst: key.nullsFirst })),
            calls: calls.map(({ call }) => ({ entry: call.entry, args: call.args.map(compile), type: call.type, nullable: call.nullable }))
        };
        const expressions = [...window.partitionBy, ...window.orderBy.map((key) => key.expression), ...window.calls.flatMap((call) => call.args)];
        root = windowOperator({ input: plans.supply(root, expressions), ...window });
        calls.forEach(({ column }, position) => {
            positions.set(column, width + position);
        });
        const keys = [[partitionBy.length, 'partition key'], [orderBy.length, 'sort key']].flatMap(([count, noun]) => (count === 0 ? [] : [`${count} ${noun}${count === 1 ? '' : 's'}`]));
        describe([...calls.map(({ call }) => call.entry.name), ...keys].join(', '));
    });
    return root;
}
