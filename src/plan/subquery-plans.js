// This file is part of Tallykeet
// src/plan/subquery-plans.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Plans the subqueries in the expressions of a statement, each once, and puts them below the operators that read their answers.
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

import { compileExpression } from '../exec/expressions.js';
import { createSubqueryGate, createSubqueryRun } from '../exec/subqueries.js';
import { childrenOf, isDeterministic, mapChildren } from './bound.js';

/** @typedef {import('../core/operators.js').Operator} Operator */
/** @typedef {import('../exec/expressions.js').CompiledExpression} CompiledExpression */
/** @typedef {import('../exec/subqueries.js').SubqueryRun} SubqueryRun */
/** @typedef {import('./bound.js').BoundExpression} BoundExpression */
/** @typedef {import('./bound.js').BoundSubquery} BoundSubquery */
/** @typedef {import('./planner.js').PlanNode} PlanNode */

// What a plan says about each form of a subquery.
const DETAILS = Object.freeze({ value: 'a subquery for one value', exists: 'a subquery for EXISTS', set: 'a subquery for IN' });

/**
 * The subqueries of the expressions of one statement, each planned once.
 * @typedef {object} SubqueryPlans
 * @property {(expression: BoundExpression) => CompiledExpression} compile Compiles an expression, and plans each subquery in it that has no plan yet.
 * @property {(input: Operator, expressions: ReadonlyArray<CompiledExpression>) => Operator} supply Puts the operator that runs
 *     the subqueries of some expressions above an operator. It returns the operator itself when the expressions read no subquery.
 * @property {(expression: CompiledExpression) => ReadonlyArray<SubqueryRun>} runsOf Lists the subqueries that an expression from compile reads.
 * @property {() => Array<PlanNode>} takeSteps Returns the steps of the subqueries that were planned since the last call.
 * @property {() => Array<SubqueryRun>} allRuns Lists every subquery of the statement that has a plan.
 */

/**
 * Lists the subqueries that an expression reads itself. A subquery inside another subquery does not count.
 * @param {BoundExpression} expression
 * @returns {Array<BoundSubquery>}
 */
function subqueriesIn(expression) {
    const inner = childrenOf(expression).flatMap(subqueriesIn);
    return expression.kind === 'subqueryValue' || expression.kind === 'inSubquery' ? [...inner, expression.subquery] : inner;
}

/**
 * Creates the plans of the subqueries of one statement.
 * @param {(input: import('./bound.js').BoundQueryInput) => {root: Operator, tree: PlanNode}} planInput Plans the query of a subquery.
 * @returns {SubqueryPlans}
 */
export function createSubqueryPlans(planInput) {
    /** @type {Map<BoundSubquery, SubqueryRun>} */
    const runs = new Map();
    /** @type {Map<CompiledExpression, Array<SubqueryRun>>} */
    const runsByExpression = new Map();
    // The expressions that call a function which can give another value each time.
    /** @type {Set<CompiledExpression>} */
    const changing = new Set();
    /** @type {Array<PlanNode>} */
    let steps = [];

    /** @param {BoundSubquery} subquery @returns {SubqueryRun} */
    const runOf = (subquery) => {
        const known = runs.get(subquery);
        if (known !== undefined) {
            return known;
        }
        // The steps inside the subquery belong to its own plan, so they are collected apart from the ones around it.
        const stepsAround = steps;
        steps = [];
        const { root, tree } = planInput(subquery.input);
        steps = [...stepsAround, { step: 'Run once', detail: DETAILS[subquery.form], inputs: [tree] }];
        const run = createSubqueryRun(subquery.form, root, subquery.position);
        runs.set(subquery, run);
        return run;
    };
    /** @param {BoundExpression} expression @returns {BoundExpression} */
    const withRuns = (expression) => {
        const copy = mapChildren(expression, withRuns);
        return copy.kind === 'subqueryValue' || copy.kind === 'inSubquery' ? { ...copy, run: runOf(copy.subquery) } : copy;
    };
    /** @param {CompiledExpression} expression */
    const runsOf = (expression) => runsByExpression.get(expression) ?? [];

    return {
        compile(expression) {
            const subqueries = subqueriesIn(expression);
            const compiled = compileExpression(subqueries.length === 0 ? expression : withRuns(expression));
            const runsHere = subqueries.map(runOf);
            if (!isDeterministic(expression)) {
                changing.add(compiled);
                runsHere.forEach((run) => {
                    run.runsFirst = true;
                });
            }
            runsByExpression.set(compiled, runsHere);
            return compiled;
        },
        supply(input, expressions) {
            const needed = [...new Set(expressions.flatMap(runsOf))];
            // An expression that can change is no part of a trial, because a second call would give the row another value. Its own subqueries run first.
            return needed.length === 0 ? input : createSubqueryGate(input, expressions.filter((expression) => !changing.has(expression)), needed);
        },
        runsOf,
        takeSteps() {
            const taken = steps;
            steps = [];
            return taken;
        },
        allRuns: () => [...runs.values()]
    };
}
