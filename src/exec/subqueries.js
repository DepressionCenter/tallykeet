// This file is part of Tallykeet
// src/exec/subqueries.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Runs the subqueries of expressions, each at most once and only when a row needs its answer.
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

// A subquery of an expression gives the same answer for every row, so it runs at most once in a
// statement, and only when a row needs it. Decision record 0008 rules which parts of an
// expression a row needs, so a CASE or a condition on the left of AND can keep a subquery from
// running. The answer is therefore not known before the expression meets its rows.
//
// The operator of createSubqueryGate stands below each operator whose expressions read a subquery.
// Before it hands on a batch, it computes the expressions once as a trial, whose results it
// throws away. A trial that reads a subquery without an answer names that subquery. The gate then
// runs it, one batch in each call of next, so that the driver keeps checking for cancellation
// and the limits, and starts the trial again. When a trial needs nothing more, the operator
// above computes the batch, and every answer that it reads is there.

import { ERROR_CODES, internalError, TallykeetError } from '../core/errors.js';
import { NOT_READY } from '../core/operators.js';
import { SQL_TYPES } from '../core/types.js';
import { GroupTable } from './group-table.js';
import { constantVector, copyBytes, createValidity, isValid, makeVector, setNull, sliceVector, valueAt, vectorBytes } from './vectors.js';

/** @typedef {import('../core/columns.js').Batch} Batch */
/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/operators.js').Operator} Operator */
/** @typedef {import('../core/operators.js').ExecutionContext} ExecutionContext */
/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {import('./expressions.js').CompiledExpression} CompiledExpression */

/* ### One run of a subquery ### */

/**
 * A subquery that a statement runs at most once.
 * @typedef {object} SubqueryRun
 * @property {() => boolean} isDone True once the answer is known.
 * @property {(context: ExecutionContext) => void} step Does a bounded amount of work toward the answer, at most about one batch.
 * @property {() => import('../plan/bound.js').ConstantValue} value The value of a run of the form value or exists. Only for a run that is done.
 * @property {(values: ColumnVector) => ColumnVector} contains Tests for each value whether it is in the set, by the rules of IN. Only for a run of the form set that is done.
 * @property {() => void} close Gives back the memory and closes the plan. Calling it twice is harmless.
 * @property {boolean} runsFirst True to run the subquery before the first row that could need it, without a trial. The planner sets it when an
 *     expression around the subquery calls a function that can give another value each time. Such an expression could need the answer after a trial in which it did not.
 */

/**
 * Creates the run of a subquery. Nothing is read before the first step.
 * @param {import('../plan/bound.js').BoundSubquery['form']} form What the statement asks of the subquery.
 * @param {Operator} root The plan of the subquery. For the forms value and set it returns one column.
 * @param {import('../sql/syntax.js').SourcePosition} position Where the subquery stands, for an error.
 * @returns {SubqueryRun}
 */
export function createSubqueryRun(form, root, position) {
    /** @type {'new'|'running'|'done'} */
    let state = 'new';
    /** @type {ExecutionContext|null} */
    let context = null;
    let reservedBytes = 0;
    // In the form of valueAt, which can be an object for a type with several parts.
    /** @type {import('../plan/bound.js').ConstantValue} */
    let value = null;
    let rowCount = 0;
    // For IN: the different values, and whether one of them is NULL.
    /** @type {GroupTable|null} */
    let table = null;
    let hasNull = false;

    /** @param {ExecutionContext} executionContext @param {number} bytes */
    const hold = (executionContext, bytes) => {
        executionContext.reserve(bytes);
        reservedBytes += bytes;
    };

    /**
     * Uses one batch of the subquery.
     * @param {Batch} batch
     * @param {ExecutionContext} executionContext
     */
    const take = (batch, executionContext) => {
        const { length, columns } = batch;
        rowCount += length;
        if (form === 'value' && length > 0) {
            if (rowCount > 1) {
                throw new TallykeetError(ERROR_CODES.CARDINALITY_VIOLATION, `The subquery at line ${position.line}, column ${position.column} stands for one value, and it returned more than one row.`,
                    { position, suggestion: 'Use an aggregate such as MAX, or a condition that only one row meets. To test for any of the rows, use IN.' });
            }
            value = /** @type {import('../plan/bound.js').ConstantValue} */ (valueAt(columns[0], 0));
            hold(executionContext, vectorBytes(sliceVector(columns[0], 0, 1)));
        } else if (form === 'set') {
            const { validity } = columns[0];
            for (let row = 0; row < length && !hasNull; row += 1) {
                hasNull = !isValid(validity, row);
            }
            const set = /** @type {GroupTable} */ (table);
            const before = set.bytes;
            set.assign(columns, length);
            hold(executionContext, set.bytes - before);
        }
    };

    const finish = () => {
        state = 'done';
        root.close();
    };

    return {
        runsFirst: false,
        isDone: () => state === 'done',
        step(executionContext) {
            if (state === 'new') {
                state = 'running';
                context = executionContext;
                if (form === 'set') {
                    table = new GroupTable([root.schema[0].type]);
                    hold(executionContext, table.bytes);
                }
                root.open(executionContext);
                return;
            }
            if (state === 'done') {
                return;
            }
            const batch = root.next();
            if (batch === null) {
                finish();
            } else if (batch !== NOT_READY) {
                take(batch, executionContext);
                if (form === 'exists' && rowCount > 0) {
                    // One row is enough, so the rest of the rows is never read.
                    finish();
                }
            }
        },
        value: () => (form === 'exists' ? rowCount > 0 : value),
        contains(values) {
            const { length } = values;
            const result = new Uint8Array(length);
            const validity = createValidity(length, true);
            if (rowCount === 0 || table === null) {
                return makeVector({ name: SQL_TYPES.BOOLEAN }, result, null, length);
            }
            // The table keeps arrays as long as the longest batch that it has met, and this batch can be longer.
            const before = table.bytes;
            const groups = table.find([values], length);
            hold(/** @type {ExecutionContext} */ (context), table.bytes - before);
            for (let row = 0; row < length; row += 1) {
                if (!isValid(values.validity, row)) {
                    setNull(validity, row);
                } else if (groups[row] >= 0) {
                    result[row] = 1;
                } else if (hasNull) {
                    // The value could be equal to the one that is unknown.
                    setNull(validity, row);
                }
            }
            return makeVector({ name: SQL_TYPES.BOOLEAN }, result, validity, length);
        },
        close() {
            root.close();
            if (context !== null) {
                context.release(reservedBytes);
            }
            context = null;
            reservedBytes = 0;
            table = null;
            value = null;
        }
    };
}

/* ### Expressions that read an answer ### */

/**
 * Says whether the answer of a run can be read. During a trial it names the run that is missing.
 * @param {SubqueryRun|undefined} run
 * @param {ExecutionContext} context
 * @returns {run is SubqueryRun}
 */
function isAnswered(run, context) {
    if (run === undefined) {
        throw internalError('The planner gave no plan to a subquery.');
    }
    if (run.isDone()) {
        return true;
    }
    if (context.needSubquery === undefined) {
        throw internalError('An expression read the answer of a subquery before the subquery ran.');
    }
    context.needSubquery(run);
    return false;
}

/**
 * Compiles the value of a scalar subquery and the answer of EXISTS. No rows need no answer.
 * @param {import('../plan/bound.js').BoundSubqueryValue} expression
 * @returns {CompiledExpression}
 */
export function compileSubqueryValue(expression) {
    const { run, type } = expression;
    return {
        type,
        // The subquery can fail, so it must not be read for rows that do not need it.
        total: false,
        evaluate: (batch, context) => constantVector(type, batch.length > 0 && isAnswered(run, context) ? run.value() : null, batch.length)
    };
}

/**
 * Compiles IN and NOT IN with a subquery. The value on the left is computed first.
 * @param {import('../plan/bound.js').BoundInSubquery} expression
 * @param {CompiledExpression} operand The value on the left.
 * @param {(answers: ColumnVector) => ColumnVector} negate Turns each answer of IN into the one of NOT IN.
 * @returns {CompiledExpression}
 */
export function compileInSubquery(expression, operand, negate) {
    const { run, type, negated } = expression;
    return {
        type,
        total: false,
        evaluate(batch, context) {
            const values = operand.evaluate(batch, context);
            if (batch.length === 0 || !isAnswered(run, context)) {
                return constantVector(type, null, batch.length);
            }
            const answers = run.contains(values);
            return negated ? negate(answers) : answers;
        }
    };
}

/* ### Operators ### */

/**
 * Finds the first subquery that some expressions need for a batch and that has not run.
 * @param {ReadonlyArray<CompiledExpression>} expressions In the order in which the operator above computes them.
 * @param {ReadonlyArray<SubqueryRun>} runs The subqueries that the expressions read.
 * @param {Batch} batch
 * @param {ExecutionContext} context
 * @returns {SubqueryRun|null} Null when the expressions can be computed.
 */
export function missingSubquery(expressions, runs, batch, context) {
    if (runs.every((run) => run.isDone())) {
        return null;
    }
    const first = batch.length === 0 ? undefined : runs.find((run) => run.runsFirst && !run.isDone());
    if (first !== undefined) {
        return first;
    }
    /** @type {{run: SubqueryRun|null}} */
    const missing = { run: null };
    let bytes = 0;
    /** @type {ExecutionContext} */
    const trial = {
        ...context,
        // The rows of a trial are computed again, so only that second time may count for a diagnostic.
        report() {},
        reserveTemporary(count) {
            context.reserve(count);
            bytes += count;
        },
        needSubquery(run) {
            missing.run = missing.run ?? run;
        }
    };
    try {
        expressions.forEach((expression) => {
            // After the first missing answer the results mean nothing, and so do the errors.
            if (missing.run === null) {
                expression.evaluate(batch, trial);
            }
        });
    } catch (error) {
        // Without a missing subquery, the operator above meets the same error at the same place and reports it.
        // A statement that has no memory left ends here.
        if (!(error instanceof TallykeetError) || (missing.run === null && error.code === ERROR_CODES.RESOURCE_LIMIT.code)) {
            throw error;
        }
    }
    context.release(bytes);
    return missing.run;
}

/**
 * Creates the operator that runs the subqueries which the operator above it needs for its rows. It hands on every batch unchanged.
 * @param {Operator} input The operator that supplies the rows.
 * @param {ReadonlyArray<CompiledExpression>} expressions Every expression that the operator above computes over these rows and that a trial may compute, in its order.
 * @param {ReadonlyArray<SubqueryRun>} runs The subqueries that the expressions read.
 * @returns {Operator}
 */
export function createSubqueryGate(input, expressions, runs) {
    /** @type {ExecutionContext|null} */
    let context = null;
    // The batch that waits for a subquery, and the subquery that runs.
    /** @type {Batch|null} */
    let waiting = null;
    let waitingBytes = 0;
    /** @type {SubqueryRun|null} */
    let running = null;
    return {
        name: 'subquery gate',
        schema: input.schema,
        open(executionContext) {
            context = executionContext;
            input.open(executionContext);
        },
        next() {
            if (context === null) {
                return null;
            }
            if (waiting === null) {
                const batch = input.next();
                if (batch === null || batch === NOT_READY) {
                    return batch;
                }
                waiting = batch;
            }
            const batch = waiting;
            if (running === null || running.isDone()) {
                running = missingSubquery(expressions, runs, batch, context);
            }
            if (running !== null) {
                if (waitingBytes === 0) {
                    // The batch stays for several steps of the driver, so it counts for as long.
                    waitingBytes = copyBytes(batch.columns, batch.length);
                    context.reserve(waitingBytes);
                }
                running.step(context);
                return NOT_READY;
            }
            waiting = null;
            context.release(waitingBytes);
            context.reserveTemporary(waitingBytes);
            waitingBytes = 0;
            return batch;
        },
        close() {
            input.close();
            if (context !== null) {
                context.release(waitingBytes);
            }
            context = null;
            waiting = null;
            waitingBytes = 0;
            running = null;
        }
    };
}

/**
 * Creates the operator at the top of a plan with subqueries. It hands on every batch unchanged, and it closes the
 * subqueries when the whole statement ends, because several places of a plan can read the answer of one subquery.
 * @param {Operator} root The plan of the statement.
 * @param {ReadonlyArray<SubqueryRun>} runs Every subquery of the statement, also one inside another subquery.
 * @returns {Operator}
 */
export function withSubqueryRuns(root, runs) {
    return {
        name: 'subquery owner',
        schema: root.schema,
        open: (context) => root.open(context),
        next: () => root.next(),
        close() {
            root.close();
            runs.forEach((run) => run.close());
        }
    };
}
