// This file is part of Tallykeet
// src/plan/planner.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Turns a bound SELECT statement into a tree of operators that the executor runs.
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


import { internalError } from '../core/errors.js';
import { shownName } from '../core/catalog.js';
import { compileExpression } from '../exec/expressions.js';
import { withSubqueryRuns } from '../exec/subqueries.js';
import { aggregateOperator } from '../exec/operators/aggregate.js';
import { appendOperator } from '../exec/operators/append.js';
import { distinctOperator } from '../exec/operators/distinct.js';
import { asyncScanOperator } from '../exec/operators/async-scan.js';
import { filterOperator } from '../exec/operators/filter.js';
import { joinOperator } from '../exec/operators/join.js';
import { limitOperator } from '../exec/operators/limit.js';
import { projectOperator } from '../exec/operators/project.js';
import { scanOperator, singleRowOperator } from '../exec/operators/scan.js';
import { sortOperator } from '../exec/operators/sort.js';
import { tableFunctionOperator } from '../exec/operators/table-function.js';
import { commonType } from '../core/type-rules.js';
import { isNullable, mapChildren } from './bound.js';
import { columnsRead } from './scopes.js';
import { createSubqueryPlans } from './subquery-plans.js';
import { planWindows } from './window-planner.js';

/** @typedef {import('../core/columns.js').ColumnSchema} ColumnSchema */
/** @typedef {import('../exec/operators/sort.js').SortKey} SortKey */
/** @typedef {import('./bound.js').BoundExpression} BoundExpression */
/** @typedef {import('./subquery-plans.js').SubqueryPlans} SubqueryPlans */

/**
 * One step of a plan, for a person or a program that wants to see how a statement runs. It
 * holds names and counts. It never holds a value of the statement or of its parameters.
 * @typedef {object} PlanNode
 * @property {'Scan'|'One row'|'Subquery'|'Table function'|'Run once'|'Join'|'Filter'|'Aggregate'|'Window'|'Project'|'Union all'|'Distinct'|'Sort'|'Limit'|'Create table'|'Create view'|'Drop table'|'Drop view'} step The kind of step. These names stay the same.
 * @property {string} detail What the step works on, as text for a person. It can change between versions.
 * @property {Array<PlanNode>} inputs The steps whose rows this step reads.
 */

/**
 * Writes a number with its noun.
 * @param {number} count
 * @param {string} noun The noun for one.
 * @returns {string} Such as "1 column" or "3 columns".
 */
function counted(count, noun) {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * A planned part of FROM.
 * @typedef {object} RelationPlan
 * @property {import('../core/operators.js').Operator} root
 * @property {PlanNode} tree
 * @property {Map<number, number>} positions For a column of the rows of FROM: its position in the batches of the operator.
 */

/**
 * A planned query.
 * @typedef {object} QueryPlan
 * @property {import('../core/operators.js').Operator} root The top operator of the plan.
 * @property {Array<ColumnSchema>} schema The columns of the result.
 * @property {PlanNode} tree A description of the plan.
 */

/**
 * Rewrites an expression over the rows of FROM as one over the batches of an operator.
 * @param {BoundExpression} expression
 * @param {ReadonlyMap<number, number>} positions
 * @returns {BoundExpression}
 */
function overBatches(expression, positions) {
    return expression.kind === 'column'
        ? { ...expression, index: /** @type {number} */ (positions.get(expression.index)) }
        : mapChildren(expression, (child) => overBatches(child, positions));
}

/**
 * Plans a table, a subquery, a table function, or a join.
 * @param {import('./bound.js').BoundRelation} relation
 * @param {ReadonlySet<number>} used The columns of the rows of FROM that the steps above read.
 * @param {SubqueryPlans} plans The subqueries in the expressions of the statement.
 * @returns {RelationPlan}
 */
function planRelation(relation, used, plans) {
    const { offset, width } = relation;
    const usedHere = [...used].filter((column) => column >= offset && column < offset + width).sort((left, right) => left - right);
    if (relation.kind === 'table') {
        const { entry } = relation;
        if (entry.source === undefined) {
            throw internalError(`The table "${entry.name}" has no source.`);
        }
        const { source } = entry;
        const definitions = usedHere.map((column) => entry.columns[column - offset]);
        const names = definitions.map((definition) => `"${definition.name}"`).join(', ');
        const columns = definitions.map(({ name, type, nullable }) => ({ name, type, nullable }));
        return {
            root: 'asynchronous' in source ? asyncScanOperator(source, columns) : scanOperator(source, columns),
            tree: { step: 'Scan', detail: `"${shownName(entry)}", ${names === '' ? 'no columns' : `${definitions.length === 1 ? 'column' : 'columns'} ${names}`}${'asynchronous' in source ? ', asynchronous' : ''}`, inputs: [] },
            positions: new Map(usedHere.map((column, position) => [column, position]))
        };
    }
    if (relation.kind === 'subquery') {
        // The subquery computes each of its columns, also one that nothing reads. Whether a statement fails then never depends on the plan.
        const inner = planQuery(relation.statement, plans);
        return {
            root: inner.root,
            tree: { step: 'Subquery', detail: relation.view !== undefined ? `view "${relation.view}"` : relation.name === '' ? 'without a name' : `"${relation.name}"`, inputs: [inner.tree] },
            positions: new Map(inner.schema.map((_, position) => [offset + position, position]))
        };
    }

    if (relation.kind === 'tableFunction') {
        // Every column is read and checked, also one that nothing uses, for the same reason as in a subquery.
        const { entry, args, columns } = relation;
        return {
            root: tableFunctionOperator(entry, args.map(compileExpression), columns),
            tree: { step: 'Table function', detail: `${entry.name}, ${columns.length === 1 ? 'column' : 'columns'} ${columns.map((column) => `"${column.name}"`).join(', ')}`, inputs: [] },
            positions: new Map(columns.map((_, position) => [offset + position, position]))
        };
    }

    /* ### Join ### */

    const outputs = [...new Set([...usedHere, ...(relation.rest === null ? [] : columnsRead(relation.rest))])].sort((left, right) => left - right);
    const rightOffset = relation.right.offset;
    const needed = new Set(outputs);
    relation.keys.forEach((key) => {
        [key.left, key.right].forEach((expression) => {
            columnsRead(expression).forEach((column) => {
                needed.add(column);
            });
        });
    });
    const left = planRelation(relation.left, needed, plans);
    const right = planRelation(relation.right, needed, plans);
    const positions = new Map(outputs.map((column, position) => [column, position]));
    const sources = outputs.map((column) => {
        const fromLeft = column < rightOffset;
        return { fromLeft, column: /** @type {number} */ ((fromLeft ? left : right).positions.get(column)) };
    });
    const { type } = relation;
    const keys = relation.keys.map((key) => {
        const keyType = commonType(key.left.type, key.right.type);
        if (keyType === null) {
            throw internalError('The two sides of the key of a join have types that cannot be compared.');
        }
        return { left: plans.compile(overBatches(key.left, left.positions)), right: plans.compile(overBatches(key.right, right.positions)), type: keyType };
    });
    const rest = relation.rest === null ? null : plans.compile(overBatches(relation.rest, positions));
    const root = joinOperator({
        left: plans.supply(left.root, keys.map((key) => key.left)),
        right: plans.supply(right.root, keys.map((key) => key.right)),
        keys,
        rest,
        restRuns: rest === null ? [] : plans.runsOf(rest),
        keepLeft: type === 'LEFT' || type === 'FULL',
        keepRight: type === 'RIGHT' || type === 'FULL',
        outputs: sources,
        schema: sources.map(({ fromLeft, column }) => {
            const definition = (fromLeft ? left : right).root.schema[column];
            const canBeUnpaired = type === 'FULL' || type === (fromLeft ? 'RIGHT' : 'LEFT');
            return { ...definition, nullable: definition.nullable || canBeUnpaired };
        })
    });
    const parts = [type, ...(relation.keys.length === 0 ? [] : [counted(relation.keys.length, 'equal key')]), ...(rest === null ? [] : ['a condition for each pair'])];
    return { root, tree: { step: 'Join', detail: parts.join(', '), inputs: [left.tree, right.tree, ...plans.takeSteps()] }, positions };
}

/* ### Queries ### */

/**
 * Adds the steps for ORDER BY, LIMIT, and OFFSET to a plan. A step that the query does not need is left out.
 * @param {{root: import('../core/operators.js').Operator, tree: PlanNode}} plan
 * @param {Array<SortKey>} sortKeys
 * @param {number|null} limit
 * @param {number} offset
 * @returns {{root: import('../core/operators.js').Operator, tree: PlanNode}}
 */
function orderAndLimit({ root, tree }, sortKeys, limit, offset) {
    if (sortKeys.length > 0) {
        root = sortOperator(root, sortKeys);
        tree = { step: 'Sort', detail: counted(sortKeys.length, 'key'), inputs: [tree] };
    }
    if (limit !== null || offset > 0) {
        root = limitOperator(root, limit, offset);
        tree = { step: 'Limit', detail: limit === null ? 'OFFSET' : offset > 0 ? 'LIMIT and OFFSET' : 'LIMIT', inputs: [tree] };
    }
    return { root, tree };
}

/**
 * Plans a query whose columns the part around it reads as other types. A projection converts them when one has to change.
 * @param {import('./bound.js').BoundQueryInput} input
 * @param {SubqueryPlans} plans
 * @returns {{root: import('../core/operators.js').Operator, tree: PlanNode}}
 */
function planInput({ query, columns }, plans) {
    const { root, schema, tree } = planQuery(query, plans);
    if (columns.every((column) => column.kind === 'column')) {
        return { root, tree };
    }
    return {
        root: projectOperator(root, columns.map(compileExpression), columns.map((column, index) => ({ name: schema[index].name, type: column.type, nullable: schema[index].nullable }))),
        tree: { step: 'Project', detail: counted(columns.length, 'column'), inputs: [tree] }
    };
}

/**
 * Plans a set operation: the rows of both queries, one after the other, and for UNION each different row once.
 * @param {import('./bound.js').BoundSetOperation} operation
 * @param {SubqueryPlans} plans
 * @returns {QueryPlan}
 */
function planSetOperation(operation, plans) {
    const [left, right] = [operation.left, operation.right].map((input) => planInput(input, plans));
    const schema = operation.outputs.map(({ name, type, nullable }) => ({ name, type, nullable }));
    /** @type {{root: import('../core/operators.js').Operator, tree: PlanNode}} */
    let plan = { root: appendOperator(left.root, right.root, schema), tree: { step: 'Union all', detail: counted(schema.length, 'column'), inputs: [left.tree, right.tree] } };
    if (!operation.all) {
        plan = { root: distinctOperator(plan.root), tree: { step: 'Distinct', detail: counted(schema.length, 'column'), inputs: [plan.tree] } };
    }
    const sortKeys = operation.order.map(({ output, descending, nullsFirst }) => ({ column: output, descending, nullsFirst }));
    return { ...orderAndLimit(plan, sortKeys, operation.limit, operation.offset), schema };
}

/**
 * @param {import('./bound.js').BoundQuery} query
 * @param {SubqueryPlans} plans
 * @returns {QueryPlan}
 */
function planQuery(query, plans) {
    return query.kind === 'select' ? planSelect(query, plans) : planSetOperation(query, plans);
}

/**
 * Plans a whole statement.
 * @param {import('./bound.js').BoundQuery} statement The bound statement, which the optimizer may have rewritten.
 * @returns {QueryPlan}
 */
export function planStatement(statement) {
    /** @type {SubqueryPlans} */
    const plans = createSubqueryPlans((input) => planInput(input, plans));
    const plan = planQuery(statement, plans);
    const runs = plans.allRuns();
    return runs.length === 0 ? plan : { ...plan, root: withSubqueryRuns(plan.root, runs) };
}

/**
 * Plans one bound SELECT.
 *
 * The plan is read from the sources upward: the scans, subqueries, table functions, and joins of FROM, filter for WHERE, hash
 * aggregate, filter for HAVING, windows, project, distinct, sort, and limit. A step that the statement does
 * not need is left out. A scan reads only the columns that the statement uses.
 * @param {import('./bound.js').BoundSelect} statement The bound statement.
 * @param {SubqueryPlans} plans The subqueries in the expressions of the whole statement.
 * @returns {QueryPlan}
 */
function planSelect(statement, plans) {
    /* ### Choose the columns to read ### */

    // The expressions that read the rows of FROM, before any grouping.
    /** @type {Array<BoundExpression>} */
    const overTable = [];
    if (statement.where !== null) {
        overTable.push(statement.where);
    }
    // Each expression is added on its own. A list as long as the statement must not become the
    // arguments of one call, because the platform limits how many arguments a call can take.
    if (statement.aggregate !== null) {
        statement.aggregate.keys.forEach((key) => {
            overTable.push(key);
        });
        statement.aggregate.calls.forEach((call) => {
            call.args.forEach((arg) => {
                overTable.push(arg);
            });
        });
    } else {
        statement.outputs.forEach((output) => {
            overTable.push(output.expression);
        });
        statement.order.forEach((entry) => {
            if (entry.expression !== null) {
                overTable.push(entry.expression);
            }
        });
        if (statement.window !== null) {
            [...statement.window.windows.flatMap(({ partitionBy, orderBy }) => [...partitionBy, ...orderBy.map((key) => key.expression)]),
                ...statement.window.calls.flatMap((call) => call.args)].forEach((expression) => {
                overTable.push(expression);
            });
        }
    }
    /** @type {Set<number>} */
    const usedColumns = new Set();
    overTable.forEach((expression) => {
        columnsRead(expression).forEach((column) => {
            usedColumns.add(column);
        });
    });

    /* ### Read and filter ### */

    /** @type {import('../core/operators.js').Operator} */
    let root;
    /** @type {PlanNode} */
    let tree;
    const describeStep = (/** @type {PlanNode['step']} */ step, /** @type {string} */ detail) => {
        tree = { step, detail, inputs: [tree, ...plans.takeSteps()] };
    };
    /** @type {Map<number, number>} */
    let positions = new Map();
    if (statement.from === null) {
        root = singleRowOperator();
        tree = { step: 'One row', detail: 'no table', inputs: [] };
    } else {
        ({ root, tree, positions } = planRelation(statement.from, usedColumns, plans));
    }
    const overScan = (/** @type {BoundExpression} */ expression) => overBatches(expression, positions);
    if (statement.where !== null) {
        const condition = plans.compile(overScan(statement.where));
        root = filterOperator(plans.supply(root, [condition]), condition);
        describeStep('Filter', 'WHERE');
    }

    /* ### Group ### */

    if (statement.aggregate !== null) {
        const keys = statement.aggregate.keys.map(overScan);
        /** @type {Array<ColumnSchema>} */
        const groupedSchema = [
            ...keys.map((key) => ({ name: '', type: key.type, nullable: isNullable(key) })),
            ...statement.aggregate.calls.map((call) => ({ name: '', type: call.type, nullable: call.nullable }))
        ];
        const steps = statement.aggregate.calls.map((call) => ({
            aggregate: /** @type {import('../core/functions.js').GroupedAggregate<any>} */ (call.entry.implementation),
            args: call.args.map((arg) => plans.compile(overScan(arg)))
        }));
        const compiledKeys = keys.map(plans.compile);
        root = aggregateOperator(plans.supply(root, [...compiledKeys, ...steps.flatMap((step) => step.args)]), compiledKeys, steps, groupedSchema);
        const calls = statement.aggregate.calls.map((call) => call.entry.name).join(', ');
        describeStep('Aggregate', `${counted(keys.length, 'key')}${calls === '' ? '' : `, ${calls}`}`);
        if (statement.having !== null) {
            const condition = plans.compile(statement.having);
            root = filterOperator(plans.supply(root, [condition]), condition);
            describeStep('Filter', 'HAVING');
        }
        // From here on, an expression reads the grouped rows.
        positions = new Map(groupedSchema.map((_, index) => [index, index]));
    }

    /* ### Compute window functions ### */

    if (statement.window !== null) {
        root = planWindows(statement.window, { input: root, positions, overInput: overScan, plans, describe: (detail) => describeStep('Window', detail) });
    }

    /* ### Compute the result columns, with any sort key that is not one of them ### */

    /** @type {Array<ColumnSchema>} */
    const schema = statement.outputs.map((output) => ({ name: output.name, type: output.type, nullable: output.nullable }));
    const projected = statement.outputs.map((output) => plans.compile(overScan(output.expression)));
    const projectedSchema = [...schema];
    const sortKeys = statement.order.map((entry) => {
        if (entry.expression === null) {
            return { column: entry.output, descending: entry.descending, nullsFirst: entry.nullsFirst };
        }
        projected.push(plans.compile(overScan(entry.expression)));
        projectedSchema.push({ name: '', type: entry.expression.type, nullable: true });
        return { column: projected.length - 1, descending: entry.descending, nullsFirst: entry.nullsFirst };
    });
    root = projectOperator(plans.supply(root, projected), projected, projectedSchema);
    describeStep('Project', counted(projected.length, 'column'));

    /* ### Remove repeated rows, order, limit, and drop the extra sort keys ### */

    if (statement.distinct) {
        root = distinctOperator(root);
        describeStep('Distinct', counted(schema.length, 'column'));
    }
    ({ root, tree } = orderAndLimit({ root, tree }, sortKeys, statement.limit, statement.offset));
    if (projected.length > schema.length) {
        const resultColumns = schema.map((column, index) => compileExpression({ kind: 'column', index, type: column.type, nullable: column.nullable }));
        root = projectOperator(root, resultColumns, schema);
        describeStep('Project', counted(schema.length, 'column'));
    }
    return { root, schema, tree };
}
