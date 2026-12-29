// This file is part of Tallykeet
// src/exec/expressions.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Compiles a bound expression into a function that computes a whole batch of rows at a time.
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


// Each bound expression becomes one closure. A closure calls the loops in kernels.js,
// so the work for each row happens inside those loops and no source text is generated.

import { DIAGNOSTIC_CODES, DIAGNOSTIC_SEVERITIES } from '../core/diagnostics.js';
import { conversionCanFail, conversionError } from '../core/conversions.js';
import { internalError } from '../core/errors.js';
import { FUNCTION_LANGUAGES, NULL_HANDLING } from '../core/functions.js';
import { isNullType } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { checkStatement } from './driver.js';
import { arithmetic, compare, compareParts, concatenate, divide, isNull, logic, negate, not, nullIfMissing, splitByTruth } from './kernels.js';
import { compileInSubquery, compileSubqueryValue } from './subqueries.js';
import { allocateValues, constantVector, copyBytes, createValidity, gather, gatherBatch, intersectValidity, isValid, makeVector, numbersOf, orderBytes, scatter, setNull, setValue, slotBytes, textBytes, valueAt, vectorBytes } from './vectors.js';

/** @typedef {import('../core/columns.js').Batch} Batch */
/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/operators.js').ExecutionContext} ExecutionContext */
/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {import('../plan/bound.js').BoundExpression} BoundExpression */

/**
 * An expression that is ready to run.
 * @typedef {object} CompiledExpression
 * @property {SqlType} type The type of the result.
 * @property {boolean} total True when computing the expression can neither fail nor report a diagnostic.
 *     Such an expression may be computed for rows whose result nobody needs.
 * @property {(batch: Batch, context: ExecutionContext) => ColumnVector} evaluate Returns one value for each row of the
 *     batch. The caller must not change the vector, because it can be shared.
 */

/**
 * Compares two vectors of one type or of two types whose values are stored as comparable numbers.
 * @param {'='|'<>'|'<'|'<='|'>'|'>='} operator
 * @param {ColumnVector} left
 * @param {ColumnVector} right
 * @param {ExecutionContext} context Counts the columns that a type with several parts needs for its comparison.
 * @returns {ColumnVector}
 */
function compareVectors(operator, left, right, context) {
    if (left.children === undefined) {
        return compare(operator, left, right);
    }
    context.reserveTemporary(2 * left.length * orderBytes(left.type));
    return compareParts(operator, left, right);
}

/**
 * Computes an expression for some rows of a batch.
 * @param {CompiledExpression} expression
 * @param {Batch} batch
 * @param {ExecutionContext} context
 * @param {Int32Array|null} rows The rows to compute, in rising order, or null for every row.
 * @param {number} count How many entries of rows to use.
 * @returns {ColumnVector} One value for each listed row, in the order of the list.
 */
function evaluateRows(expression, batch, context, rows, count) {
    if (rows === null) {
        return expression.evaluate(batch, context);
    }
    if (expression.total) {
        const everyRow = expression.evaluate(batch, context);
        context.reserveTemporary(copyBytes([everyRow], count));
        return gather(everyRow, rows, count);
    }
    // An expression that can fail or report must not see a row that was not asked for, so it gets
    // a copy of the listed rows. The copy is counted only while the expression runs. A CASE
    // with many branches makes one such copy after another, and never holds two of them.
    const bytes = copyBytes(batch.columns, count);
    context.reserve(bytes);
    const result = expression.evaluate(gatherBatch(batch, rows, count), context);
    context.release(bytes);
    return result;
}

/**
 * Turns positions in a list of rows into row numbers of the batch.
 * @param {Int32Array|null} rows The list, or null when the list is every row in order.
 * @param {Int32Array} positions Positions in the list.
 * @param {number} count How many positions to use.
 * @returns {Int32Array}
 */
function rowsAt(rows, positions, count) {
    if (rows === null) {
        return positions.subarray(0, count);
    }
    const result = new Int32Array(count);
    for (let index = 0; index < count; index += 1) {
        result[index] = rows[positions[index]];
    }
    return result;
}

/**
 * Compiles CASE. Each WHEN is computed only for the rows that no earlier WHEN took, and
 * each THEN only for the rows its WHEN took, so that a branch never fails for a row it does not serve.
 * @param {import('../plan/bound.js').BoundCase} expression
 * @returns {CompiledExpression}
 */
function compileCase(expression) {
    const branches = expression.branches.map((branch) => ({ when: compileExpression(branch.when), then: compileExpression(branch.then) }));
    const otherwise = expression.otherwise === null ? null : compileExpression(expression.otherwise);
    const type = expression.type;
    return {
        type,
        total: branches.every((branch) => branch.when.total && branch.then.total) && (otherwise === null || otherwise.total),
        evaluate(batch, context) {
            const length = batch.length;
            const result = constantVector(type, null, length);
            /** @type {Int32Array|null} */
            let rows = null;
            let count = length;
            for (const branch of branches) {
                const split = splitByTruth(evaluateRows(branch.when, batch, context, rows, count));
                if (split.trueCount > 0) {
                    const taken = split.trueCount === length ? null : rowsAt(rows, split.trueRows, split.trueCount);
                    scatter(result, taken, evaluateRows(branch.then, batch, context, taken, split.trueCount));
                }
                rows = split.otherCount === length ? null : rowsAt(rows, split.otherRows, split.otherCount);
                count = split.otherCount;
                if (count === 0) {
                    break;
                }
            }
            if (count > 0 && otherwise !== null) {
                scatter(result, rows, evaluateRows(otherwise, batch, context, rows, count));
            }
            return result;
        }
    };
}

/**
 * Compiles AND and OR. The left side is computed first, for every row. The right side is
 * computed only for the rows that the left side does not decide: FALSE decides AND, and
 * TRUE decides OR. A condition on the left therefore guards the right side, so that
 * `n <> 0 AND 100 / n > 1` never divides by zero.
 * @param {import('../plan/bound.js').BoundLogic} expression
 * @returns {CompiledExpression}
 */
function compileLogic(expression) {
    const left = compileExpression(expression.left);
    const right = compileExpression(expression.right);
    const operator = expression.operator;
    const type = expression.type;
    if (right.total) {
        // The right side can neither fail nor report, so no result shows that it is computed for every row.
        return { type, total: left.total, evaluate: (batch, context) => logic(operator, left.evaluate(batch, context), right.evaluate(batch, context)) };
    }
    const deciding = operator === 'AND' ? 0 : 1;
    return {
        type,
        total: false,
        evaluate(batch, context) {
            const length = batch.length;
            const first = left.evaluate(batch, context);
            const firstValues = numbersOf(first);
            // The rows in which the left side is NULL or does not decide the answer.
            const open = new Int32Array(length);
            let openCount = 0;
            for (let row = 0; row < length; row += 1) {
                if (firstValues[row] !== deciding || !isValid(first.validity, row)) {
                    open[openCount] = row;
                    openCount += 1;
                }
            }
            if (openCount === length) {
                return logic(operator, first, right.evaluate(batch, context));
            }
            if (openCount === 0) {
                return first;
            }
            const rows = open.subarray(0, openCount);
            // The right side gets a place in every row. A row that the left side decided stays NULL there,
            // and the answer of such a row does not depend on the right side.
            const second = constantVector(type, null, length);
            context.reserveTemporary(vectorBytes(second));
            scatter(second, rows, evaluateRows(right, batch, context, rows, openCount));
            return logic(operator, first, second);
        }
    };
}

/**
 * Compiles COALESCE. A later argument is computed only for the rows in which every earlier one is NULL.
 * @param {import('../plan/bound.js').BoundCoalesce} expression
 * @returns {CompiledExpression}
 */
function compileCoalesce(expression) {
    const args = expression.args.map(compileExpression);
    const type = expression.type;
    return {
        type,
        total: args.every((arg) => arg.total),
        evaluate(batch, context) {
            const length = batch.length;
            const first = args[0].evaluate(batch, context);
            if (first.validity === null && first.type.name === type.name) {
                return first;
            }
            const result = constantVector(type, null, length);
            scatter(result, null, first);
            /** @type {Int32Array|null} */
            let rows = null;
            let count = length;
            let latest = first;
            for (let index = 1; index < args.length && count > 0; index += 1) {
                // Keep the rows that the latest argument left NULL, and compute the next argument for those.
                const missing = new Int32Array(count);
                let missingCount = 0;
                for (let position = 0; position < count; position += 1) {
                    if (!isValid(latest.validity, position)) {
                        missing[missingCount] = rows === null ? position : rows[position];
                        missingCount += 1;
                    }
                }
                rows = missingCount === length ? null : missing;
                count = missingCount;
                if (count > 0) {
                    latest = evaluateRows(args[index], batch, context, rows, count);
                    scatter(result, rows, latest);
                }
            }
            return result;
        }
    };
}

/**
 * Compiles a conversion to another type. A constant is converted once for the whole statement.
 * @param {import('../plan/bound.js').BoundCast} expression
 * @returns {CompiledExpression}
 */
function compileCast(expression) {
    const operand = compileExpression(expression.operand);
    const { convert, lenient, type } = expression;
    /** @param {ColumnVector} source @returns {ColumnVector} */
    const convertVector = (source) => {
        const length = source.length;
        const from = /** @type {ArrayLike<number|string>} */ (source.values);
        const values = /** @type {Array<number|string>} */ (/** @type {unknown} */ (allocateValues(type, length)));
        // A bitmap of the result's own, which exists once a value that cannot be converted becomes NULL.
        /** @type {Uint8Array|null} */
        let ownValidity = null;
        for (let row = 0; row < length; row += 1) {
            if (!isValid(source.validity, row)) {
                continue;
            }
            const converted = convert(from[row]);
            if (converted !== undefined) {
                values[row] = converted;
                continue;
            }
            if (!lenient) {
                throw conversionError(operand.type, type);
            }
            ownValidity = ownValidity ?? (source.validity === null ? createValidity(length, true) : source.validity.slice());
            setNull(ownValidity, row);
        }
        return makeVector(type, /** @type {any} */ (values), ownValidity ?? source.validity, length);
    };
    const total = operand.total && (lenient || !conversionCanFail(operand.type, type));
    if (expression.operand.kind !== 'constant') {
        return { type, total, evaluate: (batch, context) => convertVector(operand.evaluate(batch, context)) };
    }
    const constant = expression.operand;
    /** @type {ColumnVector|null} */
    let one = null;
    return {
        type,
        total,
        evaluate(batch) {
            if (batch.length === 0) {
                return constantVector(type, null, 0);
            }
            one = one ?? convertVector(constantVector(constant.type, constant.value, 1));
            return constantVector(type, isValid(one.validity, 0) ? /** @type {number|string} */ (one.values[0]) : null, batch.length);
        }
    };
}

/**
 * Compiles a call of a scalar function that takes one value for each argument.
 * The function is not called for a row in which an argument is NULL, unless its signature asks for that.
 * A function of the host can take any time for a row, so the limits of the statement are checked before each of its calls.
 * @param {import('../plan/bound.js').BoundCall} expression
 * @returns {CompiledExpression}
 */
function compileCall(expression) {
    const args = expression.args.map(compileExpression);
    const type = expression.type;
    const implementation = /** @type {(...values: Array<unknown>) => unknown} */ (expression.entry.implementation);
    const callsOnNull = expression.entry.signature.onNull === NULL_HANDLING.CALL;
    const callsHost = expression.entry.language === FUNCTION_LANGUAGES.JAVASCRIPT;
    return {
        type,
        total: false,
        evaluate(batch, context) {
            const length = batch.length;
            const vectors = args.map((arg) => arg.evaluate(batch, context));
            /** @type {Uint8Array|null} */
            let argumentValidity = null;
            for (const vector of vectors) {
                argumentValidity = intersectValidity(argumentValidity, vector.validity, length);
            }
            const results = constantVector(type, null, length);
            const row = new Array(vectors.length);
            for (let index = 0; index < length; index += 1) {
                if (!callsOnNull && !isValid(argumentValidity, index)) {
                    continue;
                }
                for (let position = 0; position < vectors.length; position += 1) {
                    row[position] = valueAt(vectors[position], index);
                }
                if (callsHost) {
                    checkStatement(context);
                }
                const result = implementation(...row);
                if (result !== null && result !== undefined) {
                    if (callsHost && typeof result === 'string') {
                        // The size of a text of the host has no bound, so it is counted before the next call.
                        context.reserveTemporary(textBytes(result));
                    }
                    setValue(results, index, result);
                }
            }
            return results;
        }
    };
}

/**
 * Compiles a bound expression. The expression must not hold the result of an aggregate:
 * the binder replaces each one with a column of the grouped rows.
 *
 * Every part of the expression counts the vector that it computes for a batch toward the
 * memory limit of the statement, as memory that the driver gives back after the step.
 * @param {BoundExpression} expression
 * @returns {CompiledExpression}
 */
export function compileExpression(expression) {
    const part = compilePart(expression);
    if (expression.kind === 'column') {
        // A column is the vector of the batch itself, so reading it adds no memory.
        return part;
    }
    // A function, a conversion, and the joining of text create new text. Every other part that returns text passes on text that exists.
    // A call of a function of the host has counted its text already.
    const createsText = expression.type.name === SQL_TYPES.TEXT && ((expression.kind === 'call' && expression.entry.language !== FUNCTION_LANGUAGES.JAVASCRIPT) || expression.kind === 'cast' || expression.kind === 'concat');
    return {
        type: part.type,
        total: part.total,
        evaluate(batch, context) {
            const result = part.evaluate(batch, context);
            context.reserveTemporary(createsText
                ? vectorBytes(result)
                : result.length * slotBytes(result.type) + (result.validity === null ? 0 : result.validity.byteLength));
            return result;
        }
    };
}

/**
 * Compiles one part of an expression and, through compileExpression, the parts inside it.
 * @param {BoundExpression} expression
 * @returns {CompiledExpression} The part, which does not count its own result yet.
 */
function compilePart(expression) {
    const type = expression.type;
    switch (expression.kind) {
        case 'column': {
            const index = expression.index;
            return { type, total: true, evaluate: (batch) => batch.columns[index] };
        }
        case 'constant': {
            const value = expression.value;
            /** @type {ColumnVector|null} */
            let cached = null;
            return {
                type,
                total: true,
                evaluate(batch) {
                    if (cached === null || cached.length !== batch.length) {
                        cached = constantVector(type, value, batch.length);
                    }
                    return cached;
                }
            };
        }
        case 'negate': {
            const operand = compileExpression(expression.operand);
            // Only the smallest INTEGER has no positive counterpart, so only INTEGER can fail.
            return { type, total: operand.total && type.name !== SQL_TYPES.INTEGER, evaluate: (batch, context) => negate(operand.evaluate(batch, context)) };
        }
        case 'not': {
            const operand = compileExpression(expression.operand);
            return { type, total: operand.total, evaluate: (batch, context) => not(operand.evaluate(batch, context)) };
        }
        case 'isNull': {
            const operand = compileExpression(expression.operand);
            const negated = expression.negated;
            return { type, total: operand.total, evaluate: (batch, context) => isNull(operand.evaluate(batch, context), negated) };
        }
        case 'logic':
            return compileLogic(expression);
        case 'arithmetic':
        case 'concat':
        case 'compare': {
            const left = compileExpression(expression.left);
            const right = compileExpression(expression.right);
            if (isNullType(left.type) || isNullType(right.type)) {
                // An operand that is always NULL makes every result NULL, so nothing is computed.
                return { type, total: true, evaluate: (batch) => constantVector(type, null, batch.length) };
            }
            if (expression.kind === 'concat') {
                return { type, total: left.total && right.total, evaluate: (batch, context) => concatenate(left.evaluate(batch, context), right.evaluate(batch, context), type) };
            }
            if (expression.kind === 'compare') {
                const operator = expression.operator;
                return { type, total: left.total && right.total, evaluate: (batch, context) => compareVectors(operator, left.evaluate(batch, context), right.evaluate(batch, context), context) };
            }
            const operator = expression.operator;
            if (operator === '/') {
                return {
                    type,
                    total: false,
                    evaluate(batch, context) {
                        const result = divide(left.evaluate(batch, context), right.evaluate(batch, context), type);
                        if (result.zeroDivisors > 0) {
                            context.report({
                                code: DIAGNOSTIC_CODES.DIVISION_BY_ZERO,
                                severity: DIAGNOSTIC_SEVERITIES.WARNING,
                                count: result.zeroDivisors,
                                message: 'A division by zero gave NULL. Under the native profile that is not an error.'
                            });
                        }
                        return result.vector;
                    }
                };
            }
            // Only a DOUBLE result cannot leave its range, because infinity is a DOUBLE value.
            return {
                type,
                total: left.total && right.total && type.name === SQL_TYPES.DOUBLE,
                evaluate: (batch, context) => arithmetic(operator, left.evaluate(batch, context), right.evaluate(batch, context), type)
            };
        }
        case 'in': {
            const operand = compileExpression(expression.operand);
            const list = expression.list.map(compileExpression);
            const negated = expression.negated;
            return {
                type,
                total: operand.total && list.every((item) => item.total),
                evaluate(batch, context) {
                    // IN is a chain of comparisons joined by OR, and the value is computed once.
                    const value = operand.evaluate(batch, context);
                    /** @type {ColumnVector|null} */
                    let found = null;
                    for (const item of list) {
                        const candidate = item.evaluate(batch, context);
                        const equal = isNullType(value.type) || isNullType(candidate.type) ? constantVector(type, null, batch.length) : compareVectors('=', value, candidate, context);
                        found = found === null ? equal : logic('OR', found, equal);
                    }
                    const result = /** @type {ColumnVector} */ (found);
                    return negated ? not(result) : result;
                }
            };
        }
        case 'nullIfMissing': {
            const operand = compileExpression(expression.operand);
            const level = expression.level;
            return { type, total: operand.total, evaluate: (batch, context) => nullIfMissing(operand.evaluate(batch, context), level) };
        }
        case 'nullif': {
            const left = compileExpression(expression.left);
            const right = compileExpression(expression.right);
            return {
                type,
                total: left.total && right.total,
                evaluate(batch, context) {
                    const value = left.evaluate(batch, context);
                    const other = right.evaluate(batch, context);
                    if (isNullType(value.type) || isNullType(other.type)) {
                        return value;
                    }
                    const equal = splitByTruth(compareVectors('=', value, other, context));
                    if (equal.trueCount === 0) {
                        return value;
                    }
                    const validity = value.validity === null ? createValidity(batch.length, true) : value.validity.slice();
                    for (let index = 0; index < equal.trueCount; index += 1) {
                        setNull(validity, equal.trueRows[index]);
                    }
                    return { ...value, validity };
                }
            };
        }
        case 'subqueryValue':
            return compileSubqueryValue(expression);
        case 'inSubquery':
            return compileInSubquery(expression, compileExpression(expression.operand), not);
        case 'case':
            return compileCase(expression);
        case 'coalesce':
            return compileCoalesce(expression);
        case 'cast':
            return compileCast(expression);
        case 'call':
            return compileCall(expression);
        default:
            throw internalError('The result of an aggregate reached the executor before the binder replaced it with a column of the grouped rows.');
    }
}
