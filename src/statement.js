// This file is part of Tallykeet
// src/statement.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Turns the text of one statement into a plan that is ready to run.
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

import { ERROR_CODES, TallykeetError } from './core/errors.js';
import { matchKey } from './core/names.js';
import { BIGINT, BOOLEAN, INTEGER, TEXT, typeText } from './core/type-rules.js';
import { SQL_TYPES } from './core/types.js';
import { FUNCTION_KINDS } from './core/functions.js';
import { BINDER_FUNCTIONS, bindSelect, findRelation } from './plan/binder.js';
import { tablesRead } from './plan/bound.js';
import { optimizeQuery } from './plan/optimizer.js';
import { bindParameters } from './plan/parameters.js';
import { planStatement } from './plan/planner.js';
import { createListing } from './sources/listing.js';
import { parseStatement } from './sql/parser.js';

/** @typedef {import('./plan/bound.js').BoundQuery} BoundQuery */
/** @typedef {import('./plan/binder.js').BindEnvironment} BindEnvironment */

/**
 * A statement that is ready to run.
 * @typedef {object} PreparedStatement
 * @property {import('./core/operators.js').Operator} root The top operator of the plan.
 * @property {Array<import('./database.js').ResultColumn>} columns The columns of the result, with their lineage.
 * @property {Array<import('./core/diagnostics.js').Diagnostic>} diagnostics Notes that were found without reading data.
 * @property {import('./plan/planner.js').PlanNode} tree A description of the plan.
 * @property {Array<string>} relations The names of the relations whose rows the statement reads, sorted.
 */

/**
 * Writes a plan as text, one line for each step. A step stands above the step whose rows it reads.
 * @param {import('./plan/planner.js').PlanNode} tree
 * @returns {Array<string>} The lines, each indented by two spaces for each step above it.
 */
export function planLines(tree) {
    /** @type {Array<string>} */
    const lines = [];
    const visit = (/** @type {import('./plan/planner.js').PlanNode} */ node, /** @type {number} */ depth) => {
        lines.push(`${'  '.repeat(depth)}${node.step}: ${node.detail}`);
        node.inputs.forEach((input) => visit(input, depth + 1));
    };
    visit(tree, 0);
    return lines;
}

/**
 * @param {string} left
 * @param {string} right
 * @returns {number} Negative when the left name comes first. Letter case decides only between names that differ in nothing else.
 */
function byName(left, right) {
    const a = `${matchKey(left)}\u0000${left}`;
    const b = `${matchKey(right)}\u0000${right}`;
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Lists the tables of the session. Grain: one row for each table that is not hidden, in the order of the names.
 * @param {BindEnvironment} environment
 * @returns {import('./core/catalog.js').RelationEntry}
 */
function listTables(environment) {
    const rows = environment.catalog.list().sort((left, right) => byName(left.name, right.name)).map((entry) => {
        // A source that answers later cannot say here how many rows it has.
        const description = entry.source === undefined ? undefined : entry.source.describe();
        const estimate = description !== undefined && 'schema' in description ? description.estimatedRows : undefined;
        return [entry.name, entry.kind, entry.columns.length, estimate ?? null, entry.revision];
    });
    return createListing('SHOW TABLES', [
        { name: 'name', type: TEXT, nullable: false },
        { name: 'kind', type: TEXT, nullable: false },
        { name: 'column_count', type: INTEGER, nullable: false },
        { name: 'estimated_rows', type: BIGINT, nullable: true },
        { name: 'revision', type: INTEGER, nullable: false }
    ], rows);
}

/**
 * Lists the functions of the session. Grain: one row for each form of a function, in the order of the names.
 * @param {BindEnvironment} environment
 * @returns {import('./core/catalog.js').RelationEntry}
 */
function listFunctions(environment) {
    const rows = [
        ...environment.functions.entries().map((entry) =>
            [entry.name, entry.kind, entry.signature.args.join(', '), entry.signature.returns ?? null, entry.aliases.length === 0 ? null : entry.aliases.join(', '), entry.status ?? null]),
        ...BINDER_FUNCTIONS.map((entry) => [entry.name, FUNCTION_KINDS.SCALAR, entry.args, entry.returns, entry.aliases.length === 0 ? null : entry.aliases.join(', '), null])
    ].sort((left, right) => byName(String(left[0]), String(right[0])));
    return createListing('SHOW FUNCTIONS', [
        { name: 'name', type: TEXT, nullable: false },
        { name: 'kind', type: TEXT, nullable: false },
        { name: 'arguments', type: TEXT, nullable: false },
        { name: 'returns', type: TEXT, nullable: true },
        { name: 'aliases', type: TEXT, nullable: true },
        { name: 'review_status', type: TEXT, nullable: true }
    ], rows);
}

/**
 * Lists columns. Grain: one row for each column, in the order of the table or the result.
 * @param {ReadonlyArray<{name: string, type: import('./core/types.js').SqlType, nullable: boolean}>} columns
 * @returns {import('./core/catalog.js').RelationEntry}
 */
function listColumns(columns) {
    return createListing('DESCRIBE', [
        { name: 'position', type: INTEGER, nullable: false },
        { name: 'name', type: TEXT, nullable: false },
        { name: 'type', type: TEXT, nullable: false },
        { name: 'nullable', type: BOOLEAN, nullable: false }
    ], columns.map((column, index) => [index + 1, column.name, typeText(column.type), column.nullable]));
}

/**
 * Writes the statement that returns every row of a listing.
 * @param {import('./core/catalog.js').RelationEntry} relation
 * @returns {BoundQuery}
 */
function selectAll(relation) {
    return {
        kind: 'select',
        from: { kind: 'table', entry: relation, offset: 0, width: relation.columns.length },
        where: null,
        aggregate: null,
        having: null,
        distinct: false,
        subqueries: [],
        window: null,
        outputs: relation.columns.map(({ name, type, nullable }, index) => ({ name, type, nullable, expression: { kind: 'column', index, type, nullable }, lineage: [] })),
        order: [],
        limit: null,
        offset: 0,
        rowLineage: [],
        relationCount: 1,
        diagnostics: []
    };
}

/**
 * Binds a statement of any kind. A statement that lists something becomes a SELECT over a small table that holds the list.
 * @param {import('./sql/syntax.js').Statement} statement
 * @param {BindEnvironment} environment
 * @param {ReadonlyArray<import('./plan/optimizer.js').RewriteRule>|undefined} rules The rules of the optimizer, for the plan that EXPLAIN shows.
 * @returns {{bound: BoundQuery, relations: Array<string>}} The statement, and the names of the relations whose rows it reads.
 */
function bindStatement(statement, environment, rules) {
    /** @type {(listing: import('./core/catalog.js').RelationEntry) => {bound: BoundQuery, relations: Array<string>}} */
    const listed = (listing) => ({ bound: selectAll(listing), relations: [] });
    switch (statement.kind) {
        case 'select':
        case 'setOperation': {
            const bound = bindSelect(statement, environment);
            return { bound, relations: [...tablesRead(bound)].sort(byName) };
        }
        case 'show':
            return listed(statement.subject === 'tables' ? listTables(environment) : listFunctions(environment));
        case 'describe':
            return listed(listColumns(statement.target.kind === 'table'
                ? findRelation(statement.target, environment.catalog).columns
                : bindSelect(statement.target, environment).outputs));
        default: {
            const lines = planLines(planStatement(optimizeQuery(bindSelect(statement.statement, environment), rules)).tree);
            return listed(createListing('EXPLAIN', [{ name: 'plan', type: TEXT, nullable: false }], lines.map((line) => [line])));
        }
    }
}

/**
 * Parses, binds, rewrites, and plans one statement. It reads no rows of a table.
 * @param {unknown} sql One SQL statement.
 * @param {unknown} params The values of the parameters of the statement.
 * @param {BindEnvironment} environment The catalog and the functions of the session.
 * @param {ReadonlyArray<import('./plan/optimizer.js').RewriteRule>} [rules] The rules of the optimizer. Every statement of a host runs with
 *     all of them. A test passes an empty list to compare the outcome.
 * @returns {PreparedStatement}
 * @throws {TallykeetError} For text that is not a statement, for values that do not fit the parameters, for an
 *     unknown name, for a type mismatch, and for a part of SQL that the engine cannot run yet.
 */
export function prepareStatement(sql, params, environment, rules) {
    if (typeof sql !== 'string') {
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'A statement must be text, such as "SELECT 1 AS one".');
    }
    const { statement, parameters } = parseStatement(sql);
    const { bound, relations } = bindStatement(statement, { ...environment, parameters: bindParameters(parameters, params) }, rules);
    const { root, tree } = planStatement(optimizeQuery(bound, rules));
    const columns = bound.outputs.map((output, index) => ({
        position: index + 1,
        name: output.name,
        type: output.type.name === SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE ? { ...output.type, timeZone: environment.timeZone.name } : output.type,
        nullable: output.nullable,
        lineage: output.lineage
    }));
    return { root, columns, diagnostics: bound.diagnostics, tree, relations };
}
