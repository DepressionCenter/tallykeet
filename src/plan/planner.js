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
import { compileExpression } from '../exec/expressions.js';
import { aggregateOperator } from '../exec/operators/aggregate.js';
import { filterOperator } from '../exec/operators/filter.js';
import { joinOperator } from '../exec/operators/join.js';
import { limitOperator } from '../exec/operators/limit.js';
import { projectOperator } from '../exec/operators/project.js';
import { scanOperator, singleRowOperator } from '../exec/operators/scan.js';
import { sortOperator } from '../exec/operators/sort.js';
import { commonType } from '../core/type-rules.js';
import { isNullable, mapChildren } from './bound.js';
import { columnsRead } from './scopes.js';

/** @typedef {import('../core/columns.js').ColumnSchema} ColumnSchema */
/** @typedef {import('./bound.js').BoundExpression} BoundExpression */

/**
 * One step of a plan, for a person or a program that wants to see how a statement runs. It
 * holds names and counts. It never holds a value of the statement or of its parameters.
 * @typedef {object} PlanNode
 * @property {'Scan'|'One row'|'Subquery'|'Join'|'Filter'|'Aggregate'|'Project'|'Sort'|'Limit'} step The kind of step. These names stay the same.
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
 * Plans a table, a subquery, or a join.
 * @param {import('./bound.js').BoundRelation} relation
 * @param {ReadonlySet<number>} used The columns of the rows of FROM that the steps above read.
 * @returns {RelationPlan}
 */
function planRelation(relation, used) {
    const { offset, width } = relation;
    const usedHere = [...used].filter((column) => column >= offset && column < offset + width).sort((left, right) => left - right);
    if (relation.kind === 'table') {
        const { entry } = relation;
        if (entry.source === undefined) {
            throw internalError(`The table "${entry.name}" has no source.`);
        }
        // TODO: plan a source that answers asynchronously. Every source is read on the calling thread today.
        const source = /** @type {import('../core/sources.js').Source} */ (entry.source);
        const definitions = usedHere.map((column) => entry.columns[column - offset]);
        const names = definitions.map((definition) => `"${definition.name}"`).join(', ');
        return {
            root: scanOperator(source, definitions.map(({ name, type, nullable }) => ({ name, type, nullable }))),
            tree: { step: 'Scan', detail: `"${entry.name}", ${names === '' ? 'no columns' : `${definitions.length === 1 ? 'column' : 'columns'} ${names}`}`, inputs: [] },
            positions: new Map(usedHere.map((column, position) => [column, position]))
        };
    }
    if (relation.kind === 'subquery') {
        // The subquery computes each of its columns, also one that nothing reads. Whether a statement fails then never depends on the plan.
        const inner = planSelect(relation.statement);
        return {
            root: inner.root,
            tree: { step: 'Subquery', detail: relation.name === '' ? 'without a name' : `"${relation.name}"`, inputs: [inner.tree] },
            positions: new Map(inner.schema.map((_, position) => [offset + position, position]))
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
    const left = planRelation(relation.left, needed);
    const right = planRelation(relation.right, needed);
    const positions = new Map(outputs.map((column, position) => [column, position]));
    const sources = outputs.map((column) => {
        const fromLeft = column < rightOffset;
        return { fromLeft, column: /** @type {number} */ ((fromLeft ? left : right).positions.get(column)) };
    });
    const { type, rest } = relation;
    const root = joinOperator({
        left: left.root,
        right: right.root,
        keys: relation.keys.map((key) => {
            const keyType = commonType(key.left.type, key.right.type);
            if (keyType === null) {
                throw internalError('The two sides of the key of a join have types that cannot be compared.');
            }
            return { left: compileExpression(overBatches(key.left, left.positions)), right: compileExpression(overBatches(key.right, right.positions)), type: keyType };
        }),
        rest: rest === null ? null : compileExpression(overBatches(rest, positions)),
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
    return { root, tree: { step: 'Join', detail: parts.join(', '), inputs: [left.tree, right.tree] }, positions };
}

/**
 * Plans one bound SELECT statement.
 *
 * The plan is read from the sources upward: the scans, subqueries, and joins of FROM, filter for WHERE, hash
 * aggregate, filter for HAVING, project, sort, and limit. A step that the statement does
 * not need is left out. A scan reads only the columns that the statement uses.
 * @param {import('./bound.js').BoundSelect} statement The bound statement.
 * @returns {{root: import('../core/operators.js').Operator, schema: Array<ColumnSchema>, tree: PlanNode}} The top operator of
 *     the plan, the columns of the result, and a description of the plan.
 */
export function planSelect(statement) {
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
        tree = { step, detail, inputs: [tree] };
    };
    /** @type {Map<number, number>} */
    let positions = new Map();
    if (statement.from === null) {
        root = singleRowOperator();
        tree = { step: 'One row', detail: 'no table', inputs: [] };
    } else {
        ({ root, tree, positions } = planRelation(statement.from, usedColumns));
    }
    const overScan = (/** @type {BoundExpression} */ expression) => overBatches(expression, positions);
    if (statement.where !== null) {
        root = filterOperator(root, compileExpression(overScan(statement.where)));
        describeStep('Filter', 'WHERE');
    }

    /* ### Group ### */

    const groups = statement.aggregate !== null;
    if (statement.aggregate !== null) {
        const keys = statement.aggregate.keys.map(overScan);
        /** @type {Array<ColumnSchema>} */
        const groupedSchema = [
            ...keys.map((key) => ({ name: '', type: key.type, nullable: isNullable(key) })),
            ...statement.aggregate.calls.map((call) => ({ name: '', type: call.type, nullable: call.nullable }))
        ];
        const steps = statement.aggregate.calls.map((call) => ({
            aggregate: /** @type {import('../core/functions.js').GroupedAggregate<any>} */ (call.entry.implementation),
            args: call.args.map((arg) => compileExpression(overScan(arg)))
        }));
        root = aggregateOperator(root, keys.map(compileExpression), steps, groupedSchema);
        const calls = statement.aggregate.calls.map((call) => call.entry.name).join(', ');
        describeStep('Aggregate', `${counted(keys.length, 'key')}${calls === '' ? '' : `, ${calls}`}`);
        if (statement.having !== null) {
            root = filterOperator(root, compileExpression(statement.having));
            describeStep('Filter', 'HAVING');
        }
    }

    /* ### Compute the result columns, with any sort key that is not one of them ### */

    // In a statement that groups, the binder already wrote these expressions over the grouped rows.
    /** @param {BoundExpression} expression */
    const overInput = (expression) => (groups ? expression : overScan(expression));
    /** @type {Array<ColumnSchema>} */
    const schema = statement.outputs.map((output) => ({ name: output.name, type: output.type, nullable: output.nullable }));
    const projected = statement.outputs.map((output) => compileExpression(overInput(output.expression)));
    const projectedSchema = [...schema];
    const sortKeys = statement.order.map((entry) => {
        if (entry.expression === null) {
            return { column: entry.output, descending: entry.descending, nullsFirst: entry.nullsFirst };
        }
        projected.push(compileExpression(overInput(entry.expression)));
        projectedSchema.push({ name: '', type: entry.expression.type, nullable: true });
        return { column: projected.length - 1, descending: entry.descending, nullsFirst: entry.nullsFirst };
    });
    root = projectOperator(root, projected, projectedSchema);
    describeStep('Project', counted(projected.length, 'column'));

    /* ### Order, limit, and drop the extra sort keys ### */

    if (sortKeys.length > 0) {
        root = sortOperator(root, sortKeys);
        describeStep('Sort', counted(sortKeys.length, 'key'));
    }
    if (statement.limit !== null || statement.offset > 0) {
        root = limitOperator(root, statement.limit, statement.offset);
        describeStep('Limit', statement.limit === null ? 'OFFSET' : statement.offset > 0 ? 'LIMIT and OFFSET' : 'LIMIT');
    }
    if (projected.length > schema.length) {
        const resultColumns = schema.map((column, index) => compileExpression({ kind: 'column', index, type: column.type, nullable: column.nullable }));
        root = projectOperator(root, resultColumns, schema);
        describeStep('Project', counted(schema.length, 'column'));
    }
    return { root, schema, tree };
}
