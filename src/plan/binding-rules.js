// This file is part of Tallykeet
// src/plan/binding-rules.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Rules of the binder that a SELECT and a set operation share: parameters, row counts, names of result columns, and common types.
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

// The functions here need nothing of the query that is being bound, so the file that binds a
// SELECT and the file that combines two queries apply the same rules.

import { converterBetween, readWritten, unreadableText } from '../core/conversions.js';
import { ERROR_CODES, internalError, notImplemented, TallykeetError } from '../core/errors.js';
import { matchKey } from '../core/names.js';
import { commonType, isDecimal, isNullType, isTemporal, NULL_TYPE, sharesNumbers, typeText } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';

/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {import('../sql/syntax.js').SourcePosition} SourcePosition */
/** @typedef {import('./binder.js').BindEnvironment} BindEnvironment */
/** @typedef {import('./bound.js').BoundExpression} BoundExpression */

// The most tables and subqueries that one statement may read, once each name from WITH is replaced by its query.
// Queries of WITH that use each other twice double the work with every step. The limit stops such a statement early.
export const MAX_RELATIONS = 1000;

/**
 * @param {number} count How many tables and subqueries a query reads.
 * @param {SourcePosition} position
 * @throws {TallykeetError} With the code RESOURCE_LIMIT when the count is above MAX_RELATIONS.
 */
export function checkRelationCount(count, position) {
    if (count > MAX_RELATIONS) {
        throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT, `The statement reads more than ${MAX_RELATIONS} tables and subqueries, once each name from WITH is replaced by its query.`,
            { position, suggestion: 'Use the queries of WITH in fewer places, or split the statement.' });
    }
}

/* ### Parameters and row counts ### */

/**
 * @param {import('../sql/syntax.js').ParameterReference} node
 * @param {BindEnvironment} environment
 * @returns {import('./bound.js').BoundConstant}
 */
export function parameterValue(node, environment) {
    const value = environment.parameters === undefined ? undefined : environment.parameters.get(node.key);
    if (value === undefined) {
        throw internalError('The binder met a parameter that has no value.');
    }
    return value;
}

/**
 * Refuses a parameter that stands alone in GROUP BY or ORDER BY. A parameter is a value and never names a
 * column, so such a clause would do nothing, which is not what a person expects who passes a column name.
 * @param {import('../sql/syntax.js').Expression} node
 * @param {string} clause
 */
export function refuseBareParameter(node, clause) {
    if (node.kind === 'parameter') {
        throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `A parameter cannot choose the column for ${clause}, because a parameter is a value and never a name.`,
            { position: node.position, suggestion: `Write the column in ${clause}. If a person chooses the column, compare the choice with a list of allowed names first.` });
    }
}

/**
 * Reads the number after LIMIT or OFFSET.
 * @param {import('../sql/syntax.js').SelectStatement['limit']} node
 * @param {string} clause
 * @param {BindEnvironment} environment
 * @returns {number|null} The number, or null when the clause is absent.
 */
export function rowCountOf(node, clause, environment) {
    if (node === null) {
        return null;
    }
    if (node.kind === 'parameter') {
        const { value } = parameterValue(node, environment);
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `The value of the parameter after ${clause} must be a whole number that is not negative.`,
                { position: node.position });
        }
        return value;
    }
    const count = Number(node.text);
    if (!Number.isSafeInteger(count)) {
        throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The number after ${clause} is too large.`, { position: node.position });
    }
    return count;
}

/* ### Aggregates ### */

/**
 * Refuses an aggregate over a type that no aggregate but COUNT computes yet.
 * @param {string} name The name of the aggregate in upper case.
 * @param {ReadonlyArray<BoundExpression>} args
 * @param {SourcePosition} position
 * @throws {TallykeetError} With the code NOT_IMPLEMENTED for an interval and for a DECIMAL.
 */
export function requireAggregateTypes(name, args, position) {
    if (name !== 'COUNT' && args.some((arg) => arg.type.name === SQL_TYPES.INTERVAL)) {
        throw notImplemented(`compute ${name} over intervals`, { position, suggestion: 'Use TIME_BETWEEN(HOUR, start, end) to get each length as a number.' });
    }
    if (name !== 'COUNT' && args.some((arg) => isDecimal(arg.type))) {
        throw notImplemented(`compute ${name} over values of the type DECIMAL`, { position, suggestion: 'To compute with the type DOUBLE, convert the values with CAST(column_name AS DOUBLE).' });
    }
}

/* ### Names of result columns ### */

/**
 * Creates the search for the result column that a plain name in ORDER BY means.
 * @param {ReadonlyArray<string>} names The labels of the result columns, in order.
 * @returns {(identifier: import('../sql/syntax.js').Identifier) => number|undefined} Returns the position of the column, or
 *     undefined when no column has the name. It throws an error with the code AMBIGUOUS_COLUMN when more than one column fits.
 */
export function outputFinder(names) {
    // The positions of the result columns, under their labels without regard to letter case.
    /** @type {Map<string, Array<number>>} */
    const byName = new Map();
    names.forEach((name, index) => {
        const sameName = byName.get(matchKey(name)) ?? [];
        sameName.push(index);
        byName.set(matchKey(name), sameName);
    });
    return ({ name, position }) => {
        const matches = byName.get(matchKey(name)) ?? [];
        if (matches.length <= 1) {
            return matches[0];
        }
        const exact = matches.filter((index) => names[index] === name);
        if (exact.length !== 1) {
            throw new TallykeetError(ERROR_CODES.AMBIGUOUS_COLUMN, `More than one column of the result is named "${name}" when letter case is set aside.`,
                { position, suggestion: 'Write the name with the same letter case as the column you want.' });
        }
        return exact[0];
    };
}

/* ### Values of more than one type ### */

/**
 * Converts an expression to a wider type. An expression whose values are held as the same numbers in that type stays as it is.
 * @param {BoundExpression} expression
 * @param {SqlType} type
 * @param {BindEnvironment} environment
 * @returns {BoundExpression}
 */
export function convertTo(expression, type, environment) {
    if (isNullType(expression.type) || sharesNumbers(expression.type, type)) {
        return expression;
    }
    const convert = converterBetween(expression.type, type, environment.timeZone);
    if (convert === null) {
        throw internalError(`The binder found no conversion from ${typeText(expression.type)} to ${typeText(type)}.`);
    }
    if (expression.kind === 'constant') {
        const value = expression.value === null ? null : convert(expression.value);
        // A number that does not fit a DECIMAL is an error only when a row needs it, so the conversion then stays a part of the plan.
        if (value !== undefined) {
            return { ...expression, value, type };
        }
    }
    return { kind: 'cast', operand: expression, convert, lenient: false, type };
}

/**
 * Reads each text that stands next to a date or a time as a date or a time, as in day = '2026-12-31'.
 * Only a text written in the statement or passed as a parameter is read. A text column needs a CAST.
 * @param {Array<BoundExpression>} expressions Expressions that are compared with each other or that give one result.
 * @param {ReadonlyArray<{position: SourcePosition}>} nodes The part of the syntax tree behind each one.
 * @param {BindEnvironment} environment
 * @returns {Array<BoundExpression>}
 * @throws {TallykeetError} With the code INVALID_CAST for a text that names no value of the type.
 */
export function readTexts(expressions, nodes, environment) {
    /** @type {SqlType|null} */
    let type = NULL_TYPE;
    for (const expression of expressions) {
        type = type !== null && isTemporal(expression.type) ? commonType(type, expression.type) : type;
    }
    if (type === null || isNullType(type)) {
        return expressions;
    }
    const target = type;
    return expressions.map((expression, index) => {
        if (expression.kind !== 'constant' || typeof expression.value !== 'string') {
            return expression;
        }
        const value = readWritten(expression.value, target, environment.timeZone);
        if (value === undefined) {
            throw unreadableText(target, nodes[index].position);
        }
        return { ...expression, value, type: target };
    });
}

/**
 * Writes advice for two types that do not fit, when one of them is text and the other is a date or a time.
 * @param {ReadonlyArray<SqlType>} types
 * @returns {string|undefined}
 */
export function adviceForText(types) {
    const temporal = types.find(isTemporal);
    return temporal !== undefined && types.some((type) => type.name === SQL_TYPES.TEXT)
        ? `Convert the text first, such as with CAST(column_name AS ${temporal.name}).` : undefined;
}

/**
 * Reads a column of the result of a query as a value of a type. The rows of a set operation and the values that
 * IN searches have one type, so a narrower number is converted here too.
 * @param {{type: SqlType, nullable: boolean}} output The column.
 * @param {number} index Position of the column in the result.
 * @param {SqlType} type A type that the type of the column fits, as commonType rules.
 * @param {BindEnvironment} environment
 * @returns {BoundExpression} An expression over the rows of the result.
 */
export function outputAs(output, index, type, environment) {
    /** @type {BoundExpression} */
    const column = { kind: 'column', index, type: output.type, nullable: output.nullable };
    if (typeText(output.type) === typeText(type)) {
        return column;
    }
    if (isNullType(output.type)) {
        return { kind: 'constant', value: null, type };
    }
    if (!sharesNumbers(output.type, type)) {
        return convertTo(column, type, environment);
    }
    // A whole number has the same value in every wider type for numbers.
    return { kind: 'cast', operand: column, convert: (value) => value, lenient: false, type };
}
