// This file is part of Tallykeet
// src/plan/scopes.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Finds the column that a name means among the tables of a FROM clause, and splits the condition of a join.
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

// A scope holds the names that a clause can use, each with the expression that the name
// stands for. The rows that a FROM clause gives have one column for each column of each
// table and subquery in it, in the order in which they are written, and an expression names
// a column by its position in those rows. A column of USING can stand for two of them.

import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { matchKey } from '../core/names.js';
import { isNullType } from '../core/type-rules.js';
import { childrenOf, mapChildren } from './bound.js';

/** @typedef {import('./bound.js').BoundExpression} BoundExpression */
/** @typedef {import('../sql/syntax.js').Identifier} Identifier */

/**
 * A name that a clause can use for a column.
 * @typedef {object} ScopeColumn
 * @property {string} name
 * @property {BoundExpression} expression What the name stands for, over the rows of the whole FROM clause.
 * @property {ScopeRelation|null} relation The table or subquery that has the column, or null for a column of USING.
 * @property {boolean} [gone] True for a column that a view was defined with and that its table no longer has. Using it is an error.
 */

/**
 * A table or a subquery of the FROM clause.
 * @typedef {object} ScopeRelation
 * @property {string} key The name by which the statement refers to it, without regard to letter case. Empty for a subquery without a name.
 * @property {string} label The relation in words, for an error message, such as 'table "visits"'.
 * @property {string|null} alias The name that the statement gives it, or null.
 * @property {Array<ScopeColumn>} columns
 */

/**
 * @typedef {object} Scope
 * @property {ReadonlyArray<ScopeRelation>} relations In the order of the FROM clause.
 * @property {ReadonlyArray<ScopeColumn>} columns What an asterisk stands for: the columns of USING, then every other column in order.
 * @property {Map<string, Array<ScopeColumn>>} byName The same columns, under their names without regard to letter case.
 */

/**
 * @param {ReadonlyArray<ScopeRelation>} relations
 * @param {ReadonlyArray<ScopeColumn>} columns
 * @returns {Scope}
 */
export function createScope(relations, columns) {
    /** @type {Map<string, Array<ScopeColumn>>} */
    const byName = new Map();
    for (const column of columns) {
        const key = matchKey(column.name);
        const sameName = byName.get(key);
        if (sameName === undefined) {
            byName.set(key, [column]);
        } else {
            sameName.push(column);
        }
    }
    return { relations, columns, byName };
}

/**
 * Creates the scope of one table or subquery.
 * @param {{key: string, label: string, alias: string|null}} names
 * @param {ReadonlyArray<{name: string, type: import('../core/types.js').SqlType, nullable: boolean}>} columns
 * @param {number} offset Position of its first column in the rows of the FROM clause.
 * @returns {Scope}
 */
export function relationScope(names, columns, offset) {
    /** @type {ScopeRelation} */
    const relation = { ...names, columns: [] };
    relation.columns = columns.map(({ name, type, nullable }, index) => ({ name, relation, expression: { kind: 'column', index: offset + index, type, nullable } }));
    return createScope([relation], relation.columns);
}

/**
 * Finds a column by its name, without regard to letter case.
 * @param {ReadonlyArray<ScopeColumn>} matches The columns with that name when letter case is set aside.
 * @param {Identifier} identifier
 * @returns {ScopeColumn|undefined} The column, or undefined when there is no match.
 * @throws {TallykeetError} With the code AMBIGUOUS_COLUMN when the name can mean columns of two relations, or two
 *     columns of one relation and neither is written exactly like the name.
 */
function chooseColumn(matches, identifier) {
    if (matches.length <= 1) {
        return matches[0];
    }
    const { name, position } = identifier;
    const relation = matches[0].relation;
    if (relation === null || matches.some((column) => column.relation !== relation)) {
        const qualified = matches.find((column) => column.relation !== null && column.relation.key !== '');
        const example = qualified === undefined || qualified.relation === null ? '' : `, such as ${qualified.relation.alias ?? qualified.relation.key}.${name}`;
        throw new TallykeetError(ERROR_CODES.AMBIGUOUS_COLUMN, `More than one table of the statement has a column that "${name}" can mean.`,
            { position, suggestion: `Write the name of the table in front of the column${example}.` });
    }
    const exact = matches.find((column) => column.name === name);
    if (exact === undefined) {
        throw new TallykeetError(ERROR_CODES.AMBIGUOUS_COLUMN,
            `The ${relation.label} has more than one column that "${name}" can mean, because their names differ only in letter case.`,
            { position, suggestion: 'Write the name with the same letter case as the column you want.' });
    }
    return exact;
}

/**
 * Finds the relation that stands in front of a column or an asterisk.
 * @param {Scope} scope
 * @param {Identifier} qualifier
 * @returns {ScopeRelation}
 * @throws {TallykeetError} With the code UNKNOWN_RELATION when the scope has no such relation.
 */
export function findQualifier(scope, qualifier) {
    const key = matchKey(qualifier.name);
    const found = scope.relations.find((relation) => relation.key === key);
    if (found === undefined) {
        const renamed = scope.relations.length === 1 ? scope.relations[0] : undefined;
        throw new TallykeetError(ERROR_CODES.UNKNOWN_RELATION, `The statement reads no table that it calls "${qualifier.name}" here.`, {
            position: qualifier.position,
            suggestion: renamed !== undefined && renamed.alias !== null
                ? `The statement gives the ${renamed.label} the name "${renamed.alias}". Use that name.`
                : undefined
        });
    }
    return found;
}

/**
 * Refuses a column that is gone. It stays in the scope of a view under its name, so that the name never starts to mean something else.
 * @param {ScopeColumn|undefined} column
 * @returns {ScopeColumn|undefined} The same column.
 * @throws {TallykeetError} With the code UNKNOWN_COLUMN.
 */
export function requirePresent(column) {
    if (column !== undefined && column.gone === true) {
        throw new TallykeetError(ERROR_CODES.UNKNOWN_COLUMN, `The ${column.relation === null ? 'statement' : column.relation.label} no longer has the column "${column.name}".`,
            { suggestion: 'Give the table its column back, or define the view again with CREATE OR REPLACE VIEW.' });
    }
    return column;
}

/**
 * Finds a column by its name.
 * @param {Scope} scope
 * @param {Identifier|null} qualifier The name in front of the column, or null.
 * @param {Identifier} identifier
 * @returns {ScopeColumn|undefined} The column, or undefined when there is none.
 * @throws {TallykeetError} For an unknown name in front of the column, and for a name that can mean two columns.
 */
export function findColumn(scope, qualifier, identifier) {
    const key = matchKey(identifier.name);
    if (qualifier === null) {
        return requirePresent(chooseColumn(scope.byName.get(key) ?? [], identifier));
    }
    return requirePresent(chooseColumn(findQualifier(scope, qualifier).columns.filter((column) => matchKey(column.name) === key), identifier));
}

/**
 * The names of a query around a subquery, from the nearest query outward.
 * @typedef {object} OuterNames
 * @property {Scope} scope What the place in which the subquery stands can name.
 * @property {OuterNames|null} outer The query around that one, or null.
 */

/**
 * Finds the scope whose table a name means. The nearest query that has the column wins, as the SQL standard rules.
 * With a table in front of the column, the nearest query that has the table wins.
 * @param {Scope} scope The names of the query in which the name stands.
 * @param {OuterNames|null} outer The names of the queries around it.
 * @param {Identifier|null} qualifier The name in front of the column, or null.
 * @param {Identifier|null} identifier The column, or null for an asterisk.
 * @returns {Scope} The scope of the query itself when no query has the name.
 * @throws {TallykeetError} With the code NOT_IMPLEMENTED when the name means a column of a query around the subquery.
 */
export function scopeOfName(scope, outer, qualifier, identifier) {
    const inScope = (/** @type {Scope} */ candidate) => (qualifier === null
        ? identifier !== null && candidate.byName.has(matchKey(identifier.name))
        : candidate.relations.some((relation) => relation.key === matchKey(qualifier.name)));
    if (inScope(scope)) {
        return scope;
    }
    for (let around = outer; around !== null; around = around.outer) {
        if (inScope(around.scope)) {
            if (identifier !== null && findColumn(around.scope, qualifier, identifier) === undefined) {
                // The table is known and the column is not, which the caller reports for that table.
                return around.scope;
            }
            const { name, position } = /** @type {Identifier} */ (identifier ?? qualifier);
            throw notImplemented('run a subquery that uses a column of the query around it', {
                position,
                suggestion: `The name "${name}" means ${identifier === null ? 'a table' : 'a column'} of the outer query. Compute the values for every key in a subquery in FROM, and join it to the outer query.`
            });
        }
    }
    return scope;
}

/**
 * Copies an expression so that every column in it can be NULL.
 * @param {BoundExpression} expression
 * @returns {BoundExpression}
 */
export function withNullableColumns(expression) {
    return expression.kind === 'column' ? { ...expression, nullable: true } : mapChildren(expression, withNullableColumns);
}

/**
 * Lets every column of a scope be NULL. An outer join does that to the side that can have no partner.
 * @param {Scope} scope
 * @returns {Scope}
 */
function nullableScope(scope) {
    /** @type {Map<ScopeColumn, ScopeColumn>} */
    const copies = new Map();
    const relations = scope.relations.map((relation) => {
        /** @type {ScopeRelation} */
        const copy = { ...relation, columns: [] };
        copy.columns = relation.columns.map((column) => {
            const relaxed = { ...column, relation: copy, expression: withNullableColumns(column.expression) };
            copies.set(column, relaxed);
            return relaxed;
        });
        return copy;
    });
    return createScope(relations, scope.columns.map((column) => copies.get(column) ?? { ...column, expression: withNullableColumns(column.expression) }));
}

/**
 * Joins the scopes of the two sides of a join.
 * @param {import('./bound.js').JoinType} type
 * @param {Scope} left
 * @param {Scope} right
 * @returns {Scope}
 */
export function joinScopes(type, left, right) {
    const leftScope = type === 'RIGHT' || type === 'FULL' ? nullableScope(left) : left;
    const rightScope = type === 'LEFT' || type === 'FULL' ? nullableScope(right) : right;
    return createScope([...leftScope.relations, ...rightScope.relations], [...leftScope.columns, ...rightScope.columns]);
}

/**
 * Lists the columns that an expression reads.
 * @param {BoundExpression} expression
 * @returns {Set<number>} Positions in the rows of the FROM clause.
 */
export function columnsRead(expression) {
    /** @type {Set<number>} */
    const found = new Set();
    const visit = (/** @type {BoundExpression} */ part) => {
        if (part.kind === 'column') {
            found.add(part.index);
        }
        childrenOf(part).forEach(visit);
    };
    visit(expression);
    return found;
}

/**
 * Takes the equalities between the two sides of a join out of its condition.
 *
 * A condition such as a.id = b.id AND a.n > b.n has one equality between the sides. An
 * operator finds the pairs of rows for which it is true with a hash table, and computes
 * the rest of the condition only for those pairs.
 * @param {BoundExpression} condition
 * @param {number} rightOffset Position of the first column of the right side. Every column before it belongs to the left side.
 * @returns {{keys: Array<{left: BoundExpression, right: BoundExpression}>, rest: BoundExpression|null}}
 */
export function splitCondition(condition, rightOffset) {
    /** @type {Array<{left: BoundExpression, right: BoundExpression}>} */
    const keys = [];
    /** @type {BoundExpression|null} */
    let rest = null;
    /**
     * @param {BoundExpression} expression
     * @returns {'left'|'right'|'neither'} The only side that the expression reads.
     */
    const sideOf = (expression) => {
        const positions = [...columnsRead(expression)];
        if (positions.length === 0) {
            return 'neither';
        }
        return positions.every((position) => position < rightOffset) ? 'left' : positions.every((position) => position >= rightOffset) ? 'right' : 'neither';
    };
    const visit = (/** @type {BoundExpression} */ part) => {
        if (part.kind === 'logic' && part.operator === 'AND') {
            visit(part.left);
            visit(part.right);
            return;
        }
        // A comparison with the type NULL is never true, so it finds no pairs.
        if (part.kind === 'compare' && part.operator === '=' && !isNullType(part.left.type) && !isNullType(part.right.type)) {
            const first = sideOf(part.left);
            const second = sideOf(part.right);
            if (first === 'left' && second === 'right') {
                keys.push({ left: part.left, right: part.right });
                return;
            }
            if (first === 'right' && second === 'left') {
                keys.push({ left: part.right, right: part.left });
                return;
            }
        }
        rest = rest === null ? part : { kind: 'logic', operator: 'AND', left: rest, right: part, type: condition.type };
    };
    visit(condition);
    return { keys, rest };
}
