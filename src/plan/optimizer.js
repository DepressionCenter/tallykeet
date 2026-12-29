// This file is part of Tallykeet
// src/plan/optimizer.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Rewrites a bound query into one with the same outcome that takes less work.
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

// The specification calls this stage the normalizer and the optimizer. It takes a bound query and
// returns another one that gives the same rows in the same order, ends with the same error, and
// counts the same rows for each diagnostic. The planner then plans what it gets.
//
// Decision record 0008 fixes which parts of an expression are computed for a row. A rewrite can
// therefore change the outcome of a statement also when it keeps every row: a condition that
// can fail must not be computed for more rows, because an error could appear, and not for
// fewer rows, because an error or a count of a diagnostic could disappear. Each rule states the
// guard that rules this out, and it leaves a query alone when the guard does not hold.

import { compileExpression } from '../exec/expressions.js';
import { isNullable, mapChildren } from './bound.js';
import { columnsRead, splitCondition } from './scopes.js';

/** @typedef {import('./bound.js').BoundExpression} BoundExpression */
/** @typedef {import('./bound.js').BoundQuery} BoundQuery */
/** @typedef {import('./bound.js').BoundRelation} BoundRelation */
/** @typedef {import('./bound.js').BoundSelect} BoundSelect */
/** @typedef {import('./bound.js').BoundSubquery} BoundSubquery */

/**
 * One way to rewrite a SELECT.
 * @typedef {object} RewriteRule
 * @property {string} name What the rule does, for a test and for a person who reads a list of rules.
 * @property {(select: BoundSelect) => BoundSelect} apply Returns the same object when the rule does not apply. The queries
 *     inside the SELECT are rewritten already.
 */

/* ### Helpers for guards ### */

/**
 * Says whether an expression can neither fail nor count a row for a diagnostic. No result shows for which rows such
 * an expression is computed. The compiler knows the answer, because the executor needs it for the same purpose.
 * @param {BoundExpression} expression
 * @returns {boolean}
 */
function isTotal(expression) {
    return compileExpression(expression).total;
}

/**
 * Lists the conditions that AND joins, in the order in which they are computed.
 * @param {BoundExpression} condition
 * @returns {Array<BoundExpression>}
 */
function conjunctsOf(condition) {
    return condition.kind === 'logic' && condition.operator === 'AND' ? [...conjunctsOf(condition.left), ...conjunctsOf(condition.right)] : [condition];
}

/**
 * Leaves out some of the conditions that AND joins. The others keep their order and their grouping, so the condition never
 * nests deeper than the one that the statement holds.
 * @param {BoundExpression} condition
 * @param {ReadonlySet<BoundExpression>} removed Conditions from conjunctsOf.
 * @returns {BoundExpression|null} Null when nothing is left.
 */
function withoutConditions(condition, removed) {
    if (condition.kind !== 'logic' || condition.operator !== 'AND') {
        return removed.has(condition) ? null : condition;
    }
    const left = withoutConditions(condition.left, removed);
    const right = withoutConditions(condition.right, removed);
    return left === null ? right : right === null ? left : { ...condition, left, right };
}

/* ### Rule: an equality in WHERE becomes the key of a join ### */

/**
 * Adds an equality to the join between whose sides it stands.
 *
 * Joins above that one then get fewer rows, and the rest of the condition of the join itself is computed for fewer
 * pairs. Both have to be expressions that cannot fail. A key of the join itself does not matter, because it is computed
 * once for each row of its side in any case. Only an inner join and a cross join are changed or passed, because an outer
 * join would keep a row without a partner, which WHERE removes.
 * @param {BoundRelation} relation
 * @param {BoundExpression} equality
 * @param {ReadonlyArray<number>} columns The columns that the equality reads.
 * @returns {BoundRelation|null} The changed relation, or null when no join takes the equality.
 */
function withKey(relation, equality, columns) {
    if (relation.kind !== 'join' || (relation.type !== 'INNER' && relation.type !== 'CROSS') || (relation.rest !== null && !isTotal(relation.rest))) {
        return null;
    }
    for (const side of /** @type {const} */ (['left', 'right'])) {
        const { offset, width } = relation[side];
        if (columns.every((column) => column >= offset && column < offset + width)) {
            const changed = relation.keys.every((key) => isTotal(key[side])) ? withKey(relation[side], equality, columns) : null;
            return changed === null ? null : { ...relation, [side]: changed };
        }
    }
    const { keys } = splitCondition(equality, relation.right.offset);
    return keys.length === 0 ? null : { ...relation, type: 'INNER', keys: [...relation.keys, ...keys] };
}

/**
 * Turns an equality between two tables in WHERE, as in FROM a, b WHERE a.id = b.id, into a key of their join. The join
 * then finds the pairs with a hash table and does not compare every row with every row.
 *
 * The guard looks at every condition of the WHERE clause in the order in which AND computes them. The equality itself
 * cannot fail, because a key is computed also for a row that has no possible partner. A condition before it cannot fail,
 * because it is computed for pairs that the key leaves out. A condition after it can fail only when the equality is
 * never NULL: AND computes its right side when the left side is NULL, and a key leaves out such a pair.
 * @param {BoundSelect} select
 * @returns {BoundSelect}
 */
function keysFromWhere(select) {
    if (select.where === null || select.from === null || select.from.kind !== 'join') {
        return select;
    }
    const conditions = conjunctsOf(select.where);
    const canFail = conditions.map((condition) => !isTotal(condition));
    const firstThatFails = canFail.indexOf(true);
    /** @type {BoundRelation} */
    let from = select.from;
    /** @type {Set<BoundExpression>} */
    const moved = new Set();
    conditions.forEach((condition, index) => {
        const isEquality = condition.kind === 'compare' && condition.operator === '=';
        if (!isEquality || (firstThatFails >= 0 && (index >= firstThatFails || isNullable(condition)))) {
            return;
        }
        const changed = withKey(from, condition, [...columnsRead(condition)]);
        if (changed !== null) {
            from = changed;
            moved.add(condition);
        }
    });
    return moved.size === 0 ? select : { ...select, from, where: withoutConditions(select.where, moved) };
}

// The rules, in the order in which they are applied to each SELECT.
/** @type {ReadonlyArray<RewriteRule>} */
export const REWRITE_RULES = Object.freeze([
    { name: 'an equality in WHERE becomes the key of a join', apply: keysFromWhere }
]);

/* ### Every query of a statement ### */

/**
 * Copies a SELECT with every expression in it replaced. The expressions of the queries inside it stay as they are.
 * @param {BoundSelect} select
 * @param {(expression: BoundExpression) => BoundExpression} replace
 * @returns {BoundSelect}
 */
function mapExpressions(select, replace) {
    /** @param {BoundRelation} relation @returns {BoundRelation} */
    const inRelation = (relation) => (relation.kind !== 'join' ? relation : {
        ...relation,
        left: inRelation(relation.left),
        right: inRelation(relation.right),
        keys: relation.keys.map((key) => ({ left: replace(key.left), right: replace(key.right) })),
        rest: relation.rest === null ? null : replace(relation.rest)
    });
    return {
        ...select,
        from: select.from === null ? null : inRelation(select.from),
        where: select.where === null ? null : replace(select.where),
        aggregate: select.aggregate === null ? null : {
            keys: select.aggregate.keys.map(replace),
            calls: select.aggregate.calls.map((call) => ({ ...call, args: call.args.map(replace) }))
        },
        having: select.having === null ? null : replace(select.having),
        window: select.window === null ? null : {
            ...select.window,
            windows: select.window.windows.map(({ partitionBy, orderBy }) => ({
                partitionBy: partitionBy.map(replace),
                orderBy: orderBy.map((key) => ({ ...key, expression: replace(key.expression) }))
            })),
            calls: select.window.calls.map((call) => ({ ...call, args: call.args.map(replace) }))
        },
        outputs: select.outputs.map((output) => ({ ...output, expression: replace(output.expression) })),
        order: select.order.map((entry) => ({ ...entry, expression: entry.expression === null ? null : replace(entry.expression) }))
    };
}

/**
 * Rewrites a query and every query inside it.
 *
 * A query that WITH defines and that is read twice stays one object, and so does a subquery that several expressions
 * read, because the planner runs such a subquery once.
 * @param {BoundQuery} statement The query from the binder. It is not changed.
 * @param {ReadonlyArray<RewriteRule>} [rules] The rules to apply. A test passes an empty list to compare the outcome without them.
 * @returns {BoundQuery}
 */
export function optimizeQuery(statement, rules = REWRITE_RULES) {
    /** @type {Map<BoundQuery, BoundQuery>} */
    const finished = new Map();
    /** @template {{query: BoundQuery}} Input @param {Input} input @returns {Input} */
    const inInput = (input) => {
        const query = visit(input.query);
        return query === input.query ? input : { ...input, query };
    };
    /** @param {BoundRelation} relation @returns {BoundRelation} */
    const inRelation = (relation) => {
        if (relation.kind === 'subquery') {
            const inner = visit(relation.statement);
            return inner === relation.statement ? relation : { ...relation, statement: inner };
        }
        if (relation.kind === 'join') {
            const left = inRelation(relation.left);
            const right = inRelation(relation.right);
            return left === relation.left && right === relation.right ? relation : { ...relation, left, right };
        }
        return relation;
    };
    /** @param {BoundSelect} select @returns {BoundSelect} */
    const inExpressions = (select) => {
        const subqueries = select.subqueries.map((subquery) => {
            const input = inInput(subquery.input);
            return input === subquery.input ? subquery : { ...subquery, input };
        });
        if (subqueries.every((subquery, index) => subquery === select.subqueries[index])) {
            return select;
        }
        /** @param {BoundExpression} expression @returns {BoundExpression} */
        const replace = (expression) => {
            const copy = mapChildren(expression, replace);
            return copy.kind === 'subqueryValue' || copy.kind === 'inSubquery' ? { ...copy, subquery: subqueries[copy.subquery.id] } : copy;
        };
        return { ...mapExpressions(select, replace), subqueries };
    };
    /** @param {BoundQuery} query @returns {BoundQuery} */
    function visit(query) {
        const known = finished.get(query);
        if (known !== undefined) {
            return known;
        }
        /** @type {BoundQuery} */
        let result;
        if (query.kind === 'setOperation') {
            const left = inInput(query.left);
            const right = inInput(query.right);
            result = left === query.left && right === query.right ? query : { ...query, left, right };
        } else {
            const from = query.from === null ? null : inRelation(query.from);
            result = rules.reduce((select, rule) => rule.apply(select), inExpressions(from === query.from ? query : { ...query, from }));
        }
        finished.set(query, result);
        return result;
    }
    return visit(statement);
}
