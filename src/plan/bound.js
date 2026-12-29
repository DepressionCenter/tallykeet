// This file is part of Tallykeet
// src/plan/bound.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Describes the bound form of a statement, in which every name is resolved and every expression has a type.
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


// The binder turns the syntax tree into these shapes. A bound expression holds no name:
// a column is a position in the rows that the expression reads, and a function is an
// entry of the registry. The planner and the executor read only bound shapes.

import { conversionCanFail } from '../core/conversions.js';
import { isBlankText, MISSING_LEVELS } from '../core/missing-values.js';
import { typeText } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';

/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {import('../sql/syntax.js').SourcePosition} SourcePosition */

/**
 * A column of the rows that the expression reads.
 * @typedef {object} BoundColumn
 * @property {'column'} kind
 * @property {number} index Position of the column in those rows, starting at 0.
 * @property {SqlType} type
 * @property {boolean} nullable False only when no row can be NULL.
 */

/**
 * A value of the type INTERVAL. A constant also says whether the statement wrote a unit below a day, because
 * that decides the type of a DATE plus the constant.
 * @typedef {import('../core/date-units.js').IntervalValue & {readonly timed?: boolean}} IntervalConstant
 */

/**
 * The value of a constant, in the form in which a scalar function takes it.
 * @typedef {number|string|boolean|IntervalConstant|null} ConstantValue
 */

/**
 * A value written in the statement or passed as a parameter. NULL has the value null.
 * @typedef {object} BoundConstant
 * @property {'constant'} kind
 * @property {ConstantValue} value
 * @property {SqlType} type
 * @property {number|string} [parameter] The key of the parameter that holds the value. Absent for a value written in the statement.
 */

/**
 * @typedef {object} BoundNegate
 * @property {'negate'} kind
 * @property {BoundExpression} operand
 * @property {SqlType} type
 */

/**
 * @typedef {object} BoundNot
 * @property {'not'} kind
 * @property {BoundExpression} operand
 * @property {SqlType} type
 */

/**
 * Addition, subtraction, multiplication, or division of two numbers.
 * @typedef {object} BoundArithmetic
 * @property {'arithmetic'} kind
 * @property {'+'|'-'|'*'|'/'} operator
 * @property {BoundExpression} left
 * @property {BoundExpression} right
 * @property {SqlType} type
 */

/**
 * Two text values joined into one.
 * @typedef {object} BoundConcat
 * @property {'concat'} kind
 * @property {BoundExpression} left
 * @property {BoundExpression} right
 * @property {SqlType} type
 */

/**
 * @typedef {object} BoundCompare
 * @property {'compare'} kind
 * @property {'='|'<>'|'<'|'<='|'>'|'>='} operator
 * @property {BoundExpression} left
 * @property {BoundExpression} right
 * @property {SqlType} type
 */

/**
 * A value converted to another type.
 * @typedef {object} BoundCast
 * @property {'cast'} kind
 * @property {BoundExpression} operand A value whose type is not the type NULL.
 * @property {import('../core/conversions.js').Converter} convert Converts one value that is not NULL. It returns undefined for a value that cannot be converted.
 * @property {boolean} lenient True when such a value becomes NULL and does not end the statement.
 * @property {SqlType} type
 */

/**
 * @typedef {object} BoundLogic
 * @property {'logic'} kind
 * @property {'AND'|'OR'} operator
 * @property {BoundExpression} left
 * @property {BoundExpression} right
 * @property {SqlType} type
 */

/**
 * @typedef {object} BoundIsNull
 * @property {'isNull'} kind
 * @property {BoundExpression} operand
 * @property {boolean} negated True for IS NOT NULL.
 * @property {SqlType} type
 */

/**
 * @typedef {object} BoundIn
 * @property {'in'} kind
 * @property {BoundExpression} operand
 * @property {Array<BoundExpression>} list
 * @property {boolean} negated True for NOT IN.
 * @property {SqlType} type
 */

/**
 * @typedef {object} BoundCase
 * @property {'case'} kind
 * @property {Array<{when: BoundExpression, then: BoundExpression}>} branches
 * @property {BoundExpression|null} otherwise The ELSE value, or null when there is no ELSE.
 * @property {SqlType} type
 */

/**
 * The first argument that is not NULL.
 * @typedef {object} BoundCoalesce
 * @property {'coalesce'} kind
 * @property {Array<BoundExpression>} args
 * @property {SqlType} type
 */

/**
 * NULL when two values are equal, and the first value otherwise.
 * @typedef {object} BoundNullIf
 * @property {'nullif'} kind
 * @property {BoundExpression} left
 * @property {BoundExpression} right
 * @property {SqlType} type
 */

/**
 * NULL when a value is empty or blank, and the value otherwise. The functions for empty
 * and blank values are written with this part and the parts for NULL: ISEMPTY(x) is an
 * IS NULL test of it, and COALESCE_EMPTY is a COALESCE in which every argument is one.
 * @typedef {object} BoundNullIfMissing
 * @property {'nullIfMissing'} kind
 * @property {import('../core/missing-values.js').MissingLevel} level The values that become NULL.
 * @property {BoundExpression} operand
 * @property {SqlType} type
 */

/**
 * A call of a scalar function.
 * @typedef {object} BoundCall
 * @property {'call'} kind
 * @property {import('../core/functions.js').FunctionEntry} entry
 * @property {Array<BoundExpression>} args
 * @property {SqlType} type
 */

/**
 * A query and one expression over its rows for each column that the part around it reads. The expressions give the
 * columns the types that the part needs.
 * @typedef {object} BoundQueryInput
 * @property {BoundQuery} query
 * @property {Array<BoundExpression>} columns
 */

/**
 * A subquery in an expression that names no column of the query around it. It gives the same answer for every row, so it
 * runs at most once for each statement. Two places of a query that hold the same subquery read the same object.
 * @typedef {object} BoundSubquery
 * @property {number} id Position in the list of subqueries of the query around it.
 * @property {'value'|'exists'|'set'} form What the expression asks for: the one value of the query, whether it returns a row, or its set of values for IN.
 * @property {BoundQueryInput} input
 * @property {SourcePosition} position
 */

/**
 * The one value of a subquery, or the answer of EXISTS. The planner sets run, which computes the answer.
 * @typedef {object} BoundSubqueryValue
 * @property {'subqueryValue'} kind
 * @property {BoundSubquery} subquery Of the form value or exists.
 * @property {import('../exec/subqueries.js').SubqueryRun} [run]
 * @property {SqlType} type
 */

/**
 * The test IN or NOT IN with a subquery. The value and the values of the subquery have one type. The planner sets run.
 * @typedef {object} BoundInSubquery
 * @property {'inSubquery'} kind
 * @property {BoundExpression} operand
 * @property {BoundSubquery} subquery Of the form set.
 * @property {import('../exec/subqueries.js').SubqueryRun} [run]
 * @property {boolean} negated True for NOT IN.
 * @property {SqlType} type
 */

/**
 * The result of an aggregate. It exists only while a statement is bound. The binder
 * replaces it with a column of the grouped rows before the planner sees the statement.
 * @typedef {object} BoundAggregateResult
 * @property {'aggregate'} kind
 * @property {number} index Position of the aggregate in the statement's list of aggregate calls.
 * @property {SqlType} type
 */

/**
 * The result of a window function. It exists only while a statement is bound. The binder
 * replaces it with a column of the rows that the window step gives.
 * @typedef {object} BoundWindowResult
 * @property {'window'} kind
 * @property {number} index Position of the call in the statement's list of window calls.
 * @property {SqlType} type
 */

/**
 * @typedef {BoundColumn|BoundConstant|BoundNegate|BoundNot|BoundArithmetic|BoundConcat|BoundCast|BoundCompare|BoundLogic|BoundIsNull|BoundIn|BoundCase|BoundCoalesce|BoundNullIf|BoundNullIfMissing|BoundCall|BoundSubqueryValue|BoundInSubquery|BoundAggregateResult|BoundWindowResult} BoundExpression
 */

/**
 * One aggregate call of a statement.
 * @typedef {object} BoundAggregateCall
 * @property {import('../core/functions.js').FunctionEntry} entry
 * @property {Array<BoundExpression>} args The arguments, over the rows before grouping. Empty for COUNT(*).
 * @property {SqlType} type The type of the result.
 * @property {boolean} nullable False only when the result is never NULL.
 */

/**
 * The partition and the order of a window. Calls with the same partition and order share one window.
 * @typedef {object} BoundWindow
 * @property {Array<BoundExpression>} partitionBy Empty when all rows are one partition.
 * @property {Array<{expression: BoundExpression, descending: boolean, nullsFirst: boolean}>} orderBy Empty when no order is written.
 */

/**
 * One call of a window function, or of an aggregate with OVER. An aggregate covers the rows from the first one of
 * the partition to the last peer of the current row. The binder accepts no other frame.
 * @typedef {object} BoundWindowCall
 * @property {number} window Position of its window in the list of the step.
 * @property {import('../core/functions.js').FunctionEntry} entry
 * @property {Array<BoundExpression>} args
 * @property {SqlType} type The type of the result.
 * @property {boolean} nullable False only when the result is never NULL.
 */

/**
 * The window functions of a statement. They read the rows after WHERE, or the grouped rows after HAVING in a
 * statement that groups, and they add one column for each call to every row.
 * @typedef {object} BoundWindowStep
 * @property {number} offset Position of the column of the first call. The columns before it are those of the rows that reach the step.
 * @property {Array<BoundWindow>} windows
 * @property {Array<BoundWindowCall>} calls
 */

/**
 * One column of the result.
 * @typedef {object} BoundResultColumn
 * @property {string} name The label.
 * @property {SqlType} type
 * @property {boolean} nullable
 * @property {Array<import('../core/lineage.js').LineageEdge>} lineage
 */

/**
 * One column of the result of a SELECT, with the expression that computes it.
 * @typedef {BoundResultColumn & {expression: BoundExpression}} BoundOutput
 */

/**
 * One sort key. It names a column of the result or holds an expression of its own.
 * @typedef {object} BoundOrder
 * @property {number} output Position of the result column to sort by, or -1 when the key is the expression.
 * @property {BoundExpression|null} expression The key when it is not a result column, and null otherwise.
 * @property {boolean} descending
 * @property {boolean} nullsFirst
 */

/**
 * How a join treats a row without a partner. INNER drops it, LEFT keeps the rows of the left side, RIGHT those of the
 * right side, and FULL those of both. CROSS pairs every row with every row.
 * @typedef {'INNER'|'LEFT'|'RIGHT'|'FULL'|'CROSS'} JoinType
 */

/**
 * The place of a part of FROM in the rows that the whole FROM clause gives.
 * @typedef {object} ColumnRange
 * @property {number} offset Position of its first column.
 * @property {number} width How many columns it has.
 */

/**
 * @typedef {object} BoundTableFields
 * @property {'table'} kind
 * @property {import('../core/catalog.js').RelationEntry} entry The table, at the revision the statement was bound against.
 */

/**
 * @typedef {object} BoundSubqueryFields
 * @property {'subquery'} kind
 * @property {string} name The name that the statement gives it, or an empty text.
 * @property {string} [view] The name of the view, when the subquery is the query of a view.
 * @property {BoundQuery} statement
 */

/**
 * A call of a table function. No argument reads a column, so each one has the same value for the whole statement.
 * @typedef {object} BoundTableFunctionFields
 * @property {'tableFunction'} kind
 * @property {import('../core/functions.js').FunctionEntry} entry
 * @property {Array<BoundExpression>} args
 * @property {Array<import('../core/columns.js').ColumnSchema>} columns The columns of its rows, with the names that the statement gives them.
 */

/**
 * Two parts of FROM joined into one. The expressions read the rows of the whole FROM clause.
 * @typedef {object} BoundJoinFields
 * @property {'join'} kind
 * @property {JoinType} type
 * @property {BoundRelation} left
 * @property {BoundRelation} right
 * @property {Array<{left: BoundExpression, right: BoundExpression}>} keys The equalities between the two sides. Two rows are a pair only when every one is true.
 * @property {BoundExpression|null} rest The rest of the condition, or null. It is computed only for pairs of rows whose keys are equal.
 */

/**
 * @typedef {(BoundTableFields & ColumnRange)|(BoundSubqueryFields & ColumnRange)|(BoundTableFunctionFields & ColumnRange)|(BoundJoinFields & ColumnRange)} BoundRelation
 */

/**
 * What a query has besides the part that computes its rows.
 * @typedef {object} BoundQueryFields
 * @property {number|null} limit The most rows to return, or null for no limit.
 * @property {number} offset Rows to skip before the first one returned.
 * @property {Array<import('../core/lineage.js').LineageEdge>} rowLineage The columns that decide which rows the query returns and
 *     in which order. The lineage of every output holds them too. The names of the output are empty.
 * @property {number} relationCount How many tables, subqueries, and table functions the query reads, those of its subqueries included.
 * @property {Array<import('../core/diagnostics.js').Diagnostic>} diagnostics Notes that the binder found without reading data. A subquery
 *     holds none, because the statement around it holds its notes.
 */

/**
 * A bound SELECT.
 *
 * Before grouping, a column index is a position in the rows that the FROM clause gives: the columns of
 * each table and each subquery, in the order in which the statement names them. In a
 * statement that groups, the outputs, the HAVING condition, and the sort keys read the
 * grouped rows instead: first one column for each GROUP BY expression, then one for each aggregate call.
 * @typedef {object} BoundSelectFields
 * @property {'select'} kind
 * @property {BoundRelation|null} from Null for a statement without FROM.
 * @property {BoundExpression|null} where
 * @property {{keys: Array<BoundExpression>, calls: Array<BoundAggregateCall>}|null} aggregate Null for a statement that does not group.
 * @property {BoundExpression|null} having
 * @property {BoundWindowStep|null} window Null for a query without a window function.
 * @property {boolean} distinct True when the query returns each different row once. Every sort key is then a column of the result.
 * @property {Array<BoundOutput>} outputs
 * @property {Array<BoundOrder>} order
 * @property {Array<BoundSubquery>} subqueries The subqueries in the expressions of this query, each once.
 */

/**
 * @typedef {BoundSelectFields & BoundQueryFields} BoundSelect
 */

/**
 * Two bound queries combined into one. UNION ALL returns the rows of the left query in their order and then those of the
 * right query. UNION returns the first of the rows that are equal in every column.
 * @typedef {object} BoundSetOperationFields
 * @property {'setOperation'} kind
 * @property {'UNION'} operator
 * @property {boolean} all
 * @property {BoundQueryInput} left One expression for each column of the result.
 * @property {BoundQueryInput} right
 * @property {Array<BoundResultColumn>} outputs
 * @property {Array<BoundOrder>} order Every key is a column of the result.
 */

/**
 * @typedef {BoundSetOperationFields & BoundQueryFields} BoundSetOperation
 */

/**
 * Everything that returns rows. The property kind tells the forms apart.
 * @typedef {BoundSelect|BoundSetOperation} BoundQuery
 */

/**
 * Lists the relations whose rows a statement reads.
 * @param {BoundQuery} statement
 * @param {Set<string>} [views] Receives the names of the views that the statement reads, at every level.
 * @returns {Set<import('../core/catalog.js').RelationEntry>} The relations, also those that only a subquery or a view reads.
 */
export function tablesRead(statement, views) {
    /** @type {Set<import('../core/catalog.js').RelationEntry>} */
    const entries = new Set();
    /** @param {BoundRelation} relation */
    const visit = (relation) => {
        if (relation.kind === 'table') {
            entries.add(relation.entry);
        } else if (relation.kind === 'join') {
            visit(relation.left);
            visit(relation.right);
        } else if (relation.kind === 'subquery') {
            if (relation.view !== undefined && views !== undefined) {
                views.add(relation.view);
            }
            visitQuery(relation.statement);
        }
    };
    // A query of WITH that is used twice is one object, so each query is visited once.
    /** @type {Set<BoundQuery>} */
    const visited = new Set();
    const visitQuery = (/** @type {BoundQuery} */ query) => {
        if (visited.has(query)) {
            return;
        }
        visited.add(query);
        if (query.kind === 'setOperation') {
            visitQuery(query.left.query);
            visitQuery(query.right.query);
            return;
        }
        if (query.from !== null) {
            visit(query.from);
        }
        query.subqueries.forEach((subquery) => visitQuery(subquery.input.query));
    };
    visitQuery(statement);
    return entries;
}

/**
 * Lists the expressions directly inside an expression. The expressions of a subquery do not count, because they read other rows.
 * @param {BoundExpression} expression
 * @returns {Array<BoundExpression>}
 */
export function childrenOf(expression) {
    switch (expression.kind) {
        case 'negate':
        case 'not':
        case 'isNull':
        case 'nullIfMissing':
        case 'cast':
        case 'inSubquery':
            return [expression.operand];
        case 'arithmetic':
        case 'concat':
        case 'compare':
        case 'logic':
        case 'nullif':
            return [expression.left, expression.right];
        case 'in':
            return [expression.operand, ...expression.list];
        case 'case': {
            const children = expression.branches.flatMap((branch) => [branch.when, branch.then]);
            return expression.otherwise === null ? children : [...children, expression.otherwise];
        }
        case 'coalesce':
        case 'call':
            return expression.args;
        default:
            return [];
    }
}

/**
 * Copies an expression with each expression directly inside it replaced.
 * @param {BoundExpression} expression
 * @param {(child: BoundExpression) => BoundExpression} replace Returns the replacement of one inner expression.
 * @returns {BoundExpression}
 */
export function mapChildren(expression, replace) {
    switch (expression.kind) {
        case 'negate':
        case 'not':
        case 'isNull':
        case 'nullIfMissing':
        case 'cast':
        case 'inSubquery':
            return { ...expression, operand: replace(expression.operand) };
        case 'arithmetic':
        case 'concat':
        case 'compare':
        case 'logic':
        case 'nullif':
            return { ...expression, left: replace(expression.left), right: replace(expression.right) };
        case 'in':
            return { ...expression, operand: replace(expression.operand), list: expression.list.map(replace) };
        case 'case':
            return {
                ...expression,
                branches: expression.branches.map((branch) => ({ when: replace(branch.when), then: replace(branch.then) })),
                otherwise: expression.otherwise === null ? null : replace(expression.otherwise)
            };
        case 'coalesce':
        case 'call':
            return { ...expression, args: expression.args.map(replace) };
        default:
            return expression;
    }
}

/**
 * Says whether an expression gives the same value whenever it is computed again for the same row.
 * @param {BoundExpression} expression
 * @returns {boolean} False when it calls a function that does not declare that it is deterministic.
 */
export function isDeterministic(expression) {
    return (expression.kind !== 'call' || expression.entry.signature.deterministic === true) && childrenOf(expression).every(isDeterministic);
}

/**
 * Writes an expression as text in which two expressions that compute the same thing
 * read the same. The binder uses it to match a SELECT item with a GROUP BY expression
 * and to find repeated aggregate calls.
 * @param {BoundExpression} expression
 * @returns {string}
 */
export function fingerprint(expression) {
    const inner = () => childrenOf(expression).map(fingerprint).join(',');
    switch (expression.kind) {
        case 'column':
            return `column ${expression.index}`;
        case 'constant':
            // Two parameters are two expressions, also when the caller passes the same value for both. Whether a
            // statement is valid then never depends on the values.
            if (expression.parameter !== undefined) {
                // The type is part of the name, because one parameter can stand for a text in one place and for a date in another.
                return `parameter ${typeof expression.parameter} ${expression.parameter} as ${expression.type.name}`;
            }
            return `${typeText(expression.type)} ${typeof expression.value === 'number' ? String(expression.value) : JSON.stringify(expression.value)}`;
        case 'aggregate':
            return `aggregate ${expression.index}`;
        case 'window':
            return `window ${expression.index}`;
        case 'arithmetic':
        case 'compare':
        case 'logic':
            return `${expression.operator}(${inner()})`;
        case 'isNull':
        case 'in':
            return `${expression.kind}${expression.negated ? ' not' : ''}(${inner()})`;
        case 'case':
            return `case${expression.otherwise === null ? '' : ' else'}(${inner()})`;
        case 'nullIfMissing':
            return `null if ${expression.level}(${inner()})`;
        case 'cast':
            return `${expression.lenient ? 'try cast' : 'cast'} to ${typeText(expression.type)}(${inner()})`;
        case 'call':
            return `call ${expression.entry.name}(${inner()})`;
        case 'subqueryValue':
            return `subquery ${expression.subquery.id}`;
        case 'inSubquery':
            return `${expression.negated ? 'not in' : 'in'} subquery ${expression.subquery.id}(${inner()})`;
        default:
            return `${expression.kind}(${inner()})`;
    }
}

/**
 * Says whether an expression can give NULL.
 * @param {BoundExpression} expression
 * @returns {boolean} False only when no row can be NULL.
 */
export function isNullable(expression) {
    switch (expression.kind) {
        case 'column':
            return expression.nullable;
        case 'constant':
            return expression.value === null;
        case 'isNull':
            return false;
        case 'arithmetic':
            // A division by zero gives NULL under the native profile.
            return expression.operator === '/' || isNullable(expression.left) || isNullable(expression.right);
        case 'cast':
            return isNullable(expression.operand) || (expression.lenient && conversionCanFail(expression.operand.type, expression.type));
        case 'negate':
        case 'not':
        case 'concat':
        case 'compare':
        case 'logic':
        case 'in':
            return childrenOf(expression).some(isNullable);
        case 'subqueryValue':
            // A subquery without a row gives NULL, and EXISTS always has an answer.
            return expression.subquery.form !== 'exists';
        case 'inSubquery':
            return isNullable(expression.operand) || expression.subquery.input.query.outputs[0].nullable;
        case 'case':
            return expression.otherwise === null || isNullable(expression.otherwise) || expression.branches.some((branch) => isNullable(branch.then));
        case 'coalesce':
            return expression.args.every(isNullable);
        case 'nullIfMissing': {
            const { operand, level } = expression;
            if (operand.kind === 'constant' && typeof operand.value === 'string') {
                return level === MISSING_LEVELS.BLANK ? isBlankText(operand.value) : operand.value === '';
            }
            // Any other text can be empty, and any DOUBLE can be NaN.
            return isNullable(operand) || operand.type.name === SQL_TYPES.TEXT ||
                (level === MISSING_LEVELS.BLANK && operand.type.name === SQL_TYPES.DOUBLE);
        }
        default:
            return true;
    }
}
